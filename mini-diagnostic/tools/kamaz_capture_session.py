"""Bounded offline workshop session summaries for J1939 recordings.

JSONL in, versioned JSON out. Never opens an adapter or sends CAN frames.
A source address is not a permanent ECU identity. Address-claim changes
split the series into epochs; captures without claims remain unidentified.
All results are reference candidates, not a diagnosis or release evidence.
"""
from collections import Counter, deque
from dataclasses import dataclass, field
import argparse
import json
import math
from pathlib import Path
from kamaz_j1939_observation import decode_record, enrich_m240
from kamaz_j1939_bam import BamAssembler
from kamaz_parameter_guidance import PROFILES

VERSION = "traksos.kamaz.session.v1"
MAX_LINE = 16384
MAX_FRAMES = 500000
MAX_SOURCES = 256
MAX_SERIES = 4096
MAX_POINTS_TOTAL = 250000
MAX_EVENTS = 2000


def finite_number(x):
    return type(x) in (int,float) and math.isfinite(x)


def decode_name(raw):
    """J1939 NAME: keep manufacturer/function metadata, not serial identity."""
    if len(raw) != 8 or raw in (bytes(8), b"\xff"*8):
        raise ValueError("invalid address claim")
    n = int.from_bytes(raw,"little")
    return {
        "manufacturer_code": (n>>21)&2047, "ecu_instance": (n>>32)&7,
        "function_instance": (n>>35)&31, "function": (n>>40)&255,
        "vehicle_system": (n>>49)&127, "vehicle_system_instance": (n>>56)&15,
        "industry_group": (n>>60)&7, "arbitrary_address_capable": bool(n>>63),
    }


@dataclass
class Series:
    name: str
    unit: str
    capacity: int
    count: int = 0
    valid: int = 0
    mean: float = 0.0
    minimum: float = None
    maximum: float = None
    first: float = None
    last: dict = None
    last_valid_time: float = None
    quality: Counter = field(default_factory=Counter)
    references: Counter = field(default_factory=Counter)
    max_gap: float = 0.0

    def __post_init__(self):
        self.points = deque(maxlen=self.capacity)

    def push(self, t, item):
        self.count += 1
        status = item.get("status","unknown")
        v = item.get("value")
        usable = status == "valid" and finite_number(v)
        if status == "valid" and not usable:
            status = "invalid_numeric"
        self.quality[status] += 1
        assessment = item.get("interpretation",{}).get("status","no_applicable_spec")
        self.references[assessment] += 1
        if usable:
            self.valid += 1
            self.mean += (v-self.mean)/self.valid
            self.minimum = v if self.minimum is None else min(self.minimum,v)
            self.maximum = v if self.maximum is None else max(self.maximum,v)
            if self.first is None:
                self.first = v
            if self.last_valid_time is not None:
                self.max_gap = max(self.max_gap,t-self.last_valid_time)
            self.last_valid_time = t
        self.last = dict(timestamp=t,value=v if usable else None,status=status,
                         raw=item.get("raw"),interpretation=item.get("interpretation"))
        if "label" in item:
            self.last["label"]=item["label"]
        self.points.append([t,v if usable else None,status])

    def summary(self,end):
        return dict(name=self.name,unit=self.unit,count=self.count,valid=self.valid,
                    min=self.minimum,max=self.maximum,mean=self.mean if self.valid else None,
                    first_valid=self.first,last=self.last,quality=dict(self.quality),
                    reference_counts=dict(self.references),max_valid_gap_seconds=self.max_gap,
                    last_valid_age_seconds=(end-self.last_valid_time
                                            if self.last_valid_time is not None else None),
                    points=list(self.points),points_truncated=self.count>len(self.points),
                    points_semantics="last_samples_only_not_interpolated")


class Session:
    def __init__(self, *, points=120, provenance="unverified",
                 engine_profile=None, regime=None, expected_bus=None,
                 expected_source=None, m240=False):
        if type(points) is not int or not 1<=points<=1000:
            raise ValueError("points must be 1..1000")
        if provenance not in ("unverified","synthetic","operator_capture"):
            raise ValueError("invalid provenance")
        if (engine_profile is None)!=(regime is None):
            raise ValueError("engine profile and regime required together")
        if engine_profile is not None and engine_profile not in PROFILES:
            raise ValueError("unknown engine profile")
        if engine_profile or m240:
            if not isinstance(expected_bus,str) or not expected_bus or type(expected_source) is not int or not 0<=expected_source<=253:
                raise ValueError("explicit bus and source required")
        self.points=points
        self.provenance=provenance
        self.binding=(expected_bus,expected_source)
        self.engine_profile=engine_profile
        self.regime=regime
        self.m240=m240
        self.binding_invalidated=False
        self.bus_time={}
        self.sources={}
        self.series={}
        self.events=deque(maxlen=MAX_EVENTS)
        self.counts=Counter()
        self.event_total=0
        self.bam=BamAssembler()

    def event(self,kind,**fields):
        self.event_total+=1
        self.events.append(dict(kind=kind,**fields))

    def source(self,bus,sa):
        key=(bus,sa)
        if key not in self.sources:
            if len(self.sources)>=MAX_SOURCES:
                raise ValueError("source capacity exceeded")
            self.sources[key]=dict(epoch=0,name=None,claim=None,frames=0)
        return self.sources[key]

    def _transport_events(self,events):
        for result in events:
            # No raw payload exported; it can contain VIN/serial.
            bus=result.get("bus")
            source=result.get("source")
            payload={k:result[k] for k in ("bus","source","pgn","transport_state","complete",
                         "start_timestamp","end_timestamp","diagnostic_message","faults","lamps","state")
                     if k in result}
            if result.get("complete") and result.get("diagnostic_message") and self.m240 and not self.binding_invalidated:
                enrich_m240(result,bus=bus,expected_bus=self.binding[0],expected_source=self.binding[1])
            self.event("transport",**payload)

    def reject(self,reason):
        self.counts["rejected"]+=1
        self.event("rejected_record",reason=reason)
        self._transport_events(self.bam.finish())

    def feed(self,record):
        self.counts["records"]+=1
        if self.counts["records"]>MAX_FRAMES:
            raise ValueError("capture limit exceeded")
        if not isinstance(record,dict):
            self.reject("not_object")
            return
        bus=record.get("bus")
        t=record.get("timestamp")
        if not isinstance(bus,str) or not bus or len(bus)>128 or not finite_number(t) or t<0:
            self.reject("missing_or_invalid_capture_metadata")
            return
        if bus not in self.bus_time and len(self.bus_time)>=64:
            self.reject("bus_capacity")
            return
        if t<self.bus_time.get(bus,t):
            self.reject("time_reversal")
            # Refuse to carry trusted profile context across a reset.
            if bus==self.binding[0]:
                self.binding_invalidated=True
            return
        self.bus_time[bus]=t
        try:
            identifier=record["can_id"]
            if isinstance(identifier,str):
                identifier=int(identifier,16)
            raw=bytes.fromhex(record["data"])
            result=decode_record(record,
                profile=None if self.binding_invalidated else self.engine_profile,
                regime=self.regime,
                expected_bus=self.binding[0],expected_source=self.binding[1])
        except (ValueError,TypeError,KeyError,AttributeError):
            self.reject("invalid_can_frame")
            return
        sa=result["source"]
        pgn=result["pgn"]
        if sa>=254:
            self.counts["unaddressed_frames"]+=1
            return
        try:
            src=self.source(bus,sa)
        except ValueError:
            self.reject("source_capacity")
            return
        src["frames"]+=1
        self.counts["frames"]+=1
        if pgn==60928 and result["destination"]==255:
            try:
                metadata=decode_name(raw)
            except ValueError:
                self.reject("invalid_address_claim")
                return
            if src["claim"] != raw:
                if src["frames"]>1:
                    src["epoch"]+=1
                    self.event("address_claim_boundary",bus=bus,source=sa,epoch=src["epoch"],timestamp=t)
                    if (bus,sa)==self.binding:
                        self.binding_invalidated=True
                    self._transport_events(self.bam.finish())
                src["claim"]=raw
                src["name"]=metadata
        # A pre-existing address claim may not prove OEM identity. User binding
        # is required and is revoked on observed identity change.
        if self.m240 and not self.binding_invalidated:
            enrich_m240(result,bus=bus,expected_bus=self.binding[0],expected_source=self.binding[1])
        if "diagnostic_message" in result or (pgn in (65226,65227) and "error" in result):
            self.event("diagnostic",bus=bus,source=sa,epoch=src["epoch"],timestamp=t,
                       message=result.get("diagnostic_message"),complete=result.get("complete",False),
                       faults=result.get("faults",[]),lamps=result.get("lamps"),
                       state=result.get("state"))
        for item in result["values"]:
            key=(bus,sa,src["epoch"],pgn,item["spn"])
            if key not in self.series:
                if len(self.series)>=min(MAX_SERIES,MAX_POINTS_TOTAL//self.points):
                    self.counts["series_capacity_drops"]+=1
                    continue
                self.series[key]=Series(item["name"],item["unit"],self.points)
            self.series[key].push(t,item)
        if not result["values"] and pgn not in (60928,60416,60160,65226,65227):
            self.counts["non_parameter_frames"]+=1
        try:
            events=self.bam.feed(identifier,raw,bus=bus,timestamp=t,extended=record.get("extended"))
        except ValueError:
            self.reject("invalid_transport_frame")
            return
        self._transport_events(events)

    def export(self):
        self._transport_events(self.bam.finish())
        rows=[]
        for (bus,sa,epoch,pgn,spn),s in sorted(self.series.items()):
            rows.append(dict(bus=bus,source=sa,epoch=epoch,pgn=pgn,spn=spn,
                             **s.summary(self.bus_time[bus])))
        return dict(schema=VERSION,provenance=self.provenance,vehicle_validated=False,
                    reference_only=True,clock="capture_monotonic_seconds_per_bus",
                    counts=dict(self.counts),series=rows,
                    sources=[dict(bus=bus,source=sa,epoch=info["epoch"],name=info["name"],
                                  frames=info["frames"])
                             for (bus,sa),info in sorted(self.sources.items())],
                    events=list(self.events),events_truncated=self.event_total>len(self.events),
                    binding_invalidated=self.binding_invalidated,
                    warning="Справочная расшифровка. Адрес не доказывает модель ECU; графики не интерполируются; не заменяет заводскую диагностику.")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture",type=Path)
    parser.add_argument("--points",type=int,default=120)
    parser.add_argument("--provenance",choices=("unverified","synthetic","operator_capture"),default="unverified")
    parser.add_argument("--engine-profile",choices=sorted(PROFILES))
    parser.add_argument("--regime",choices=("warm_low_idle","warm_rated_speed","stable_operating","running"))
    parser.add_argument("--bus")
    parser.add_argument("--source",type=lambda s:int(s,0))
    parser.add_argument("--m240",action="store_true",help="Exact AEC 07.05.119 profile confirmed by operator")
    args=parser.parse_args()
    session=Session(points=args.points,provenance=args.provenance,engine_profile=args.engine_profile,
                    regime=args.regime,expected_bus=args.bus,expected_source=args.source,m240=args.m240)
    with args.capture.open("rb") as f:
        # Bounded physical lines: oversized capture rows are rejected by abort,
        # not read without limit or silently truncated into an incomplete log.
        for line in iter(lambda:f.readline(MAX_LINE+1),b""):
            if len(line)>MAX_LINE:
                raise ValueError("capture record too large")
            if not line.strip():
                continue
            try:
                record=json.loads(line)
            except (ValueError,UnicodeError):
                record=None
            session.feed(record)
    print(json.dumps(session.export(),ensure_ascii=False,allow_nan=False))


if __name__=="__main__":
    main()
