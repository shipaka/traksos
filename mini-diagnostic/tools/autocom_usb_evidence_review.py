"""One-command offline review of two isolated Windows USBPcap sessions.
No hardware access, replay, raw parameter or payload export.
"""
import argparse
import hashlib
import json
from pathlib import Path
import subprocess
import tempfile
from review_autocom_usb_setup import FIELDS as SETUP_FIELDS, number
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

DESCRIPTOR_FIELDS=("usb.bus_id","usb.device_address","usb.idVendor","usb.idProduct","frame.cap_len","frame.len")

def discover(rows):
    # Report candidate addresses, never serials or other descriptor strings.
    # Require actual descriptor observations; never infer identity from FTDI traffic alone.
    observed={}
    for i,line in enumerate(rows):
        if i>=100000:
            raise ValueError("Descriptor row limit")
        parts=line.rstrip("\\r\\n").split("\\t")
        if len(parts)!=6:
            raise ValueError("Ambiguous descriptor row")
        bus,address,vid,pid,cap,original=[number(x,m) for x,m in zip(
            parts,(65535,127,65535,65535,2**32-1,2**32-1))]
        if cap!=original:
            raise ValueError("Truncated device descriptor")
        if address==0:
            continue
        observed.setdefault((bus,address),set()).add((vid,pid))
    exact=[addr for addr,ids in observed.items() if (0x0403,0xD6DA) in ids]
    if len(exact)!=1 or len(observed[exact[0]])!=1:
        raise ValueError("No unique CDP+ descriptor candidate; supply explicit bus/device after private review")
    return exact[0]

def discover_address(exe,path):
    cmd=[exe,"-n","-r",str(path),"-Y","usb.idVendor && usb.idProduct",
         "-T","fields","-E","occurrence=a","-E","aggregator=,"]+[
             v for field in DESCRIPTOR_FIELDS for v in ("-e",field)]
    return discover(read_rows(cmd))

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
        p.add_argument("--"+label+"-bus",type=int)
        p.add_argument("--"+label+"-device",type=int)
    p.add_argument("--auto",action="store_true",help="Require one unambiguous CDP+ VID/PID descriptor candidate per capture")
    p.add_argument("--tshark")
    a=p.parse_args()
    try:
        exe=a.tshark or find_tshark()
        if not exe:
            raise ValueError("TShark unavailable")
        x,y=digest(a.first),digest(a.second)
        if a.first.samefile(a.second) or x==y:
            raise ValueError("Duplicate capture; record two independent sessions")
        if a.auto:
            if any(v is not None for v in (a.first_bus,a.first_device,a.second_bus,a.second_device)):
                raise ValueError("Choose automatic or explicit selection, not both")
            first_address=discover_address(exe,a.first)
            second_address=discover_address(exe,a.second)
        else:
            if any(v is None for v in (a.first_bus,a.first_device,a.second_bus,a.second_device)):
                raise ValueError("Specify both bus/device pairs or --auto")
            first_address=(a.first_bus,a.first_device)
            second_address=(a.second_bus,a.second_device)
            selector(*first_address)
            selector(*second_address)
        first=collect(exe,a.first,*first_address)
        second=collect(exe,a.second,*second_address)
        if digest(a.first)!=x or digest(a.second)!=y:
            raise ValueError("Capture changed during review")
        result=report(first,second)
        result["selection"]={"mode":"descriptor_candidate" if a.auto else "operator_selected",
            "first":{"bus":first_address[0],"address":first_address[1]},
            "second":{"bus":second_address[0],"address":second_address[1]},
            "identity_verified":False}
        print(json.dumps(result,indent=2))
    except (OSError,ValueError,UnicodeError,subprocess.SubprocessError) as e:
        p.error("Review stopped: "+type(e).__name__+". Check complete descriptor capture, or specify both bus/device pairs after private review.")

if __name__=="__main__":
    main()
