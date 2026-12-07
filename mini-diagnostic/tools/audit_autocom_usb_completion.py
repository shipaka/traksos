"""Offline USBPcap >=1.5 control-transfer completion audit, one selected device.
No hardware I/O or replay. Counts only; not confirmation of VCI command semantics.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import subprocess
import tempfile
from review_autocom_usb_setup import number

FIELDS=("frame.number","usb.irp_id","usb.control_stage","usb.usbd_status",
        "usb.setup.bRequest","frame.cap_len","frame.len")

def audit(rows):
    pending={}
    counts=Counter()
    issues=Counter()
    previous=0
    total=0
    for line in rows:
        total+=1
        if total>100000:
            raise ValueError("Control row limit")
        fields=line.rstrip("\r\n").split("\t")
        if len(fields)!=7:
            issues["invalid_row"]+=1
            continue
        try:
            frame=number(fields[0],10**12)
            irp=fields[1]
            # IRP IDs may be up to 64 bits; do not emit them.
            import re
            if not re.fullmatch(r"0[xX][0-9a-fA-F]{1,16}|[0-9]{1,20}",irp):
                raise ValueError("Invalid IRP")
            irp=int(irp,16 if irp.lower().startswith("0x") else 10)
            if not 0<=irp<2**64:
                raise ValueError("IRP range")
            stage=number(fields[2],255)
            status=number(fields[3],2**32-1)
            cap=number(fields[5],2**32-1)
            original=number(fields[6],2**32-1)
            if frame<=previous or cap>original:
                raise ValueError("Frame order or length")
        except ValueError:
            issues["invalid_or_ambiguous_row"]+=1
            continue
        previous=frame
        if cap<original:
            issues["truncated_frame"]+=1
            pending.pop(irp,None)
            continue
        if stage==0:
            try:
                request=number(fields[4],255)
            except ValueError:
                issues["missing_setup"]+=1
                pending.pop(irp,None)
                continue
            counts["setup"]+=1
            if irp in pending:
                issues["overlapping_irp"]+=1
                pending.pop(irp,None)
                continue
            if len(pending)>=4096:
                raise ValueError("Pending request limit")
            pending[irp]=request
        elif stage==3:
            counts["completion"]+=1
            if irp not in pending:
                issues["unmatched_completion"]+=1
                continue
            pending.pop(irp)
            counts["paired_success" if status==0 else "paired_failure"]+=1
        else:
            issues["legacy_or_unknown_stage"]+=1
            pending.pop(irp,None)
    if pending:
        issues["missing_completion"]+=len(pending)
    return {"rows":total,"counts":dict(counts),"issues":dict(issues),
            "all_observed_setups_completed_successfully":bool(counts["setup"]) and not issues
                and counts["setup"]==counts["paired_success"],
            "cold_start_proven":False,"vci_initialization_proven":False,
            "ecu_read_verified":False,"replay_authorized":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("capture",type=Path)
    p.add_argument("--bus",required=True,type=int)
    p.add_argument("--device",required=True,type=int)
    p.add_argument("--tshark",default="tshark")
    a=p.parse_args()
    if not 0<=a.bus<=65535 or not 1<=a.device<=127:
        p.error("Invalid bus/address")
    if not a.capture.is_file() or not 0<a.capture.stat().st_size<=256*1024*1024:
        p.error("Capture missing, empty or too large")
    cmd=[a.tshark,"-n","-r",str(a.capture),"-Y",
        f"usb.bus_id == {a.bus} && usb.device_address == {a.device} && usb.irp_id && usb.control_stage",
        "-T","fields","-E","occurrence=a","-E","aggregator=,"]+[v for field in FIELDS for v in ("-e",field)]
    try:
        with tempfile.TemporaryFile(mode="w+b") as output:
            subprocess.run(cmd,stdout=output,stderr=subprocess.PIPE,timeout=90,check=True)
            if output.tell()>8*1024*1024:
                raise ValueError("Dissection output limit")
            output.seek(0)
            report=audit(row.decode("ascii") for row in output)
        print(json.dumps(report,indent=2))
    except (OSError,ValueError,UnicodeError,subprocess.SubprocessError) as e:
        p.error("Completion audit failed: "+type(e).__name__)

if __name__=="__main__":
    main()
