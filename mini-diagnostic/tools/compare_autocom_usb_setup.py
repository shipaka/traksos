"""Compare two independently collected USB setup recordings offline.
Requires normalized tshark rows from the same fields as review_autocom_usb_setup.
No device access, replay, raw parameter export or proof of cold-start success.
"""
import argparse
import json
from pathlib import Path
import hashlib
from review_autocom_usb_setup import summarize

MAX_BYTES=8*1024*1024
MAX_SETUP=4096

def read_setup(rows):
    sequence=[]
    def add(fields):
        if len(sequence)>=MAX_SETUP:
            raise ValueError("Setup sequence limit")
        sequence.append(fields)
    report=summarize(rows,add)
    return report,sequence

def compare(first,second):
    a,x=read_setup(first)
    b,y=read_setup(second)
    if a["issues"] or b["issues"] or not x or not y:
        outcome="INCOMPLETE"
        common=None
    else:
        common=0
        for p,q in zip(x,y):
            if p!=q:
                break
            common+=1
        outcome="MATCHING_SETUP_OBSERVATIONS" if x==y else "DIFFERENT_SETUP_OBSERVATIONS"
    return {"outcome":outcome,"first_valid_setup_rows":len(x),
            "second_valid_setup_rows":len(y),"matching_prefix_length":common,
            "first_issues":a["issues"],"second_issues":b["issues"],
            "cold_start_proven":False,"response_success_proven":False,
            "same_adapter_proven":False,"replay_authorized":False}

def load(path):
    if not path.is_file() or not 0<path.stat().st_size<=MAX_BYTES:
        raise ValueError("Capture export missing, empty or too large")
    with path.open("rb") as f:
        data=f.read(MAX_BYTES+1)
    if len(data)>MAX_BYTES:
        raise ValueError("Export size limit")
    return data

def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument("first",type=Path)
    p.add_argument("second",type=Path)
    a=p.parse_args()
    try:
        x,y=load(a.first),load(a.second)
        if a.first.samefile(a.second) or hashlib.sha256(x).digest()==hashlib.sha256(y).digest():
            raise ValueError("Supply two independently recorded exports, not a duplicate")
        print(json.dumps(compare(x.decode("ascii").splitlines(),y.decode("ascii").splitlines()),indent=2))
    except (OSError,ValueError,UnicodeError) as e:
        p.error("Setup comparison failed: "+str(e))

if __name__=="__main__":
    main()
