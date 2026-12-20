#!/usr/bin/env python3
"""Lossless reference index of observed diagnostic read/erase pairs.

The two original USBPcap captures are processed offline. Local read-profile
labels are not OEM profile IDs. No replay, route generation, write authorization,
or protected procedure recovery. Raw observed pairs are optional private output.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path

from compare_cdp_sessions import frames
from autocom_clear_recorded_index import trace_pairs, read_profiles, index as clear_index
from autocom_addressed_read_sequence_audit import audit as first_audit
from autocom_clear_source_audit import MAX_INPUT, route_data, decimal_reply, list_result, clear_form
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, trailer_index

INDEX_COLUMNS=("Protocol","Sim","SystemId","Init","Разделы","Из 205","По имени",
               "Имя + Sim","Имя + ID","Имя + Sim + ID")
MAX_DECODED=100000


def catalog_crosscheck(anchors,queue,fresh):
    hd_index(anchors,queue)
    sections=defaultdict(set)
    for x in anchors:
        key=(x["prot"],x["sim"],x["systemId"],x["init"])
        sections[key].add(x["section"])
    by_name=Counter(k[0] for k in sections)
    by_ns=Counter(k[:2] for k in sections)
    by_ni=Counter((k[0],k[2]) for k in sections)
    by_nsi=Counter(k[:3] for k in sections)
    seen=set()
    marked=0
    for v in fresh:
        k=tuple(v[x] for x in INDEX_COLUMNS[:4])
        if k not in sections or k in seen:
            raise ValueError("Fresh index duplicate/unmatched full key")
        seen.add(k)
        if v["Разделы"]!=",".join(sorted(sections[k])) or v["Из 205"] not in ("0","1"):
            raise ValueError("Fresh index section/subset mismatch")
        expected=(by_name[k[0]],by_ns[k[:2]],by_ni[(k[0],k[2])],by_nsi[k[:3]])
        if tuple(v[x] for x in INDEX_COLUMNS[6:])!=tuple(map(str,expected)):
            raise ValueError("Fresh index candidate count mismatch")
        marked+=v["Из 205"]=="1"
    if seen!=set(sections):
        raise ValueError("Fresh index incomplete")
    return {"hd_full_keys":len(seen),"hd_source_rows":len(anchors),
            "fresh_index_matched_keys":len(seen),"fresh_index_marked_subset":marked,
            "unique_name":sum(by_name[k[0]]==1 for k in sections),
            "unique_name_sim":sum(by_ns[k[:2]]==1 for k in sections),
            "unique_name_system_id":sum(by_ni[(k[0],k[2])]==1 for k in sections),
            "unique_full_triple":sum(by_nsi[k[:3]]==1 for k in sections),
            "catalog_selection_is_ecu_identity":False}


def sha_text(s):
    return hashlib.sha256(s.encode("ascii")).hexdigest()


def pair_ref(device,p):
    return device,p["tx"],p["rx"]


def catalog_pairs(pairs,profiles):
    """Reuse the two independent context audits, then count ALL list pairs."""
    first=first_audit(iter(pairs),profiles)
    clears=clear_index(iter(pairs),profiles)
    first_refs={}
    post_refs={}
    clear_refs={}
    for e in first:
        if e["exact_read_profile"]:
            first_refs[pair_ref(e["device"],e["first_read"])]=e["profile"]
    for e in clears:
        key=pair_ref(e["device"],e["clear"])
        if key in clear_refs:
            raise ValueError("Duplicate erase observation")
        clear_refs[key]=e
        if e["recorded_read_profile"] and e["after"]:
            post_refs[pair_ref(e["device"],e["after"])]=e["recorded_read_profile"]
    result=[]
    seen=set()
    for dev,tx,rx,cmd,reply in pairs:
        if cmd is None:
            continue
        d=route_data(cmd)
        if not d:
            continue
        fam,fields,tar,test,body=d
        ref=(dev,tx,rx)
        if fam in ("*608","*609") and body[0] in (0x18,0xa1):
            layout=list_result(fam,fields,body,decimal_reply(reply))
            profile=profiles.get(cmd)
            width={"18":3,"A1-114":4,"A1-115":5}
            match=bool(layout and profile and width.get(layout[0])==profile["width"]
                       and layout[1] in profile["observed_counts"])
            context=[]
            if ref in first_refs:
                context.append("FIRST_LIST")
            if ref in post_refs:
                context.append("POST_ERASE_LIST")
            if context and (not match or any(x!=profile["profile"] for x in
                                     (first_refs.get(ref,profile["profile"]),post_refs.get(ref,profile["profile"])))):
                raise ValueError("Independent read audits disagree")
            result.append({"operation":"read","device":dev,"tx":tx,"rx":rx,
                           "recorded_profile":profile["profile"] if match else None,
                           "response_layout":layout[0] if layout else None,
                           "response_count":layout[1] if layout else None,
                           "response_valid":match,"observed_context":context,
                           "status":"RECORDED_CONTEXT" if match and context else "PAIR_ONLY",
                           "request":cmd,"reply":reply})
            seen.add(ref)
        elif clear_form(fam,fields,body):
            e=clear_refs.get(ref)
            if not e:
                raise ValueError("Erase census and independent audit disagree")
            result.append({"operation":"erase","device":dev,"tx":tx,"rx":rx,
                           "recorded_profile":e["recorded_read_profile"],"response_layout":e["form"],
                           "response_count":None,"response_valid":e["positive_reply"],
                           "observed_context":["OPENING_AND_POST_LIST"] if e["same_opening_context"] else [],
                           "close_confirmed":e["close_confirmed"],"comparable_before_after":e["comparable"],
                           "status":"RECORDED_CONTEXT" if e["positive_reply"] and e["recorded_read_profile"] else "PAIR_ONLY",
                           "request":cmd,"reply":reply})
            seen.add(ref)
    if not (set(first_refs)|set(post_refs)|set(clear_refs)) <= seen:
        raise ValueError("Independent audit reference missing")
    if len(seen)!=len(result):
        raise ValueError("Duplicate observed operation ref")
    return result


def capture(path,devices,profiles):
    if not 0<path.stat().st_size<=MAX_INPUT:
        raise ValueError("Capture size")
    rows=[]
    seen=set()
    for row in frames(path,devices):
        if len(rows)>=MAX_DECODED or row[2] in seen:
            raise ValueError("Oversized/ambiguous decoded capture")
        seen.add(row[2]);rows.append(row)
    paired=list(trace_pairs(rows))
    sha=hashlib.sha256(path.read_bytes()).hexdigest()
    return [{"capture":path.name,"capture_sha256":sha,**e,
             "oem_full_profile_key":None,"live_authorization":False}
            for e in catalog_pairs(paired,profiles)]


def summarize(events):
    if len({(e["capture_sha256"],e["device"],e["tx"],e["rx"]) for e in events})!=len(events):
        raise ValueError("Duplicate capture/operation")
    by_op={}
    by_block=defaultdict(Counter)
    refs=[]
    for op in ("read","erase"):
        group=[e for e in events if e["operation"]==op]
        by_op[op]={"observed_pairs":len(group),"valid_response":sum(e["response_valid"] for e in group),
                    "context_pairs":sum(e["status"]=="RECORDED_CONTEXT" for e in group),
                    "distinct_exact_requests":len({e["request"] for e in group}),
                    "recorded_profile_labels":len({e["recorded_profile"] for e in group if e["recorded_profile"]})}
    for e in events:
        if e["recorded_profile"]:
            by_block[e["recorded_profile"]][e["operation"]]+=1
        row={k:v for k,v in e.items() if k not in ("request","reply")}
        row.update(request_sha256=sha_text(e["request"]),reply_sha256=sha_text(e["reply"]))
        refs.append(row)
    return {"operations":by_op,"by_local_recorded_block":{k:dict(v) for k,v in sorted(by_block.items())},
            "observations":refs,"exact_oem_read_profiles_added":0,"exact_oem_erase_profiles_added":0,
            "trailer_variants_added":0,"live_authorization":False}


def private_csv(path,events):
    # Private recorded evidence, not a send script: no session setup, route
    # synthesis, adaptation or permission. Never overwrite another export.
    fields=("evidence_scope","capture","capture_sha256","device","tx","rx","operation","recorded_profile",
            "response_layout","response_count","response_valid","observed_context","status",
            "request","reply","oem_full_profile_key","live_authorization")
    with path.open("x",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=fields,delimiter=";")
        writer.writeheader()
        for e in events:
            row={k:e.get(k) for k in fields}
            row["evidence_scope"]="RECORDED_PAIR_ONLY_NOT_REPLAY"
            row["observed_context"]=" | ".join(e["observed_context"])
            writer.writerow(row)


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for n in ("scan-zip","hd-queue","fresh-index","trailer-matrix","capture-a","capture-b","profile-source"):
        parser.add_argument("--"+n,type=Path,required=True)
    parser.add_argument("--private-csv",type=Path)
    a=parser.parse_args()
    anchors=read_csv(scan_text(a.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue=read_csv(text_file(a.hd_queue),("profile_key","protocol","sim","catalog_system_id","sections",
                                       "source_rows","clear_rows_state","live_profile_verified"))
    fresh=read_csv(text_file(a.fresh_index),INDEX_COLUMNS)
    cat=catalog_crosscheck(anchors,queue,fresh)
    profiles=read_profiles(a.profile_source)
    events=capture(a.capture_a,{9,14},profiles)+capture(a.capture_b,{5},profiles)
    result={**cat,"trailer_reference_count":len(trailer_index(a.trailer_matrix)),
            "recorded_profile_source_sha256":hashlib.sha256(a.profile_source.read_bytes()).hexdigest(),
            "fresh_index_sha256":hashlib.sha256(a.fresh_index.read_bytes()).hexdigest(),
            **summarize(events)}
    if a.private_csv:
        private_csv(a.private_csv,events)
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
