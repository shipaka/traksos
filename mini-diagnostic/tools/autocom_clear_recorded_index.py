#!/usr/bin/env python3
"""Private reference extraction from *recorded* MP3 USBPcap sessions.

No transmission, replay, inferred OEM command or authorization. The private
CSV is optional and contains only actual observed pairs, not a send script.
The Git-visible default report contains frame references and fingerprints.
"""
import argparse
from collections import Counter
import csv
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_source_audit import (
    RESET, SETUP, clear_form, decimal_reply, list_result, route_data, MAX_INPUT,
)
from compare_cdp_sessions import frames, payload

# Exact source grammar for the current independently recorded Java profile
# definitions. Do not fall back to a target address or a human label.
ENTRY=re.compile(r'^\s*([A-Z][A-Z0-9_]*)\("([^"]+)",\s*(?:a1\("([0-9]+)",\s*"([0-9A-F]{2})"\)|"(\*[^"]+)"),\s*([345]),\s*([0-9, ]+)\)[,;]\s*$')
A1_HELPER='return "*609_" + family + "_3_87_" + target + "_F2_A1_FF_FF_FF_FF_FF_FF";'


def read_profiles(path):
    if not 0<path.stat().st_size<=256*1024:
        raise ValueError("Profile source size")
    text=path.read_text(encoding="utf-8")
    if text.count(A1_HELPER)!=1:
        raise ValueError("A1 request helper changed")
    m=re.search(r"enum Profile\s*\{(.*?);",text,re.S)
    if m is None:raise ValueError("Profile source not found")
    lines=[x for x in (m[1]+";").splitlines() if x.strip()]
    out={}
    for line in lines:
        hit=ENTRY.fullmatch(line)
        if hit is None:raise ValueError("Unexpected recorded profile declaration")
        key,label,family,target,request,width,counts=hit.groups()
        if request is None:
            request=f"*609_{family}_3_87_{target}_F2_A1_FF_FF_FF_FF_FF_FF"
        fam,fields,addr,tester,body=route_data(request)
        if tester!=0xf2 or request in out or not (body and body[0] in (0x18,0xa1)):
            raise ValueError("Invalid or duplicate recorded profile")
        if any(x["profile"]==key for x in out.values()):
            raise ValueError("Duplicate recorded profile")
        out[request]={"profile":key,"label":label,"target":f"{addr:02X}",
                      "observed_counts":tuple(int(x.strip()) for x in counts.split(",")),
                      "width":int(width)}
    if not out:raise ValueError("No recorded profiles")
    return out


def trace_pairs(rows):
    pending={}
    for dev,ep,frame,stamp,line in rows:
        if ep==2:
            if dev in pending:raise ValueError("Overlapping requests")
            pending[dev]=(frame,stamp,line)
        elif ep==129:
            if dev not in pending:
                # Do not silently let an unassociated response preserve proof.
                yield dev,None,frame,None,line
                continue
            tx,start,cmd=pending.pop(dev)
            if frame<=tx or not 0<=stamp-start<=10:
                raise ValueError("Invalid pair order/time")
            yield dev,tx,frame,cmd,line
    if pending:raise ValueError("Incomplete request")


def make_pair(tx,rx,cmd,reply):
    return {"tx":tx,"rx":rx,"cmd":cmd,"reply":reply}


def list_pair(pair,profile_rows,parsed):
    profile=profile_rows.get(pair["cmd"])
    widths={"18":3,"A1-114":4,"A1-115":5}
    matches=bool(profile and parsed and widths.get(parsed[0])==profile["width"] and
                 parsed[1] in profile["observed_counts"])
    return {**pair,"result":parsed,"profile":profile["profile"] if matches else None,
            "profile_match":matches}


def close_pair(pair,target,opening):
    fam,*rest=pair["cmd"].split("_")
    if fam!="*607" or not rest or pair["reply"]!="*1":return False
    try:
        tar,test,body=payload(rest)
    except (ValueError,TypeError):
        return False
    return ((tar,test)==target and bool(body) and body[0]==0x82
            and rest[0]==opening["cmd"].split("_")[2])


def envelope_hash(cmd):
    # Only the three already observed validated clear forms. Mask *only*
    # their physical target token; never normalize body/length/tester.
    fam,fs,tar,test,body=route_data(cmd)
    if clear_form(fam,fs,body) not in {"long","short","explicit-length"}:
        return None
    parts=cmd.split("_")
    if parts[0]!="*608" or int(parts[2],16)!=tar:
        raise ValueError("Unexpected recorded clear layout")
    parts[2]="{TARGET}"
    return hashlib.sha256("_".join(parts).encode("ascii")).hexdigest()


def index(observations,profiles):
    current={}
    events=[]
    order={}
    def finish(dev,reason,pair=None):
        state=current.pop(dev,None)
        if not state:return
        for e in state["events"]:
            e["end_reason"]=reason
            e["close"]=pair if reason=="close" and pair and close_pair(pair,state["target"],state["opening"]) else None
            e["close_confirmed"]=e["close"] is not None
            e["same_opening_context"]=bool(e["opening"] and e["after"])
    for dev,tx,rx,cmd,reply in observations:
        if rx<=order.get(dev,0) or (tx is not None and not order.get(dev,0)<tx<rx):
            raise ValueError("Nonmonotonic device frames")
        order[dev]=rx
        if cmd is None:
            finish(dev,"unassociated_response")
            continue
        p=make_pair(tx,rx,cmd,reply)
        family=cmd.split("_")[0]
        if family in RESET:
            finish(dev,"close" if family=="*607" else "new_open" if family in SETUP else "reset",p)
        d=route_data(cmd)
        if not d:
            # Exact observed adapter power-status query, not an ECU route
            # and not ignition proof. Reject failed/other non-addressed pairs.
            if cmd=="*203" and re.fullmatch(r"\*1 [0-9]{1,5}",reply):
                continue
            if family not in RESET:
                finish(dev,"unclassified_command")
            continue
        fam,fields,tar,test,body=d
        target=(tar,test)
        if fam in SETUP:
            if reply=="*2" and body and body[0]==0x3e:
                current[dev]={"target":target,"opening":p,"last":None,"events":[],"pending":None,
                              "pre_other":0,"after_other":0}
            continue
        st=current.get(dev)
        if st and st["target"]!=target:
            finish(dev,"target_changed")
            st=None
        form=clear_form(fam,fields,body)
        if form:
            if st and st["pending"]:
                st["pending"]=None
            pos=form in {"long","short","explicit-length"} and decimal_reply(reply)==(0x54,)+(255,)*(len(body)-1)
            e={"device":dev,"target":f"{tar:02X}","tester":f"{test:02X}",
               "form":form,"clear":p,"positive_reply":pos,"opening":st["opening"] if st else None,
               "before":st["last"] if st else None,"after":None,"close":None,
               "end_reason":"no_opening","close_confirmed":False,"same_opening_context":False,
               "other_addressed_requests_before_clear":st["pre_other"] if st else None,
               "other_addressed_requests_before_followup":None,
               "envelope_sha256":envelope_hash(cmd),"live_authorization":False}
            events.append(e)
            if st:
                st["events"].append(e);st["last"]=None;st["pending"]=e if pos else None
                st["after_other"]=0
            continue
        if not st:continue
        if body[0] in (0x18,0xa1):
            item=list_pair(p,profiles,list_result(fam,fields,body,decimal_reply(reply)))
            if st["pending"]:
                e=st["pending"];e["after"]=item
                e["other_addressed_requests_before_followup"]=st["after_other"]
                st["pending"]=None
            st["last"]=item
        else:
            st["pre_other"]+=1
            if st["pending"]:st["after_other"]+=1
    for dev in list(current):
        finish(dev,"end_of_capture")
    for e in events:
        a,b=e["before"],e["after"]
        e["recorded_read_profile"]=(b["profile"] if e["positive_reply"] and e["same_opening_context"] and
                                   b and b["profile_match"] and e["other_addressed_requests_before_followup"]==0 else None)
        e["comparable"] = bool(e["recorded_read_profile"] and a and a["profile_match"] and
                               a["cmd"]==b["cmd"] and a["result"][0]==b["result"][0])
        e["before_count"]=a["result"][1] if e["comparable"] else None
        e["after_count"]=b["result"][1] if b and b["result"] else None
        e["oem_full_profile_key"] = None
    return events


def capture(path,devices,profiles):
    if not 0<path.stat().st_size<=MAX_INPUT:raise ValueError("Capture size")
    h=hashlib.sha256(path.read_bytes()).hexdigest()
    result=index(trace_pairs(frames(path,devices)),profiles)
    return [{"capture":path.name,"capture_sha256":h,**e} for e in result]


def summary(events):
    # Keep raw rows private. Frame references, exact hashes and counts only.
    out=[]
    for e in events:
        row={k:v for k,v in e.items() if k not in ("clear","opening","before","after","close")}
        for section in ("clear","opening","before","after","close"):
            pair=e[section]
            row[section]=None if pair is None else {
                "tx":pair["tx"],"rx":pair["rx"],
                "tx_sha256":hashlib.sha256(pair["cmd"].encode("ascii")).hexdigest(),
                "rx_sha256":hashlib.sha256(pair["reply"].encode("ascii")).hexdigest()}
        out.append(row)
    positive=[e for e in events if e["positive_reply"]]
    return {"events":out,"positive":len(positive),"exact_recorded_profiles":sum(bool(e["recorded_read_profile"]) for e in positive),
            "positive_with_close":sum(e["close_confirmed"] for e in positive),
            "comparable":sum(e["comparable"] for e in positive),
            "unique_exact_tx":len({e["clear"]["cmd"] for e in positive}),
            "masked_envelope_groups":dict(Counter(e["envelope_sha256"] for e in positive)),
            "bound_oem_profiles":0,"live_authorization":False}


def private_csv(path,events):
    fields=["capture","capture_sha256","device","target","tester","form","recorded_read_profile",
            "positive_reply","same_opening_context","close_confirmed","comparable","before_count","after_count",
            "other_addressed_requests_before_clear","other_addressed_requests_before_followup",
            "oem_full_profile_key","live_authorization","envelope_sha256","end_reason"]
    sections=("opening","before","clear","after","close")
    columns=["evidence_scope","preparation_not_exported"]+fields+[f"{s}_{k}" for s in sections for k in ("tx","rx","cmd","reply")]
    with path.open("x",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=columns,delimiter=";")
        writer.writeheader()
        for e in events:
            row={k:e[k] for k in fields}
            row.update(evidence_scope="RECORDED_EVIDENCE_ONLY_NOT_REPLAY", preparation_not_exported=True)
            for s in sections:
                p=e[s]
                for k in ("tx","rx","cmd","reply"):
                    row[f"{s}_{k}"]=p[k] if p else None
            writer.writerow(row)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture-a",type=Path,required=True)
    parser.add_argument("--capture-b",type=Path,required=True)
    parser.add_argument("--profile-source",type=Path,required=True)
    parser.add_argument("--private-csv",type=Path)
    a=parser.parse_args()
    profiles=read_profiles(a.profile_source)
    events=capture(a.capture_a,{9,14},profiles)+capture(a.capture_b,{5},profiles)
    if a.private_csv:private_csv(a.private_csv,events)
    print(json.dumps(summary(events),indent=2))


if __name__=="__main__":
    main()
