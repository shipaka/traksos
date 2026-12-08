#!/usr/bin/env python3
"""Offline ReCAN raw.tar.gz audit. No hardware I/O or replay.

Source: Zago et al., Data in Brief 29 (2020) 105149, dataset
doi:10.17632/76knkx3fzv.1. Counts are bus-side candidates, not CDP commands.
"""
import argparse
from collections import Counter
import gzip
import io
import json
from pathlib import Path
import re
import tarfile
import tempfile

MAX_COMPRESSED = 64 * 1024 * 1024
MAX_EXPANDED = 350_000_000
MAX_ROWS = 4_000_000
MAX_KEYS = 4096
ROW = re.compile(rb"([0-9]{1,12})(?:\.([0-9]{1,6}))?,(can[0-9]{1,3}),([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8}),([0-8]),([01]{0,64})")

def audit(rows):
    counts, widths, buses, ids = Counter(), Counter(), Counter(), set()
    requested, dm_shape, cm, dt, obd = (Counter() for _ in range(5))
    previous, first, last = None, None, None
    def add(counter, key):
        if key not in counter and len(counter) >= MAX_KEYS:
            raise ValueError("distinct-key limit")
        counter[key] += 1
    for raw in rows:
        counts["rows"] += 1
        if counts["rows"] > MAX_ROWS or len(raw)>512:
            raise ValueError("row limit")
        m = ROW.fullmatch(raw.rstrip(b"\r\n"))
        if not m:
            counts["invalid"] += 1
            continue
        sec, frac, bus, ident, dlc, binary = m.groups()
        n, size = int(ident,16), int(dlc)
        if len(binary)!=8*size or n>(0x7ff if len(ident)==3 else 0x1fffffff):
            counts["invalid"] += 1
            continue
        stamp=int(sec)*1_000_000+int((frac or b"").ljust(6,b"0"))
        if first is None: first=stamp
        if previous is not None and stamp<previous: counts["time_reversal"]+=1
        last=previous=stamp
        bus=bus.decode("ascii")
        add(buses,bus)
        widths[str(len(ident))]+=1
        ids.add((bus,n,len(ident)))
        if len(ids)>MAX_KEYS: raise ValueError("identifier limit")
        if len(ident)==3:
            counts["standard_width"]+=1
            if 0x7df<=n<=0x7ef:
                counts["obd_id_candidate"]+=1
                add(obd, f"{bus}:{n:03X}")
            continue
        counts["extended_width"]+=1
        pf=(n>>16)&255
        pgn=(n>>8)&(0x3ff00 if pf<240 else 0x3ffff)
        if n&0x02000000:
            counts["reserved_page"]+=1
            continue
        sa,da=n&255,(n>>8)&255
        if pf in (0xda,0xdb): counts["isotp_normal_fixed_candidate"]+=1
        if pf in (0xcd,0xce): counts["isotp_mixed_candidate"]+=1
        if pgn==0xee00: counts["address_claim"]+=1
        if pgn not in (0xfeca,0xfecb,0xea00,0xec00,0xeb00): continue
        key=f"{bus}:{sa:02X}"
        payload=bytes(int(binary[j:j+8],2) for j in range(0,len(binary),8))
        if pgn in (0xfeca,0xfecb):
            name="dm1" if pgn==0xfeca else "dm2"
            counts[name]+=1
            shape=("zero_dtc_bytes" if payload[2:6]==b"\x00"*4 else
                   "ff_dtc_bytes" if payload[2:6]==b"\xff"*4 else
                   "other_dtc_bytes") if len(payload)==8 else "other_length"
            add(dm_shape,f"{name}:{key}:{shape}")
        elif pgn==0xea00:
            counts["request"]+=1
            target=f"{int.from_bytes(payload[:3],'little'):05X}" if len(payload)>=3 else "short"
            add(requested,f"{key}>{da:02X}:{target}:len{size}")
        elif pgn==0xec00:
            counts["tp_cm"]+=1
            if size==8:
                target=int.from_bytes(payload[5:8],"little")
                add(cm,f"{key}>{da:02X}:{payload[0]:02X}:{target:05X}")
            else: counts["tp_cm_other_length"]+=1
        else:
            counts["tp_dt"]+=1
            add(dt,f"{key}>{da:02X}")
    if not counts["rows"]: raise ValueError("empty CSV")
    return dict(counts=dict(counts),buses=dict(buses),identifier_widths=dict(widths),
                unique_bus_ids=len(ids), duration_seconds=None if first is None else (last-first)/1e6,
                requested_pgns=dict(requested),dm_shapes=dict(dm_shape),tp_cm=dict(cm),
                tp_dt=dict(dt),obd_ids=dict(obd),identifier_width_is_candidate=True,
                raw_payload_exported=False,vehicle_io=False,ecu_read_verified=False,
                no_faults_verified=False,cdp_host_commands_verified=False)

def audit_archive(path):
    if not path.is_file() or not 0<path.stat().st_size<=MAX_COMPRESSED:
        raise ValueError("compressed size limit")
    # Read entire gzip stream so CRC and length are checked. Never extract paths.
    with tempfile.TemporaryFile() as tmp:
        size=0
        with gzip.open(path,"rb") as source:
            while True:
                chunk=source.read(1024*1024)
                if not chunk: break
                size+=len(chunk)
                if size>MAX_EXPANDED: raise ValueError("expanded size limit")
                tmp.write(chunk)
        tmp.seek(0)
        with tarfile.open(fileobj=tmp,mode="r:") as archive:
            member=archive.next()
            if member is None or member.name!="raw.csv" or not member.isfile() or not 0<member.size<=MAX_EXPANDED:
                raise ValueError("expected single raw.csv member")
            with archive.extractfile(member) as f:
                # The public archive uses binary strings, not hexadecimal.
                report=audit(f)
            if archive.next() is not None: raise ValueError("unexpected archive member")
        return report

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive",type=Path)
    args=parser.parse_args()
    try:
        print(json.dumps(audit_archive(args.archive),indent=2,sort_keys=True))
    except (OSError,ValueError,tarfile.TarError,EOFError) as exc:
        parser.exit(2,"Archive audit failed: "+type(exc).__name__+"\n")

if __name__=="__main__":
    main()
