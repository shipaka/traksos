"""Offline inspect USB setup packets for a selected device.
No hardware access, no replay, no inferred baud rate or relay state.
Output is counts of setup request types, never payloads or setup argument values.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import tempfile

FIELDS=("frame.number","usb.bmRequestType","usb.setup.bRequest","usb.setup.wValue",
        "usb.setup.wIndex","usb.setup.wLength","frame.cap_len","frame.len")

def number(value,maximum):
    if not re.fullmatch(r"(?:0[xX][0-9A-Fa-f]{1,8}|[0-9]{1,12})",value):
        raise ValueError("Invalid USB setup field")
    result=int(value,16 if value.lower().startswith("0x") else 10)
    if not 0<=result<=maximum:
        raise ValueError("USB setup field out of range")
    return result

def summarize(rows, on_setup=None):
    counts=Counter()
    issues=Counter()
    previous=0
    total=0
    for line in rows:
        total+=1
        if total>100000:
            raise ValueError("Setup row limit")
        fields=line.rstrip("\r\n").split("\t")
        if len(fields)!=8:
            issues["invalid_row"]+=1
            continue
        try:
            frame,kind,request,value,index,length,cap,original=[number(x,m) for x,m in zip(
                fields,(10**12,255,255,65535,65535,65535,2**32-1,2**32-1))]
            if frame<=previous or cap>original:
                raise ValueError("Frame order or length")
        except ValueError:
            issues["invalid_or_ambiguous_setup"]+=1
            continue
        previous=frame
        if cap<original:
            issues["truncated_frame"]+=1
            continue
        category={0:"standard",1:"class",2:"vendor",3:"reserved"}[(kind>>5)&3]
        direction="IN" if kind&128 else "OUT"
        counts[f"{category}/{direction}/0x{request:02X}"]+=1
        if on_setup is not None:
            on_setup((kind,request,value,index,length))
    return {"setup_rows":total,"request_counts":dict(sorted(counts.items())),
            "issues":dict(issues),"cold_start_proven":False,"response_success_proven":False,
            "replay_authorized":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("capture",type=Path)
    p.add_argument("--bus",required=True,type=int)
    p.add_argument("--device",required=True,type=int)
    p.add_argument("--tshark",default="tshark")
    a=p.parse_args()
    if not 0<=a.bus<=65535 or not 1<=a.device<=127:
        p.error("Invalid bus or address")
    if not a.capture.is_file() or not 0<a.capture.stat().st_size<=256*1024*1024:
        p.error("Capture missing, empty or too large")
    cmd=[a.tshark,"-n","-r",str(a.capture),"-Y",
         f"usb.bus_id == {a.bus} && usb.device_address == {a.device} && usb.setup.bRequest",
         "-T","fields","-E","occurrence=a","-E","aggregator=,"]+[part for field in FIELDS for part in ("-e",field)]
    try:
        with tempfile.TemporaryFile(mode="w+b") as out:
            subprocess.run(cmd,stdout=out,stderr=subprocess.PIPE,timeout=90,check=True)
            if out.tell()>8*1024*1024:
                raise ValueError("Setup output limit")
            out.seek(0)
            report=summarize(row.decode("ascii") for row in out)
        print(json.dumps(report,indent=2))
    except (OSError,ValueError,UnicodeError,subprocess.SubprocessError) as e:
        p.error("Setup review failed: "+type(e).__name__)

if __name__=="__main__":
    main()
