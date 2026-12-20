#!/usr/bin/env python3
"""Verify the anchored clear-profile catalog against the supplied Jet usage map.

Bounded audit for the observed Scan.mdb table definition and inline bitmap.
Does not interpret arbitrary Jet versions/maps, recover deleted rows, decode
protected protocols or assign erase commands. Only active source refs migrate.
"""
import argparse
import csv
import hashlib
import json
from pathlib import Path

from autocom_scan_mdb_inventory import (
    PAGE, OWNER, MAX_DB, MAX_RECORDS, number, parse_record, parse_database,
    groups, digest, window, FIELDS,
)
from autocom_clear_profile_matrix import read_csv, scan_text, text_file, source_pair

MAP_POINTER_OFFSET=55  # row byte + 3 little-endian page bytes
DECLARED_COUNT_OFFSET=16
SOURCE_FIELDS=FIELDS+["source_membership"]


def page(data,n):
    if not 0<n<len(data)//PAGE:
        raise ValueError("Page outside file")
    return data[n*PAGE:(n+1)*PAGE]


def slots(p):
    if len(p)!=PAGE or p[0]!=1:
        raise ValueError("Expected data page")
    count=number(p,12)
    floor=14+2*count
    if not 1<=count<=2041 or floor>=PAGE:
        raise ValueError("Invalid slot count")
    rows=[]
    stop=PAGE
    for i in range(count):
        off=number(p,14+2*i)
        if off&0xf000 or not floor<=off<stop:
            raise ValueError("Flagged or invalid row")
        rows.append(p[off:stop])
        stop=off
    return rows


def inline_map(data,ptr):
    if len(ptr)!=4:
        raise ValueError("Invalid map pointer")
    slot=ptr[0]
    map_page=int.from_bytes(ptr[1:],"little")
    p=page(data,map_page)
    if number(p,4,4)!=0:
        raise ValueError("Unexpected map page owner")
    rows=slots(p)
    if slot>=len(rows):
        raise ValueError("Map slot outside page")
    bitmap=rows[slot]
    if len(bitmap)<6 or bitmap[0]!=0:
        raise ValueError("Only inline usage map supported")
    start=number(bitmap,1,4)
    indices=[start+(i-5)*8+bit for i in range(5,len(bitmap)) for bit in range(8)
             if bitmap[i]&(1<<bit)]
    if not indices or any(i<=0 or i>=len(data)//PAGE for i in indices) or map_page in indices:
        raise ValueError("Invalid mapped page set")
    return map_page,slot,indices


def active_table(data):
    if (not PAGE<=len(data)<=MAX_DB or len(data)%PAGE or
        data[:20]!=b"\x00\x01\x00\x00Standard Jet DB\x00" or number(data,20,4)!=1):
        raise ValueError("Unexpected Jet header")
    table=page(data,OWNER)
    if table[0]!=2 or number(table,45)!=6:
        raise ValueError("Unexpected table definition")
    declared=number(table,DECLARED_COUNT_OFFSET,4)
    if not 1<=declared<=MAX_RECORDS:
        raise ValueError("Invalid declared table count")
    mp,ms,indices=inline_map(data,table[MAP_POINTER_OFFSET:MAP_POINTER_OFFSET+4])
    records={}
    for i in indices:
        p=page(data,i)
        if number(p,4,4)!=OWNER:
            raise ValueError("Mapped page belongs to different table")
        for raw in slots(p):
            row=parse_record(raw)
            if row.row in records or len(records)>=MAX_RECORDS:
                raise ValueError("Duplicate active row")
            records[row.row]=row
    if len(records)!=declared:
        raise ValueError("Active map contradicts declared row count")
    return records,{"table_page":OWNER,"map_page":mp,"map_slot":ms,
                    "mapped_pages":len(indices),"declared_rows":declared}


def queue_refs(rows):
    out={}
    all_refs=set()
    for r in rows:
        k=r["profile_key"]
        refs=[source_pair(x) for x in r["source_rows"].split("|")]
        if not refs or k in out or len(set(refs))!=len(refs) or all_refs&set(refs):
            raise ValueError("Duplicate catalog identity/source row")
        out[k]=set(refs)
        all_refs.update(refs)
    return out


def refs_for(groups_by_key):
    return {digest(k):{(x.section,str(x.row)) for x in v} for k,v in groups_by_key.items()}


def migrate(data,anchor,previous_queue):
    active,map_info=active_table(data)
    physical,count=parse_database(data)
    previous,selected,bounds=window(physical,anchor)
    anchored=groups(selected)
    actual=groups(active.values())
    if set(anchored)!=set(actual):
        raise ValueError("Active keys differ from anchored catalog; manual review required")
    if any(active.get(r.row)!=r for r in selected):
        raise ValueError("Anchored record not present in active map")
    candidates=[q for q in previous_queue if q["catalog_state"]=="ANCHOR_WINDOW"]
    if len(candidates)+sum(q["catalog_state"]=="OLDER_ONLY_PHYSICAL_RECORD" for q in previous_queue)!=len(previous_queue):
        raise ValueError("Invalid prior catalog state")
    if queue_refs(candidates)!=refs_for(anchored):
        raise ValueError("Prior queue differs from anchored rows")
    prior={q["profile_key"]:q for q in candidates}
    out=[]
    corrected=0
    for k in sorted(actual):
        proto,sim,sid,init=k
        item=prior[digest(k)].copy()
        if (item["protocol"],item["sim"],item["catalog_system_id"],item["init_sha256"])!=(
                proto,sim,sid,hashlib.sha256(init.encode()).hexdigest()):
            raise ValueError("Catalog key fields disagree with record")
        if item["clear_rows_state"]!="NO_EXPORT" or item["live_profile_verified"]!="False":
            raise ValueError("Unexpected prior command evidence; no silent migration")
        source=" | ".join(f"{r.section} / {r.row}" for r in sorted(actual[k],key=lambda x:(x.section,x.row)))
        corrected+=source!=item["source_rows"]
        item["source_rows"]=source
        item["sections"]=" | ".join(sorted({r.section for r in actual[k]}))
        item["source_membership"]="ACTIVE_TABLE_MAP"
        out.append(item)
    return out,{**map_info,"physical_owner_pages":count,
                "physical_records":len(physical),"outside_map_records":len(set(physical)-set(active)),
                "active_profiles":len(actual),"active_protocol_names":len({k[0] for k in actual}),
                "kept_anchored_keys":len(anchored),"additional_active_row_ids":sorted(set(active)-{r.row for r in selected}),
                "updated_profile_source_refs":corrected,
                "excluded_older_only_profiles":len(groups(physical.values()))-len(actual),
                "clear_rows_extracted":0,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mdb",type=Path,required=True)
    parser.add_argument("--anchor-zip",type=Path,required=True)
    parser.add_argument("--prior-queue",type=Path,required=True)
    parser.add_argument("--output",type=Path,required=True)
    a=parser.parse_args()
    if not 0<a.mdb.stat().st_size<=MAX_DB:
        raise ValueError("File size limit")
    data=a.mdb.read_bytes()
    anchor=read_csv(scan_text(a.anchor_zip),("row","sim","init","systemId","prot","section","group"))
    prior=read_csv(text_file(a.prior_queue),FIELDS)
    rows,summary=migrate(data,anchor,prior)
    with a.output.open("x",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=SOURCE_FIELDS,delimiter=";")
        writer.writeheader();writer.writerows(rows)
    print(json.dumps({**summary,"source_sha256":hashlib.sha256(data).hexdigest()},indent=2))


if __name__=="__main__":
    main()
