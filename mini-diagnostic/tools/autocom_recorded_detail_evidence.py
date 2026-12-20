#!/usr/bin/env python3
"""Offline census of recorded 17/57 detail reads; no command generation or I/O.

Original USBPcap only. The 18/58 list profile is a recorded local label,
not an OEM identity. Detail operations are distinct from list/erase pairs.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
import re
from pathlib import Path

from compare_cdp_sessions import frames
from autocom_clear_recorded_index import trace_pairs, read_profiles, index as clear_index
from autocom_clear_source_audit import MAX_INPUT, SETUP, RESET, route_data, decimal_reply, list_result
from autocom_addressed_read_sequence_audit import adapter_status


def digest(s):
    return hashlib.sha256(s.encode("ascii")).hexdigest()


def refs(tx,rx):
    return {"tx":tx,"rx":rx}


def detail_audit(pairs,profiles):
    """One bounded recorded capture, complete paired lines, device-local chronology."""
    pairs=list(pairs)
    if len(pairs)>100000:
        raise ValueError("Too many pairs")
    clear_refs=defaultdict(list)
    for e in clear_index(iter(pairs),profiles):
        if not e["recorded_read_profile"]:
            continue
        for role in ("before","after"):
            if role=="before" and not e["comparable"]:
                continue
            p=e[role]
            if p is not None:
                clear_refs[(e["device"],p["tx"],p["rx"])].append(
                    {"relation":role,"erase":refs(e["clear"]["tx"],e["clear"]["rx"])})
    events=[]
    states={}
    order={}
    for dev,tx,rx,cmd,reply in pairs:
        if rx<=order.get(dev,0) or (tx is not None and not order.get(dev,0)<tx<rx):
            raise ValueError("Nonmonotonic detail capture")
        order[dev]=rx
        if cmd is None:
            states.pop(dev,None)
            continue
        f=cmd.split("_")[0]
        if f in RESET:
            states.pop(dev,None)
        d=route_data(cmd)
        if f in SETUP:
            if d and d[4][0]==0x3e and reply=="*2":
                states[dev]={"peer":tuple(d[2:4]),"open":refs(tx,rx),"list":None}
            continue
        st=states.get(dev)
        if not d:
            if adapter_status(cmd,reply)!="busy":
                states.pop(dev,None)
            continue
        fam,fields,tar,test,body=d
        if st and st["peer"]!=(tar,test):
            states.pop(dev,None)
            st=None
        r=decimal_reply(reply)
        sid=body[0]
        if fam=="*608" and sid==0x17:
            fmt=fields[0]
            accepted=(len(body)==3 and all(re.fullmatch(r"[0-9A-F]{2}",v) for v in fields) and
                ((fmt=="83" and len(fields)==6) or
                (fmt=="80" and len(fields)==7) or (fmt=="08" and len(fields)==8 and fields[1]=="80")))
            prev=st["list"] if st else None
            reason="NO_VERIFIED_LIST"
            valid=False
            if not accepted:
                reason="UNRECOGNIZED_DETAIL_FORM"
            elif reply=="*255":
                reason="INTERMEDIATE_UNCONFIRMED"
            elif reply=="*!":
                reason="ADAPTER_REJECTION"
            elif not r or len(r)!=11 or r[:2]!=(87,1):
                reason="UNCONFIRMED_REPLY_SHAPE"
            elif r[2:4]!=tuple(body[1:]):
                reason="ECHO_MISMATCH"
            elif prev:
                code=tuple(body[1:])
                if code not in prev["codes"]:
                    reason="CODE_NOT_IN_LIST"
                elif prev["codes"][code]!=r[4]:
                    reason="LIST_STATUS_MISMATCH"
                else:
                    reason="ECHO_AND_LIST_STATUS_MATCH"
                    valid=True
            list_ref=prev["ref"] if prev else None
            relation=clear_refs[(dev,list_ref["tx"],list_ref["rx"])] if list_ref else []
            events.append({"device":dev,"detail":refs(tx,rx),
                "opening":st["open"] if st else None,"list":list_ref,
                "recorded_profile":prev["profile"] if prev else None,
                "request_form": {"83":"short","80":"explicit-length","08":"prefixed-explicit-length"}.get(fmt,"other"),
                "response_state":reason,"detail_confirmed":valid,
                "erase_list_relations":relation,"request_sha256":digest(cmd),"reply_sha256":digest(reply),
                "request":cmd,"reply":reply,"oem_full_profile_key":None,"live_authorization":False})
            # An ambiguous/refused detail may be followed by extra replies;
            # never let later details inherit the previous list in that case.
            if not valid and st:
                st["list"]=None
            continue
        if not st:
            continue
        if sid in (0x18,0xa1):
            st["list"]=None
            p=profiles.get(cmd)
            result=list_result(fam,fields,body,r)
            if result and p and p["width"]==3 and result[0]=="18" and result[1] in p["observed_counts"]:
                codes={tuple(r[i:i+2]):r[i+2] for i in range(2,len(r),3)}
                if len(codes)==result[1] and (0,0) not in codes:
                    st["list"]={"ref":refs(tx,rx),"profile":p["profile"],"codes":codes}
        elif fam=="*608" and sid in (0x21,0x22):
            size=2 if sid==0x21 else 3
            # A matching read echo only, not a decoded parameter/identity.
            if not (len(body)>=size and r and r[:size]==(sid+64,*body[1:size])):
                st["list"]=None
        else:
            # Clear, session-control and unknown non-list operations
            # invalidate the list used for detail matching.
            st["list"]=None
    return events


def capture(path,devices,profiles):
    if not 0<path.stat().st_size<=MAX_INPUT:
        raise ValueError("Capture size")
    h=hashlib.sha256(path.read_bytes()).hexdigest()
    rows=list(frames(path,devices))
    if len(rows)>100000 or len({r[2] for r in rows})!=len(rows):
        raise ValueError("Oversized/ambiguous frames")
    return [{"capture":path.name,"capture_sha256":h,**e}
            for e in detail_audit(trace_pairs(rows),profiles)]


def summarize(events):
    if len({(e["capture_sha256"],e["device"],e["detail"]["tx"],e["detail"]["rx"]) for e in events})!=len(events):
        raise ValueError("Duplicate observation")
    confirmed=[e for e in events if e["detail_confirmed"]]
    groups=defaultdict(Counter)
    for e in events:
        groups[e["recorded_profile"] or "UNBOUND"][e["response_state"]]+=1
    return {"observed_detail_attempts":len(events),"confirmed_detail_pairs":len(confirmed),
            "distinct_exact_detail_requests":len({e["request"] for e in events}),
            "distinct_confirmed_detail_requests":len({e["request"] for e in confirmed}),
            "response_states":dict(Counter(e["response_state"] for e in events)),
            "request_forms":dict(Counter(e["request_form"] for e in events)),
            "by_recorded_profile":{k:dict(v) for k,v in sorted(groups.items())},
            "confirmed_by_erase_list_relation":dict(Counter(r["relation"] for e in confirmed
                for r in e["erase_list_relations"])),
            "observations":[{k:v for k,v in e.items() if k not in ("request","reply")} for e in events],
            "new_exact_oem_profile_bindings":0,"live_authorization":False}


def private_csv(path,events):
    fields=("capture","capture_sha256","device","recorded_profile","request_form","response_state",
            "detail_confirmed","tx_frame","rx_frame","list_tx_frame","list_rx_frame",
            "opening_tx_frame","opening_rx_frame","request","reply","request_sha256","reply_sha256",
            "oem_full_profile_key","live_authorization","evidence_scope")
    with path.open("x",encoding="utf-8-sig",newline="") as out:
        writer=csv.DictWriter(out,fieldnames=fields,delimiter=";")
        writer.writeheader()
        for e in events:
            row={k:e.get(k) for k in fields}
            row.update(tx_frame=e["detail"]["tx"],rx_frame=e["detail"]["rx"],
                list_tx_frame=(e["list"] or {}).get("tx"),list_rx_frame=(e["list"] or {}).get("rx"),
                opening_tx_frame=(e["opening"] or {}).get("tx"),opening_rx_frame=(e["opening"] or {}).get("rx"),
                evidence_scope="OBSERVED_DETAIL_ONLY_NOT_REPLAY")
            writer.writerow(row)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for n in ("capture-a","capture-b","profile-source"):
        parser.add_argument("--"+n,type=Path,required=True)
    parser.add_argument("--private-csv",type=Path)
    a=parser.parse_args()
    profiles=read_profiles(a.profile_source)
    events=capture(a.capture_a,{9,14},profiles)+capture(a.capture_b,{5},profiles)
    report=summarize(events)
    if a.private_csv:
        private_csv(a.private_csv,events)
    print(json.dumps(report,indent=2,ensure_ascii=False))


if __name__=="__main__":
    main()
