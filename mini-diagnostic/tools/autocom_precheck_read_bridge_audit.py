#!/usr/bin/env python3
"""Offline evidence of selection-to-list transitions in two Actros USBPcap files.

No adapter/ECU I/O, replay, ignition inference, authorization or private
identity/payload export. In particular precheck echo is not ECU identity.
"""
import argparse
from collections import Counter, deque
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_recorded_index import (
    trace_pairs, read_profiles, make_pair, list_pair, close_pair,
)
from autocom_clear_source_audit import MAX_INPUT, SETUP, RESET, route_data, decimal_reply, list_result
from compare_cdp_sessions import frames, payload

# Observed metadata sequence only; not a new Bluetooth send plan.
PREAMBLE_SIZE=11
META=("*203","*20A","*200","*201","*60b","*60bc","*203","*200","*201","*60b","*60bc")


def idle_status(p):
    m=re.fullmatch(r"\*0 ([0-9]{1,4})",p["reply"])
    return p["cmd"]=="*203" and bool(m and 1<=int(m[1])<=6000)


def preamble(history):
    """Match an observed suffix, retaining no serial number in report."""
    h=list(history)
    if len(h)!=PREAMBLE_SIZE or tuple(p["cmd"] for p in h)!=META:
        return False
    r=[p["reply"] for p in h]
    return (idle_status(h[0]) and idle_status(h[6]) and r[1]=="*CDP+"
            and bool(re.fullmatch(r"\*[0-9]{1,20}",r[2])) and r[2]==r[7]
            and r[3:6]==r[8:11]==["*3201","*128","*121"])


def identity_kind(d,reply):
    """Only the exact observed 2103 and F186 echo shapes, no data interpretation."""
    if d[0]!="*608":
        return None
    b=d[4]
    if b==[0x21,0x03]+[255]*5:
        echo,n,kind=(0x61,0x03),7,"2103"
    elif b==[0x22,0xf1,0x86]:
        echo,n,kind=(0x62,0xf1,0x86),19,"F186"
    else:
        return None
    raw=decimal_reply(reply)
    canonical=bool(re.fullmatch(r"\*(0|[1-9][0-9]{0,2})( (0|[1-9][0-9]{0,2}))+",reply))
    result=("REJECTED" if reply=="*!" else "INTERMEDIATE" if reply=="*255" else
            "VALID_ECHO" if canonical and raw and len(raw)==n and raw[:len(echo)]==echo
            else "OTHER_REPLY")
    return kind,result


def ref(p):
    return {"tx":p["tx"],"rx":p["rx"]} if p else None


def opening_digest(p):
    return hashlib.sha256(p["cmd"].encode("ascii")).hexdigest()


def audit(observations, profiles, stamps=None):
    scopes, candidates, histories, order = {}, {}, {}, {}
    observations_out=[]
    def gap(a,b):
        if stamps is None:
            return None
        dt=stamps[b]-stamps[a]
        if dt<0:raise ValueError("Nonmonotonic line timestamps")
        return round(dt*1000,3)

    def finish(dev,reason,pair=None):
        s=scopes.pop(dev,None)
        candidates.pop(dev,None)
        if not s:
            return
        close_ok=bool(s["ack"] and reason=="close" and pair and close_pair(pair,s["peer"],s["opening"]))
        if close_ok:
            close_ok=all(x==255 for x in payload(pair["cmd"].split("_")[1:])[2][1:])
        i=s["identities"]
        # The short precheck has only one or two exact matching identity
        # exchanges, not arbitrary requests or a status/pending response.
        pure=bool(s["ack"] and len(i) in (1,2) and len(i)==s["pairs"])
        repeated_equal=bool(i and all(x[0]["cmd"]==i[0][0]["cmd"] and
                            x[0]["reply"]==i[0][0]["reply"] for x in i))
        positive=bool(pure and repeated_equal and all(x[2]=="VALID_ECHO" for x in i))
        rejected=bool(pure and all(x[2]=="REJECTED" for x in i))
        successful=positive and close_ok
        first=s["first_list"]
        first_exact=bool(s["ack"] and first and first["profile_match"])
        link=s["link"] if first_exact else None
        row={"device":dev,"target":f'{s["peer"][0]:02X}',
             "opening":ref(s["opening"]),"opening_sha256":opening_digest(s["opening"]),
             "opening_ack":s["ack"],"exact_metadata_preamble":s["preamble"],
             "addressed_pairs":s["addressed"],"scope_pairs":s["pairs"],
             "first_list_profile":first["profile"] if first_exact else None,
             "first_list":ref(first),
             "first_list_exact":first_exact,
             "first_identity_kind":i[0][1] if i else None,
             "identity_pairs":len(i),"identity_reply_classes":[x[2] for x in i],
             "pure_identity_window":pure,"identity_copies_equal":repeated_equal,
             "pure_rejected_identity_window":rejected,
             "precheck_echo_and_close":successful,
             "close_confirmed":close_ok,"close":ref(pair) if close_ok else None,
             "end_reason":reason,
             "linked_precheck":link,
             "ignition_verified":False,"live_authorization":False}
        observations_out.append(row)
        if successful:
            candidates[dev]={"peer":s["peer"],"row":row,"idle_pairs":[]}

    for dev,tx,rx,cmd,reply in observations:
        if rx<=order.get(dev,0) or (tx is not None and not order.get(dev,0)<tx<rx):
            raise ValueError("Nonmonotonic device frames")
        order[dev]=rx
        history=histories.setdefault(dev,deque(maxlen=PREAMBLE_SIZE))
        if cmd is None:
            finish(dev,"unassociated_response")
            history.clear()
            continue
        p=make_pair(tx,rx,cmd,reply)
        f=cmd.split("_")[0]
        d=route_data(cmd)
        if f in SETUP:
            # Candidate must be strictly previous closed short scope, same
            # device/peer, with exactly two idle replies and nothing else.
            candidate=candidates.pop(dev,None)
            finish(dev,"new_open")
            link=None
            if (candidate and d and reply=="*2" and d[4][0]==0x3e and
                candidate["peer"]==(d[2],d[3]) and len(candidate["idle_pairs"])==2):
                c=candidate["row"]
                a,b=candidate["idle_pairs"]
                link={"opening":c["opening"],"close":c["close"],
                      "idle_statuses":[ref(a),ref(b)],
                      "precheck_opening_sha256":c["opening_sha256"],
                      "same_exact_opening":c["opening_sha256"]==opening_digest(p),
                      "exact_metadata_preamble":c["exact_metadata_preamble"],
                      "close_ack_to_first_idle_tx_ms":gap(c["close"]["rx"],a["tx"]),
                      "first_idle_ack_to_second_idle_tx_ms":gap(a["rx"],b["tx"]),
                      "second_idle_ack_to_open_tx_ms":gap(b["rx"],tx)}
            if d:
                scopes[dev]={"peer":(d[2],d[3]),"opening":p,
                             "ack":reply=="*2" and d[4][0]==0x3e,
                             "preamble":preamble(history),"link":link,
                             "identities":[],"first_list":None,"pairs":0,"addressed":0}
            history.append(p)
            continue
        if f in RESET:
            finish(dev,"close" if f=="*607" else "reset",p)
            history.append(p)
            continue
        s=scopes.get(dev)
        if s is None:
            c=candidates.get(dev)
            if c:
                if idle_status(p) and len(c["idle_pairs"])<2:
                    c["idle_pairs"].append(p)
                else:
                    candidates.pop(dev,None)
        else:
            if not d:
                # A scope may contain adapter status, not another unknown
                # configuration command or an intermediate/invalid status.
                m=re.fullmatch(r"\*[01] ([0-9]{1,4})",reply)
                if cmd=="*203" and m and 1<=int(m[1])<=6000:
                    s["pairs"]+=1
                else:
                    finish(dev,"unclassified_command")
            elif (d[2],d[3])!=s["peer"]:
                finish(dev,"peer_changed")
            else:
                s["pairs"]+=1
                s["addressed"]+=1
                k=identity_kind(d,reply)
                if k:
                    s["identities"].append((p,*k))
                if s["first_list"] is None and d[4][0] in (0x18,0xa1):
                    s["first_list"]=list_pair(p,profiles,list_result(
                        d[0],d[1],d[4],decimal_reply(reply)))
        history.append(p)
    for dev in list(scopes):
        finish(dev,"end_of_capture")
    return observations_out


def capture(path, devices, profiles):
    if not 0<path.stat().st_size<=MAX_INPUT:
        raise ValueError("Capture size")
    rows=[]; stamps={}
    for row in frames(path,devices):
        if len(rows)>=100000:
            raise ValueError("Too many lines")
        dev,ep,frame,stamp,_=row
        if frame in stamps:
            raise ValueError("Ambiguous frame reference")
        rows.append(row); stamps[frame]=stamp
    result=audit(trace_pairs(rows),profiles,stamps)
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    return [{"capture":path.name,"capture_sha256":digest,**x} for x in result]


def summary(rows):
    exact=[r for r in rows if r["first_list_exact"]]
    linked=[r for r in exact if r["linked_precheck"]]
    return {"openings":len(rows),"opening_ack":sum(r["opening_ack"] for r in rows),
            "metadata_preamble":sum(r["exact_metadata_preamble"] for r in rows),
            "precheck_echo_and_close":sum(r["precheck_echo_and_close"] for r in rows),
            "rejected_identity_windows":sum(r["pure_rejected_identity_window"] for r in rows),
            "rejected_identity_windows_with_close":sum(r["pure_rejected_identity_window"] and r["close_confirmed"] for r in rows),
            "exact_first_lists":len(exact),"linked_prechecks":len(linked),
            "linked_same_exact_opening":sum(r["linked_precheck"]["same_exact_opening"] for r in linked),
            "linked_changed_opening":sum(not r["linked_precheck"]["same_exact_opening"] for r in linked),
            "linked_with_metadata_preamble":sum(r["linked_precheck"]["exact_metadata_preamble"] for r in linked),
            "unlinked_first_list_profiles":dict(Counter(r["first_list_profile"] for r in exact if not r["linked_precheck"])),
            "observations":rows,"ignition_verified":False,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture-a",type=Path,required=True)
    parser.add_argument("--capture-b",type=Path,required=True)
    parser.add_argument("--profile-source",type=Path,required=True)
    a=parser.parse_args()
    profiles=read_profiles(a.profile_source)
    rows=capture(a.capture_a,{9,14},profiles)+capture(a.capture_b,{5},profiles)
    print(json.dumps(summary(rows),indent=2))


if __name__=="__main__":
    main()
