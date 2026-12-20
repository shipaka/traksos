#!/usr/bin/env python3
"""Verify ordinary Jet table metadata in the supplied Scan.mdb.

No recovery of deleted data, interpretation of system object payloads,
access-control data, protected database decoding or diagnostic transmission.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re

from autocom_scan_mdb_inventory import PAGE, MAX_DB, MAX_RECORDS, number
from autocom_scan_active_map import inline_map, page, slots

OBJECTS_PAGE = 2
OBJECTS_COLUMNS = ("Connect", "Database", "DateCreate", "DateUpdate", "Flags",
                   "ForeignName", "Id", "Lv", "LvExtra", "LvModule", "LvProp",
                   "Name", "Owner", "ParentId", "RmtInfoLong", "RmtInfoShort", "Type")


def columns(table):
    """Bounded observed single-page Jet 4 column definitions; no heuristics."""
    if len(table)!=PAGE or table[0]!=2 or number(table,4,4)!=0:
        raise ValueError("Unsupported table definition")
    n=number(table,45)
    indexes=number(table,51,4)
    if not 1<=n<=64 or indexes>32:
        raise ValueError("Unsupported table field/index count")
    start=63+12*indexes
    pos=start+25*n
    result=[]
    ordinals=set()
    for i in range(n):
        typ=table[start+25*i]
        ordinal=number(table,start+25*i+5)
        if ordinal>=n or ordinal in ordinals or not 1<=typ<=17:
            raise ValueError("Invalid column type/ordinal")
        ordinals.add(ordinal)
        size=number(table,pos)
        pos+=2
        if not 2<=size<=128 or size%2 or pos+size>PAGE:
            raise ValueError("Invalid column name length")
        name=table[pos:pos+size].decode("utf-16le")
        if not name or not all(c.isalnum() or c in "_ -." for c in name):
            raise ValueError("Unexpected column name")
        result.append((name,typ,ordinal))
        pos+=size
    if len({x[0].casefold() for x in result})!=n:
        raise ValueError("Duplicate column name")
    return result


def table_object(raw):
    """Extract only page ID/type/name from observed MSysObjects table records."""
    if len(raw)<32 or number(raw,0)!=17:
        raise ValueError("Unsupported catalog record layout")
    if number(raw,10)!=1:
        return None  # non-table metadata intentionally not interpreted
    n=number(raw,len(raw)-5)
    if n!=11:
        raise ValueError("Unexpected MSysObjects variable count")
    footer=len(raw)-5-2*(n+1)
    if footer<32:
        raise ValueError("Truncated catalog offset table")
    offsets=[number(raw,footer+2*i) for i in range(n+1)][::-1]
    if offsets[0]!=32 or offsets[-1]!=footer or offsets!=sorted(offsets):
        raise ValueError("Invalid catalog name geometry")
    name_bytes=raw[offsets[0]:offsets[1]]
    if not 2<=len(name_bytes)<=128 or len(name_bytes)%2:
        raise ValueError("Unsupported catalog name encoding")
    name=name_bytes.decode("utf-16le")
    if not re.fullmatch(r"[A-Za-z][A-Za-z0-9_]{0,63}",name):
        raise ValueError("Unexpected table object name")
    rid=number(raw,2,4)
    if not rid:
        raise ValueError("Invalid object page ID")
    return rid,name


def mapped_pages(data,table):
    declared=number(table,16,4)
    if declared>MAX_RECORDS:
        raise ValueError("Declared table limit")
    ptr=table[55:59]
    if declared:
        return inline_map(data,ptr)[2]
    # The existing active map reader intentionally rejects empty maps. Verify
    # a real empty inline map instead of treating a map error as empty data.
    mp=int.from_bytes(ptr[1:],"little")
    p=page(data,mp)
    r=slots(p)
    if number(p,4,4)!=0 or ptr[0]>=len(r):
        raise ValueError("Invalid empty usage map")
    bitmap=r[ptr[0]]
    if len(bitmap)<6 or bitmap[0]!=0 or any(bitmap[5:]):
        raise ValueError("Declared empty table has unsupported/nonempty map")
    return []


def inventory(data):
    if (not PAGE<=len(data)<=MAX_DB or len(data)%PAGE or
        data[:20]!=b"\x00\x01\x00\x00Standard Jet DB\x00" or number(data,20,4)!=1):
        raise ValueError("Unexpected Jet file")
    definitions={i for i in range(1,len(data)//PAGE) if page(data,i)[0]==2}
    if not 1<=len(definitions)<=128 or OBJECTS_PAGE not in definitions:
        raise ValueError("Unexpected table definition count")
    catalog=page(data,OBJECTS_PAGE)
    if tuple(x[0] for x in columns(catalog))!=OBJECTS_COLUMNS:
        raise ValueError("MSysObjects schema mismatch")
    objects={}
    names=set()
    catalog_count=0
    for i in mapped_pages(data,catalog):
        p=page(data,i)
        if number(p,4,4)!=OBJECTS_PAGE:
            raise ValueError("Catalog usage owner mismatch")
        for raw in slots(p):
            catalog_count+=1
            r=table_object(raw)
            if r is None:
                continue
            rid,name=r
            if rid in objects or name.casefold() in names:
                raise ValueError("Duplicate table object")
            objects[rid]=name
            names.add(name.casefold())
    if catalog_count!=number(catalog,16,4) or set(objects)!=definitions:
        raise ValueError("Logical catalog and physical definition inventory disagree")
    tables=[]
    all_mapped=set()
    for i,name in sorted(objects.items()):
        table=page(data,i)
        fields=columns(table)
        inds=mapped_pages(data,table)
        if all_mapped.intersection(inds):
            raise ValueError("Conflicting table maps")
        all_mapped.update(inds)
        count=0
        for j in inds:
            p=page(data,j)
            if number(p,4,4)!=i:
                raise ValueError("Data page belongs to another table")
            count+=len(slots(p))  # validate slot geometry only, not row contents
            if count>MAX_RECORDS:
                raise ValueError("Active row limit")
        if count!=number(table,16,4):
            raise ValueError("Usage map and declared row count disagree")
        tables.append({"page":i,"name":name,"system_table":name.startswith("MSys"),
                       "columns":[x[0] for x in fields],"mapped_pages":len(inds),"active_slots":count})
    return {"source_sha256":hashlib.sha256(data).hexdigest(),
            "definition_pages":len(definitions),"table_objects":len(objects),
            "system_tables":sum(t["system_table"] for t in tables),
            "user_tables":sum(not t["system_table"] for t in tables),
            "tables":tables,"procedure_rows_verified":0,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--mdb",type=Path,required=True)
    a=parser.parse_args()
    if not 0<a.mdb.stat().st_size<=MAX_DB:
        raise ValueError("Input file size")
    print(json.dumps(inventory(a.mdb.read_bytes()),ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
