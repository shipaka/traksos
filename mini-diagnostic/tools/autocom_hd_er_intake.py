#!/usr/bin/env python3
"""Independent offline R/E acquisition ledger, trucks and trailers only.

Input procedures must already be readable, owner-authorized and selected for
the declared exact source key or separately identified trailer variant. This
normalization does not recover protected data or generate a wire send plan.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_dispatch_audit import row_role
from autocom_clear_export_compare import (
    DIGEST, STATUS, CONTEXT, digest, text_list, nonempty_text, load, catalog_index,
)
from autocom_clear_profile_matrix import read_csv, scan_text, text_file, source_pair
from autocom_scan_mdb_inventory import digest as profile_digest

OPERATIONS=("read","erase")
PREFIX={"read":"R","erase":"E"}
MAX_RECORDS=20000
MAX_EXPORTS=20
MATRIX_COLUMNS=("id","maker","module","linked_display_editions","live_autocom")
TRAILER_IDENTITY=("part_number","hardware_revision","software_revision","protocol_variant")


def hd_index(anchor,queue):
    """Validate every HD source row, without importing other catalog rows."""
    source={}
    by_key=defaultdict(set)
    keys={}
    for r in anchor:
        if r["group"]!="HD" or not re.fullmatch(r"[89]hd[A-Za-z0-9_-]+",r["prot"]):
            raise ValueError("Non-HD anchor")
        ref=source_pair(r["section"]+"/"+r["row"])
        k=(r["prot"],r["sim"],r["systemId"],r["init"])
        if ref in source or any(not v for v in k[:3]):
            raise ValueError("Invalid/duplicate HD source")
        key=profile_digest(k)
        if key in keys and keys[key]!=k:
            raise ValueError("Profile digest collision")
        keys[key]=k
        source[ref]=key
        by_key[key].add(ref)
    index=catalog_index(queue)
    if index!=dict(by_key):
        raise ValueError("HD queue differs from exact source identity/refs")
    for q in queue:
        key=q["profile_key"]
        if (q["protocol"],q["sim"],q["catalog_system_id"])!=keys[key][:3]:
            raise ValueError("HD metadata fields disagree")
        sections={x[0] for x in index[key]}
        if q["sections"]!=" | ".join(sorted(sections)):
            raise ValueError("HD section mismatch")
        if q["live_profile_verified"]!="False":
            raise ValueError("Unexpected live authorization in source queue")
        if q["clear_rows_state"] not in ("PROFILE_ROW_SOURCE_UNRESOLVED","NO_EXPORT"):
            raise ValueError("Unexpected existing command evidence; no silent downgrade")
    return index


def trailer_index(path):
    if not 0<path.stat().st_size<=256*1024:
        raise ValueError("Trailer matrix size")
    with path.open(encoding="utf-8-sig",newline="") as src:
        r=csv.DictReader(src,delimiter="\t",strict=True)
        if tuple(r.fieldnames or ())!=MATRIX_COLUMNS:
            raise ValueError("Trailer matrix schema")
        out={}
        for item in r:
            key=item["id"]
            if (None in item or any(not v for v in item.values()) or len(out)>=1000 or
                not re.fullmatch(r"[a-z0-9-]{1,80}",key) or key in out or
                item["live_autocom"]!="not_verified"):
                raise ValueError("Invalid/duplicate/changed trailer matrix entry")
            out[key]={"maker":item["maker"],"module":item["module"]}
    if not out:
        raise ValueError("Empty trailer matrix")
    return out


def operation(value,kind):
    """Classify actual exported rows, never turn their tokens into packets."""
    if not isinstance(value,dict) or not isinstance(value.get("status"),str) or value["status"] not in STATUS:
        raise ValueError("Invalid operation state")
    status=value["status"]
    if status!="present":
        if set(value)!={"status"}:
            raise ValueError("Non-present operation cannot carry rows")
        return (status,None,None,None,None)
    if set(value)!={"status","context","rows"}:
        raise ValueError("Missing or unexpected operation fields")
    c=value["context"]
    if (not isinstance(c,dict) or set(c)!=set(CONTEXT) or
        not all(nonempty_text(c[x]) for x in CONTEXT[:3]) or
        not text_list(c["conditions"]) or not text_list(c["response_rules"],True)):
        raise ValueError("Exact exported context/response rules required")
    rows=value["rows"]
    if not text_list(rows,True):
        raise ValueError("Selected readable rows required")
    body=[]
    selectors=[]
    p=PREFIX[kind]
    counts=Counter()
    for row in rows:
        role,selector=row_role(row)
        if role not in (p+"_PRE",p+"_BODY",p+"_POST"):
            raise ValueError("Unexpected/malformed/mixed operation row")
        counts[role]+=1
        if role==p+"_BODY":
            body.append(row)
            if selector is not None:
                selectors.append(selector)
    if not body:
        raise ValueError("No body row; boundaries alone not procedure")
    # Keep the actual input row order in the full fingerprint; the role
    # classifier does not prove which runtime/group-specific rows get sent.
    return ("present",digest(body),digest({"context":c,"rows":rows}),
            tuple(sorted(counts.items())),
            (selectors[0],len(set(selectors))>1) if selectors else None)


def variant_key(value):
    if (not isinstance(value,dict) or set(value)!=set(TRAILER_IDENTITY) or
        not all(isinstance(v,str) and 0<len(v)<=256 and v==v.strip() and v.isprintable()
            and v.casefold() not in ("unknown","n/a","*","-","неизвестно") for v in value.values())):
        raise ValueError("Exact trailer part/revisions/protocol required")
    return digest(value)


def summarize(evidence):
    substantive={e for e in evidence if e[0]!="unknown"}
    if len(substantive)>1:
        return {"state":"CONFLICT"}
    if substantive:
        status,body,full,counts,selector=next(iter(substantive))
        if status=="present":
            result={"state":"EXPORTED_ROWS_ONLY","body_sha256":body,
                    "full_context_sha256":full,"role_counts":dict(counts)}
            if selector is not None:
                result["first_erase_selector"],result["mixed_erase_selectors"]=selector
            return result
        return {"state":"EXPLICIT_UNSUPPORTED_IN_EXPORT"}
    return {"state":"UNKNOWN_IN_EXPORT" if evidence else "NO_EXPORT"}


def intake(hd,trailers,exports):
    if len(exports)>MAX_EXPORTS:
        raise ValueError("Export count limit")
    obs=defaultdict(set)
    variants=defaultdict(set)
    refs=defaultdict(set)
    sources=set()
    entries=0
    for ex in exports:
        if (not isinstance(ex,dict) or set(ex)!={"schema","source_sha256","records"} or
            ex["schema"]!=2 or not isinstance(ex["source_sha256"],str) or
            not DIGEST.fullmatch(ex["source_sha256"]) or not isinstance(ex["records"],list)):
            raise ValueError("Unexpected normalized export")
        src=ex["source_sha256"]
        if src in sources:
            raise ValueError("Duplicate declared export source")
        sources.add(src)
        seen=set()
        for r in ex["records"]:
            entries+=1
            if entries>MAX_RECORDS or not isinstance(r,dict):
                raise ValueError("Export row limit/type")
            kind=r.get("scope")
            ops={op:r[op] for op in OPERATIONS if op in r}
            if not ops:
                raise ValueError("At least one explicit operation required")
            if kind=="HD":
                if set(r)!={"scope","profile_key","source_row",*ops}:
                    raise ValueError("HD evidence schema")
                key=r["profile_key"]
                if not isinstance(key,str) or key not in hd or not isinstance(r["source_row"],str):
                    raise ValueError("Unbound HD profile")
                ref=source_pair(r["source_row"])
                if ref not in hd[key]:
                    raise ValueError("Wrong HD source row")
                entity=("HD",key)
            elif kind=="TRAILER":
                if set(r)!={"scope","module_id","variant","source_ref",*ops}:
                    raise ValueError("Trailer evidence schema")
                module=r["module_id"]
                if not isinstance(module,str) or module not in trailers:
                    raise ValueError("Unbound trailer module")
                v=variant_key(r["variant"])
                entity=("TRAILER",module,v)
                ref=r["source_ref"]
                if not isinstance(ref,str) or ref!=ref.strip() or not re.fullmatch(r"[A-Za-z0-9_.:/ -]{1,256}",ref):
                    raise ValueError("Explicit trailer source reference required")
                variants[module].add(v)
            else:
                raise ValueError("Only HD/trailer scopes supported")
            for op,value in ops.items():
                marker=(*entity,ref,op)
                if marker in seen:
                    raise ValueError("Duplicate source reference/operation")
                seen.add(marker)
                obs[(*entity,op)].add(operation(value,op))
                refs[(*entity,op)].add((src,ref))
    def item(entity):
        result={}
        for op in OPERATIONS:
            address=(*entity,op)
            result[op]={**summarize(obs.get(address,set())),
                        "source_observations":len(refs.get(address,set())),
                        "live_authorization":False}
        return result
    hd_items=[{"profile_key":key,**item(("HD",key))} for key in sorted(hd)]
    trailer_items=[]
    for module in sorted(trailers):
        vi=[{"variant_key":v,**item(("TRAILER",module,v))} for v in sorted(variants[module])]
        trailer_items.append({"module_id":module,"observed_exact_variants":vi,
                              "family_complete":False,"live_authorization":False})
    tv=[v for m in trailer_items for v in m["observed_exact_variants"]]
    def counts(items):
        return {op:dict(sorted(Counter(i[op]["state"] for i in items).items())) for op in OPERATIONS}
    def equality(items):
        out={}
        for op in OPERATIONS:
            b=Counter(i[op]["body_sha256"] for i in items if i[op]["state"]=="EXPORTED_ROWS_ONLY")
            f=Counter(i[op]["full_context_sha256"] for i in items if i[op]["state"]=="EXPORTED_ROWS_ONLY")
            out[op]={"equal_body_group_sizes":sorted(n for n in b.values() if n>1),
                     "equal_complete_context_group_sizes":sorted(n for n in f.values() if n>1)}
        return out
    return {"hd_profiles":len(hd),"hd_source_rows":sum(map(len,hd.values())),
            "trailer_reference_modules":len(trailers),
            "trailer_modules_with_variant_evidence":sum(bool(m["observed_exact_variants"]) for m in trailer_items),
            "trailer_exact_variants":len(tv),"declared_export_sources":len(sources),
            "input_records":entries,"hd_states":counts(hd_items),"trailer_variant_states":counts(tv),
            "hd_procedure_equality":equality(hd_items),
            "trailer_variant_procedure_equality":equality(tv),
            "hd_details":hd_items,"trailer_details":trailer_items,
            "same_rows_are_not_interchangeability":True,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scan-zip",type=Path,required=True)
    parser.add_argument("--hd-queue",type=Path,required=True)
    parser.add_argument("--trailer-matrix",type=Path,required=True)
    parser.add_argument("--export",type=Path,nargs="*",default=[])
    a=parser.parse_args()
    if len(a.export)>MAX_EXPORTS:
        raise ValueError("Export count limit")
    anchor=read_csv(scan_text(a.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue=read_csv(text_file(a.hd_queue),("profile_key","protocol","sim","catalog_system_id",
                                             "sections","source_rows","clear_rows_state","live_profile_verified"))
    result=intake(hd_index(anchor,queue),trailer_index(a.trailer_matrix),[load(p) for p in a.export])
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
