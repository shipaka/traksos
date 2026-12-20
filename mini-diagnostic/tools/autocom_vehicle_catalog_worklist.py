#!/usr/bin/env python3
"""Read the supplied open Jet vehicle/part catalog and validate the all-profile worklist.

Only active ordinary table records; no protected data access, inferred profile
binding, transmitted commands, or claims of erase support. The default report
is aggregate; an optional exact local part lookup returns source candidates.
"""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass
import hashlib
import json
import math
from pathlib import Path
import re
import struct

from autocom_scan_active_map import active_table, inline_map, page, slots, SOURCE_FIELDS
from autocom_scan_mdb_inventory import MAX_DB, MAX_RECORDS, PAGE, number, digest, groups
from autocom_clear_profile_matrix import read_csv, text_file, source_pair
from autocom_can_address_audit import classify

VEHICLE_OWNER=18
COLUMNS=("ID","Märke","Modell","Motor","ArtNr","System","Effekt","Volym","ModellNr")
# Verified simple nine-column Jet definition in the supplied database.
NAMES_OFFSET=324
DESCRIPTOR_OFFSET=99
DESCRIPTOR_SIZE=25
COLUMN_TYPES=(4,10,10,10,10,10,10,7,10)


@dataclass(frozen=True)
class Vehicle:
    row:int
    make:str
    model:str
    engine:str
    part:str
    system:str
    power:str
    volume:float|None
    model_code:str


def text(raw):
    if len(raw)>512 or len(raw)%2 or raw.startswith(b"\xff\xfe"):
        raise ValueError("Unsupported vehicle text encoding")
    value=raw.decode("utf-16le")
    if value and not value.isprintable():
        raise ValueError("Invalid vehicle text")
    return value


def parse_vehicle(raw):
    # Nine field slices including ID and an 8-byte optional numeric volume.
    tail=24
    if len(raw)<tail+6 or number(raw,0)!=9 or number(raw,len(raw)-4)!=9:
        raise ValueError("Unexpected vehicle record layout")
    mask=number(raw,len(raw)-2)
    offsets=[number(raw,len(raw)-tail+2*i) for i in range(10)][::-1]
    if (mask>511 or offsets[0]!=2 or offsets[-1]!=len(raw)-tail or offsets!=sorted(offsets)):
        raise ValueError("Invalid vehicle offsets")
    fields=[raw[a:b] for a,b in zip(offsets,offsets[1:])]
    if any(bool(mask&(1<<i))!=bool(f) for i,f in enumerate(fields)):
        raise ValueError("Vehicle null mask contradicts field")
    if len(fields[0])!=4 or len(fields[7]) not in (0,8):
        raise ValueError("Unexpected numeric width")
    row=number(fields[0],0,4)
    make,model,engine,part,system,power,code=[text(fields[i]) for i in (1,2,3,4,5,6,8)]
    volume=struct.unpack("<d",fields[7])[0] if fields[7] else None
    if not row or not all((make.strip(),model.strip(),engine.strip())) or not re.fullmatch(r"[0-9]{5}",code):
        raise ValueError("Invalid vehicle identity")
    if volume is not None and (not math.isfinite(volume) or volume<=0):
        raise ValueError("Invalid engine volume")
    return Vehicle(row,make,model,engine,part,system,power,volume,code)


def check_definition(table):
    if table[0]!=2 or number(table,45)!=9:
        raise ValueError("Unexpected vehicle table definition")
    offset=NAMES_OFFSET
    names=[]
    for i,typ in enumerate(COLUMN_TYPES):
        start=DESCRIPTOR_OFFSET+i*DESCRIPTOR_SIZE
        if table[start]!=typ or number(table,start+5)!=i:
            raise ValueError("Unexpected vehicle column type/order")
        count=number(table,offset)
        offset+=2
        if not 0<count<=64 or offset+count>len(table):
            raise ValueError("Unexpected vehicle column name")
        names.append(text(table[offset:offset+count]))
        offset+=count
    if tuple(names)!=COLUMNS:
        raise ValueError("Unexpected vehicle column names")


def vehicle_table(data):
    if (not PAGE<=len(data)<=MAX_DB or len(data)%PAGE or
        data[:20]!=b"\x00\x01\x00\x00Standard Jet DB\x00" or number(data,20,4)!=1):
        raise ValueError("Unexpected Jet header")
    table=page(data,VEHICLE_OWNER)
    check_definition(table)
    declared=number(table,16,4)
    if not 1<=declared<=MAX_RECORDS:
        raise ValueError("Invalid vehicle table row count")
    _,_,indices=inline_map(data,table[55:59])
    found={}
    for i in indices:
        p=page(data,i)
        if number(p,4,4)!=VEHICLE_OWNER:
            raise ValueError("Vehicle map points to another table")
        for raw in slots(p):
            v=parse_vehicle(raw)
            if v.row in found or len(found)>=MAX_RECORDS:
                raise ValueError("Duplicate vehicle record ID")
            found[v.row]=v
    if len(found)!=declared:
        raise ValueError("Vehicle active map contradicts declared row count")
    return found,{"table_page":VEHICLE_OWNER,"mapped_pages":len(indices),"declared_rows":declared}


def strict_queue(active,queue):
    """No prefix/label/digest-only fallback; exact full key and all source refs."""
    expected={digest(k):(k,{(r.section,str(r.row)) for r in v}) for k,v in groups(active.values()).items()}
    hd={digest(k):v[0].hd for k,v in groups(active.values()).items()}
    seen=set()
    for q in queue:
        key=q["profile_key"]
        if key in seen or key not in expected:
            raise ValueError("Duplicate or unknown catalog profile")
        k,refs=expected[key]
        raw_refs=q["source_rows"].split("|")
        actual={source_pair(x) for x in raw_refs}
        if len(actual)!=len(raw_refs) or actual!=refs:
            raise ValueError("Queue reference mismatch")
        if (q["protocol"],q["sim"],q["catalog_system_id"],q["init_sha256"],q["init_family"])!=(
                *k[:3],hashlib.sha256(k[3].encode()).hexdigest(),k[3].split("_",1)[0]):
            raise ValueError("Queue full key mismatch")
        if q["catalog_scope"]!=("HD_PREFIX" if hd[key] else "OTHER_CATALOG"):
            raise ValueError("Queue catalog scope mismatch")
        if q["sections"]!=" | ".join(sorted({x[0] for x in refs})):
            raise ValueError("Queue section mismatch")
        if (q["source_membership"],q["clear_rows_state"],q["live_profile_verified"])!=("ACTIVE_TABLE_MAP","NO_EXPORT","False"):
            raise ValueError("Unexpected queue evidence; no silent downgrade")
        seen.add(key)
    if seen!=set(expected):
        raise ValueError("Incomplete active queue")
    return expected


def worklist(vehicles,active,queue,include_profile_keys=False):
    verified=strict_queue(active,queue)
    rows=list(vehicles.values())
    parts={v.part for v in rows if v.part}
    model_codes={v.model_code for v in rows}
    by_make=defaultdict(list)
    by_prefix=defaultdict(set)
    by_part=defaultdict(list)
    for v in rows:
        by_make[v.make.strip()].append(v)
        by_prefix[v.model_code[:3]].add(v.make.strip())
        if v.part:
            by_part[v.part].append(v)
    hd_keys={digest(r.key) for r in active.values() if r.hd}
    section_keys=defaultdict(set)
    init_groups=defaultdict(set)
    for key,(k,refs) in verified.items():
        for sec,_ in refs:
            section_keys[sec].add(key)
        if k[3]!="*":
            init_groups[k[3]].add(key)
    by_section=[]
    for sec,keys in sorted(section_keys.items()):
        selected=[verified[key][0] for key in keys]
        by_section.append({
            "section":sec,"profiles":len(keys),"hd_prefix_profiles":len(keys&hd_keys),
            "candidate_make_from_model_code_prefix":sorted(by_prefix.get(sec,())),
            "init_families":dict(sorted(Counter(k[3].split("_",1)[0] for k in selected).items())),
            "system_id_shapes":dict(sorted(Counter(classify(k[2]) for k in selected).items())),
            "literal_placeholder":sum(k[3]=="*" for k in selected),
            "shared_exact_nonplaceholder_init":sum(k[3]!="*" and len(init_groups[k[3]])>1 for k in selected),
            "verified_full_clear_rows":0,
        })
    candidate_sections={sec for sec in section_keys if sec in by_prefix}
    candidate_keys=set().union(*(section_keys[s] for s in candidate_sections))
    # Literal comparisons only. No relation inferred between model code/part and protocol identity.
    systems={k[2] for k,_ in verified.values()}
    names={k[0] for k,_ in verified.values()}
    result={
        "vehicle_rows":len(rows),"literal_make_values":len({v.make for v in rows}),
        "trimmed_make_counts":{make:len(rs) for make,rs in sorted(by_make.items())},
        "distinct_literal_make_model_pairs":len({(v.make,v.model) for v in rows}),
        "distinct_trimmed_make_model_pairs":len({(v.make.strip(),v.model) for v in rows}),
        "distinct_nonempty_part_numbers":len(parts),"missing_part_rows":sum(not r.part for r in rows),
        "part_numbers_multiple_rows":sum(len(rs)>1 for rs in by_part.values()),
        "part_numbers_multiple_vehicle_contexts":sum(len({(v.make.strip(),v.model,v.engine,v.model_code) for v in rs})>1 for rs in by_part.values()),
        "distinct_model_codes":len(model_codes),"active_profile_count":len(verified),
        "active_source_rows":len(active),"catalog_sections":len(section_keys),
        "hd_prefix_profiles":len(hd_keys),"other_catalog_profiles":len(verified)-len(hd_keys),
        "multi_section_profiles":sum(len({s for s,_ in refs})>1 for _,refs in verified.values()),
        "section_prefix_candidates":len(candidate_sections),
        "profiles_in_candidate_sections":len(candidate_keys),
        "profiles_outside_candidate_sections":len(verified)-len(candidate_keys),
        "profiles_in_both_candidate_and_other_sections":sum(any(s not in candidate_sections for s,_ in verified[key][1]) for key in candidate_keys),
        "literal_join_counts":{"part_to_system_id":len(parts&systems),
                               "part_to_protocol_name":len(parts&names),
                               "model_code_to_system_id":len(model_codes&systems)},
        "literal_placeholder_profiles":sum(k[3]=="*" for k,_ in verified.values()),
        "distinct_nonplaceholder_inits":len(init_groups),
        "profiles_in_shared_nonplaceholder_inits":sum(len(s) for s in init_groups.values() if len(s)>1),
        "sections":by_section,
        "prefix_is_candidate_not_join":True,"profile_binding_verified":False,
        "clear_rows_extracted":0,"live_authorization":False,
    }
    if include_profile_keys:
        # Private acquisition worklist in HD-first order, all full keys exactly
        # once. Matching init fingerprints never merge procedure identities.
        result["profile_worklist"]=[{
            "profile_key":key,"scope":"HD_PREFIX" if key in hd_keys else "OTHER_CATALOG",
            "source_refs":[{"section":s,"row":int(r)} for s,r in sorted(refs,key=lambda x:(x[0],int(x[1])))],
            "system_id_shape":classify(k[2]),"init_family":k[3].split("_",1)[0],
            "nonplaceholder_init_group_size":len(init_groups[k[3]]) if k[3]!="*" else None,
            "state":"NO_EXPORT","live_authorization":False,
        } for key,(k,refs) in sorted(verified.items(),key=lambda x:(x[0] not in hd_keys,x[0]))]
    return result


def lookup_part(vehicles,part):
    if not isinstance(part,str) or not part or len(part)>256 or not part.isprintable():
        raise ValueError("Invalid exact part search")
    return [{"source_row":v.row,"make":v.make,"model":v.model,"engine":v.engine,
             "model_code":v.model_code,"system_label":v.system,
             "profile_binding_verified":False} for v in sorted(vehicles.values(),key=lambda x:x.row)
            if v.part==part]


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mdb",type=Path,required=True)
    parser.add_argument("--queue",type=Path,required=True)
    parser.add_argument("--include-profile-keys",action="store_true",help="Include private all-profile worklist, HD first")
    parser.add_argument("--part",help="Optional exact case-sensitive local part search; no fuzzy binding")
    a=parser.parse_args()
    if not 0<a.mdb.stat().st_size<=MAX_DB:
        raise ValueError("File size limit")
    data=a.mdb.read_bytes()
    vehicles,meta=vehicle_table(data)
    active,_=active_table(data)
    queue=read_csv(text_file(a.queue),SOURCE_FIELDS)
    result={**meta,**worklist(vehicles,active,queue,a.include_profile_keys),
            "source_sha256":hashlib.sha256(data).hexdigest(),
            "queue_sha256":hashlib.sha256(a.queue.read_bytes()).hexdigest()}
    if a.part is not None:
        result["part_candidates"]=lookup_part(vehicles,a.part)
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
