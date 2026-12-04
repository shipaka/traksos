"""Compare two explicitly matched diagnostic sessions (offline).

No automatic VIN, ECU, source, vehicle or operating regime matching.
No fault verdict from differences. Compare actual numeric readings, not
stale/latest missing samples or mixed historical freeze frames.
"""
import argparse
import json
import math
from pathlib import Path
from kamaz_capture_session import VERSION, finite_number

MAX_REPORT_BYTES=64*1024*1024
MAX_SERIES=4096
MAX_POINTS=1000

def load_report(path):
    with path.open("rb") as f:
        data=f.read(MAX_REPORT_BYTES+1)
    if len(data)>MAX_REPORT_BYTES:
        raise ValueError("report exceeds limit")
    report=json.loads(data)
    validate_report(report)
    return report


def validate_report(report):
    if not isinstance(report,dict) or report.get("schema")!=VERSION or report.get("reference_only") is not True:
        raise ValueError("unsupported diagnostic session")
    rows=report.get("series")
    if not isinstance(rows,list) or len(rows)>MAX_SERIES:
        raise ValueError("invalid series list")
    return report


def extract(report,bus,source,epoch):
    validate_report(report)
    if not isinstance(bus,str) or not bus or type(source) is not int or not 0<=source<=253 or type(epoch) is not int or epoch<0:
        raise ValueError("explicit bus/source/epoch required")
    result={}
    for row in report["series"]:
        if not isinstance(row,dict):
            raise ValueError("invalid series")
        if (row.get("bus"),row.get("source"),row.get("epoch"))!=(bus,source,epoch):
            continue
        pgn=row.get("pgn")
        spn=row.get("spn")
        if type(pgn) is not int or not 0<=pgn<=0x3FFFF or type(spn) is not int or not 0<=spn<=524287:
            raise ValueError("invalid signal key")
        key=(pgn,spn)
        if key in result:
            raise ValueError("duplicate signal in selected ECU epoch")
        result[key]=row
    if not result:
        raise ValueError("selected ECU epoch has no observations")
    return result


def numeric_summary(row):
    count=row.get("count")
    valid=row.get("valid")
    if type(count) is not int or type(valid) is not int or not 0<=valid<=count:
        raise ValueError("invalid sample counts")
    if not valid:
        return None
    low,high,mean=(row.get(k) for k in ("min","max","mean"))
    if not all(finite_number(x) for x in (low,high,mean)) or low>high or not low-1e-8<=mean<=high+1e-8:
        raise ValueError("invalid statistics")
    return dict(min=low,max=high,mean=mean,valid=valid,count=count)


def compare(before,after,*,before_key,after_key,same_vehicle=False,
            same_ecu=False,same_regime=False):
    if not all(x is True for x in (same_vehicle,same_ecu,same_regime)):
        raise ValueError("operator must confirm same vehicle, ECU and operating conditions")
    if before.get("provenance")!=after.get("provenance"):
        raise ValueError("do not mix recording provenance")
    if before.get("binding_invalidated") or after.get("binding_invalidated"):
        raise ValueError("recording has invalidated identity/profile binding")
    a=extract(before,*before_key)
    b=extract(after,*after_key)
    comparisons=[]
    for key in sorted(set(a)|set(b)):
        left,right=a.get(key),b.get(key)
        row=dict(pgn=key[0],spn=key[1],name=(left or right).get("name"))
        if left is None or right is None:
            row.update(status="missing_before" if left is None else "missing_after")
        elif not isinstance(left.get("unit"),str) or left["unit"]!=right.get("unit"):
            row.update(status="unit_mismatch")
        else:
            va,vb=numeric_summary(left),numeric_summary(right)
            row.update(unit=left["unit"],before=va,after=vb)
            if va is None or vb is None:
                row.update(status="insufficient_valid_data")
            else:
                delta=vb["mean"]-va["mean"]
                pct=100*delta/abs(va["mean"]) if va["mean"]!=0 else None
                # Avoid arithmetic overflow in imported malformed data.
                if not finite_number(delta) or (pct is not None and not finite_number(pct)):
                    row.update(status="invalid_arithmetic")
                else:
                    row.update(status="descriptive_difference",delta_mean=delta,
                               delta_mean_percent=pct,
                               ranges_overlap=va["min"]<=vb["max"] and vb["min"]<=va["max"])
        comparisons.append(row)
    return dict(schema="traksos.kamaz.comparison.v1",reference_only=True,
                vehicle_validated=False,provenance=before.get("provenance"),
                before_key=list(before_key),after_key=list(after_key),
                operator_assertions=dict(same_vehicle=True,same_ecu=True,same_regime=True),
                comparisons=comparisons,
                warning="Разница средних по отсчётам, не по времени; сравнивайте одинаковую нагрузку и режим. Не доказательство исправности или неисправности.")


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("before",type=Path)
    parser.add_argument("after",type=Path)
    for prefix in ("before","after"):
        parser.add_argument(f"--{prefix}-bus",required=True)
        parser.add_argument(f"--{prefix}-source",required=True,type=lambda v:int(v,0))
        parser.add_argument(f"--{prefix}-epoch",required=True,type=int)
    parser.add_argument("--same-vehicle",action="store_true")
    parser.add_argument("--same-ecu",action="store_true")
    parser.add_argument("--same-regime",action="store_true")
    args=parser.parse_args()
    result=compare(load_report(args.before),load_report(args.after),
                   before_key=(args.before_bus,args.before_source,args.before_epoch),
                   after_key=(args.after_bus,args.after_source,args.after_epoch),
                   same_vehicle=args.same_vehicle,same_ecu=args.same_ecu,same_regime=args.same_regime)
    print(json.dumps(result,ensure_ascii=False,allow_nan=False))

if __name__=="__main__":
    main()
