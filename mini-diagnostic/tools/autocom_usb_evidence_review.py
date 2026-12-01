"""One-command offline review of two isolated Windows USBPcap sessions.
No hardware access, replay, raw parameter or payload export.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from review_autocom_usb_setup import FIELDS as SETUP_FIELDS
from audit_autocom_usb_completion import FIELDS as COMPLETION_FIELDS, audit
from compare_autocom_usb_setup import compare
from analyze_autocom_usb import analyze, tshark_args
from autocom_capture_wizard import find_tshark

MAX_CAPTURE=128*1024*1024
MAX_OUTPUT=8*1024*1024

def digest(path):
    if not path.is_file() or not 0<path.stat().st_size<=MAX_CAPTURE:
        raise ValueError("Capture missing, empty or too large")
    h=hashlib.sha256()
    with path.open("rb") as f:
        total=0
        while True:
            data=f.read(1024*1024)
            if not data:
                break
            total+=len(data)
            if total>MAX_CAPTURE:
                raise ValueError("Capture size limit")
            h.update(data)
    return h.digest()

def selector(bus,device):
    if not 0<=bus<=65535 or not 1<=device<=127:
        raise ValueError("Invalid USB bus/address")
    return f"usb.bus_id == {bus} && usb.device_address == {device}"

def command(exe,path,bus,device,fields,extra):
    return [exe,"-n","-r",str(path),"-Y",selector(bus,device)+" && "+extra,
            "-T","fields","-E","occurrence=a","-E","aggregator=,"]+[
                part for field in fields for part in ("-e",field)]

def read_rows(cmd):
    with tempfile.TemporaryFile(mode="w+b") as output:
        subprocess.run(cmd,stdout=output,stderr=subprocess.PIPE,timeout=90,check=True)
        if output.tell()>MAX_OUTPUT:
            raise ValueError("Dissection output limit")
        output.seek(0)
        return output.read(MAX_OUTPUT+1).decode("ascii").splitlines()

def collect(exe,path,bus,device):
    setup=read_rows(command(exe,path,bus,device,SETUP_FIELDS,"usb.setup.bRequest"))
    completion=audit(read_rows(command(exe,path,bus,device,COMPLETION_FIELDS,
                                      "usb.irp_id && usb.control_stage")))
    envelopes=analyze(read_rows(tshark_args(exe,path,bus,device)))
    return setup,completion,envelopes

def report(first,second):
    a,ac,af=first
    b,bc,bf=second
    setup=compare(a,b)
    def clean(completion,frames,n):
        return (completion["all_observed_setups_completed_successfully"]
                and completion["counts"].get("setup")==n
                and frames["frames"].get("TX",0)>0
                and frames["frames"].get("RX",0)>0
                and not frames["issues"])
    candidate=(setup["outcome"]=="MATCHING_SETUP_OBSERVATIONS"
               and clean(ac,af,setup["first_valid_setup_rows"])
               and clean(bc,bf,setup["second_valid_setup_rows"]))
    return {"schema":1,"scope":"selected USBPcap observations only",
            "result":"CANDIDATE_FOR_MANUAL_REVIEW" if candidate else "NEEDS_MORE_EVIDENCE",
            "setup_comparison":setup,
            "first":{"completion":ac,"envelopes":af},
            "second":{"completion":bc,"envelopes":bf},
            "cold_start_proven":False,"same_adapter_proven":False,
            "ecu_read_verified":False,"replay_authorized":False}

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("first",type=Path)
    p.add_argument("second",type=Path)
    for label in ("first","second"):
        p.add_argument("--"+label+"-bus",required=True,type=int)
        p.add_argument("--"+label+"-device",required=True,type=int)
    p.add_argument("--tshark")
    a=p.parse_args()
    try:
        exe=a.tshark or find_tshark()
        if not exe:
            raise ValueError("TShark unavailable")
        selector(a.first_bus,a.first_device)
        selector(a.second_bus,a.second_device)
        x,y=digest(a.first),digest(a.second)
        if a.first.samefile(a.second) or x==y:
            raise ValueError("Duplicate capture; record two independent sessions")
        first=collect(exe,a.first,a.first_bus,a.first_device)
        second=collect(exe,a.second,a.second_bus,a.second_device)
        if digest(a.first)!=x or digest(a.second)!=y:
            raise ValueError("Capture changed during review")
        print(json.dumps(report(first,second),indent=2))
    except (OSError,ValueError,UnicodeError,subprocess.SubprocessError) as e:
        p.error("Review stopped: "+type(e).__name__)

if __name__=="__main__":
    main()
