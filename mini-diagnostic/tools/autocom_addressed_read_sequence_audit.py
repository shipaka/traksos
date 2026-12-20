#!/usr/bin/env python3
"""Offline first-list sequence audit for the two recorded Actros USBPcap files.

Independently count exact recorded read profiles, same-device opening/status/
first-list evidence and subsequent termination. No ignition inference, replay,
route generation, ECU authorization, or raw request/response export.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_recorded_index import (
    trace_pairs, read_profiles, make_pair, list_pair, close_pair,
)
from autocom_clear_source_audit import (
    MAX_INPUT, RESET, SETUP, route_data, decimal_reply, list_result, clear_form,
)
from compare_cdp_sessions import frames, payload


def adapter_status(cmd, reply):
    if cmd != "*203":
        return None
    m = re.fullmatch(r"\*([01]) ([0-9]{1,4})", reply)
    if not m or not 1 <= int(m[2]) <= 6000:
        return None
    return "busy" if m[1]=="1" else "idle"


def refs(pair):
    return {"tx":pair["tx"], "rx":pair["rx"]} if pair else None


def audit(observations, profiles, timestamps=None):
    """First known or unknown list per opening; never promote later reads."""
    states, last_status, order = {}, {}, {}
    events = []
    def gap(a,b):
        if timestamps is None:
            return None
        dt = timestamps[b]-timestamps[a]
        if dt < 0:
            raise ValueError("Invalid line completion times")
        return round(dt*1000,3)

    def finish(dev,reason,pair=None):
        s = states.pop(dev,None)
        if not s or not s["first"]:
            return
        first = s["first"]
        close_ok = False
        if reason == "close" and pair and close_pair(pair,s["target"],s["opening"]):
            _,_,body = payload(pair["cmd"].split("_")[1:])
            close_ok = all(n==255 for n in body[1:])
        strict = (first["profile_match"] and s["pre_addressed"]==0 and
                  s["pre_statuses"]==["busy"] and first["status_before"]=="busy")
        # A later acknowledged close is not the abbreviated read->close
        # transaction: preserve any intervening pairs and invalidations.
        events.append({
            "profile":first["profile"], "exact_read_profile":first["profile_match"],
            "target":f'{s["target"][0]:02X}', "device":dev,
            "opening":refs(s["opening"]), "opening_sha256":hashlib.sha256(
                s["opening"]["cmd"].encode("ascii")).hexdigest(),
            "opening_nonpadding_arguments":s["opening_extra"],
            "immediate_idle_before_open":s["idle_before_open"],
            "first_read":refs(first), "first_read_count":first["result"][1]
                if first["result"] else None,
            "status_before_first_read":first["status_before"],
            "status_before_first_read_frames":refs(first["status_pair"]),
            "pre_read_statuses":s["pre_statuses"],
            "pre_read_other_addressed_requests":s["pre_addressed"],
            "pre_read_has_clear":s["pre_clear"],
            "matches_open_busy_first_list_shape":strict,
            "open_ack_to_read_tx_ms":gap(s["opening"]["rx"],first["tx"]),
            "open_ack_to_status_tx_ms":gap(s["opening"]["rx"],first["status_pair"]["tx"])
                if first["status_pair"] else None,
            "status_ack_to_read_tx_ms":gap(first["status_pair"]["rx"],first["tx"])
                if first["status_pair"] else None,
            "read_tx_to_response_completion_ms":gap(first["tx"],first["rx"]),
            "after_read_intervening_pairs":s["after_pairs"],
            "after_read_other_addressed_requests":s["after_addressed"],
            "after_read_has_clear":s["after_clear"],
            "close_confirmed":close_ok, "close":refs(pair) if close_ok else None,
            "same_scope_immediate_close":bool(close_ok and s["after_pairs"]==0),
            "end_reason":reason,
            "ignition_verified":False, "live_authorization":False,
        })

    for dev,tx,rx,cmd,reply in observations:
        if rx<=order.get(dev,0) or (tx is not None and not order.get(dev,0)<tx<rx):
            raise ValueError("Nonmonotonic device frames")
        order[dev]=rx
        previous_status=last_status.pop(dev,None)
        if cmd is None:
            finish(dev,"unassociated_response")
            continue
        p=make_pair(tx,rx,cmd,reply)
        f=cmd.split("_")[0]
        if f in RESET:
            finish(dev,"close" if f=="*607" else "new_open" if f in SETUP else "reset",p)
        d=route_data(cmd)
        if f in SETUP:
            if d and reply=="*2" and d[4] and d[4][0]==0x3e:
                states[dev]={"target":(d[2],d[3]),"opening":p,
                    "opening_extra":sum(n!=255 for n in d[4][1:]),
                    "idle_before_open":bool(previous_status and previous_status[0]=="idle"),
                    "first":None,"pre_statuses":[],"pre_addressed":0,"pre_clear":False,
                    "after_pairs":0,"after_addressed":0,"after_clear":False}
            continue
        status=adapter_status(cmd,reply)
        if status:
            last_status[dev]=(status,p)
        s=states.get(dev)
        if not s:
            continue
        if status:
            if s["first"]:
                s["after_pairs"]+=1
            else:
                s["pre_statuses"].append(status)
            continue
        if not d:
            finish(dev,"invalid_status" if cmd=="*203" else "unclassified_command")
            continue
        if (d[2],d[3])!=s["target"]:
            finish(dev,"target_changed")
            continue
        if not s["first"] and d[4][0] in (0x18,0xa1):
            q=list_pair(p,profiles,list_result(d[0],d[1],d[4],decimal_reply(reply)))
            q["status_before"]=previous_status[0] if previous_status else None
            q["status_pair"]=previous_status[1] if previous_status else None
            s["first"]=q
            continue
        is_clear=bool(clear_form(d[0],d[1],d[4]))
        if s["first"]:
            s["after_pairs"]+=1
            s["after_addressed"]+=1
            s["after_clear"]|=is_clear
        else:
            s["pre_addressed"]+=1
            s["pre_clear"]|=is_clear
    for dev in list(states):
        finish(dev,"end_of_capture")
    return events


def capture(path, devices, profiles):
    if not 0<path.stat().st_size<=MAX_INPUT:
        raise ValueError("Capture size")
    rows=[]
    stamps={}
    for row in frames(path,devices):
        if len(rows)>=100000:
            raise ValueError("Too many decoded lines")
        rows.append(row)
        dev,ep,frame,stamp,_=row
        if frame in stamps:
            raise ValueError("Ambiguous frame reference")
        stamps[frame]=stamp
    result=audit(trace_pairs(rows),profiles,stamps)
    digest=hashlib.sha256(path.read_bytes()).hexdigest()
    return [{"capture":path.name,"capture_sha256":digest,**x} for x in result]


def summary(events, profiles):
    by_profile = {}
    for p in sorted({v["profile"] for v in profiles.values()}):
        group = [e for e in events if e["profile"]==p]
        by_profile[p]={"exact_first_reads":len(group),
            "open_busy_first_list_shape":sum(e["matches_open_busy_first_list_shape"] for e in group),
            "same_scope_close":sum(e["close_confirmed"] for e in group),
            "immediate_close":sum(e["same_scope_immediate_close"] for e in group),
            "pre_read_other_addressed_counts":sorted(set(e["pre_read_other_addressed_requests"] for e in group)),
            "end_reasons":dict(Counter(e["end_reason"] for e in group))}
    return {"by_profile":by_profile,"observations":events,
            "unknown_first_lists":sum(not e["exact_read_profile"] for e in events),
            "ignition_verified":False,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture-a",type=Path,required=True)
    parser.add_argument("--capture-b",type=Path,required=True)
    parser.add_argument("--profile-source",type=Path,required=True)
    a=parser.parse_args()
    profiles=read_profiles(a.profile_source)
    events=capture(a.capture_a,{9,14},profiles)+capture(a.capture_b,{5},profiles)
    print(json.dumps(summary(events,profiles),indent=2))


if __name__=="__main__":
    main()
