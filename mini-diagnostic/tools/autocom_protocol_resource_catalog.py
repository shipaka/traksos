#!/usr/bin/env python3
"""Catalog standard resource containers from a supplied Protocol.dll offline.

No proprietary payload decoding, assembly execution, license mechanisms or
diagnostic transmission. Container matches and textual markers are leads only.
"""
import argparse
from collections import Counter
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import re
import xml.etree.ElementTree as ET
import zipfile
import zlib

from autocom_clear_dispatch_audit import row_role
from autocom_clear_embedded_resources import directory, embedded_rows, kind, manifest_table, pe_summary
from autocom_clear_name_links import Metadata, bounded_names
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_clear_provider_contract import body_kind
from autocom_catalog_provider_bridge import inspect
from autocom_hd_er_intake import hd_index
from autocom_managed_symbol_audit import integer, span

MAX_MODULE = 96 * 1024 * 1024
MAX_MEMBER = 16 * 1024 * 1024
MAX_MEMBERS = 40000
MAX_TOTAL = 96 * 1024 * 1024
PROVIDER = "CommonSoftware.Common.Protocol.ProtocolProvider2"
METHODS = {"GetOBDProtocolData", "GetBlinkProtocolData", "GetProtocolDataFromZip",
           "GetAllFileNamesFromZip", "GetProtocolContainerInfoFromZipFile"}


class LargeMetadata(Metadata):
    """Same bounded CLR reader, allowing the actual 62 MiB resource module."""
    def __init__(self, data):
        if not 0 < len(data) <= MAX_MODULE or data[:2] != b"MZ":
            raise ValueError("Expected bounded PE image")
        self.data = data
        pe = integer(data, 0x3c, 4)
        if span(data, pe, 4) != b"PE\0\0":
            raise ValueError("Invalid PE signature")
        opt = pe + 24
        opt_size = integer(data, pe+20, 2)
        span(data, opt, opt_size)
        magic = integer(data, opt, 2)
        d = 96 if magic == 0x10b else 112 if magic == 0x20b else -1
        if d < 0 or d+15*8 > opt_size or integer(data,opt+d-4,4)<15:
            raise ValueError("No CLR directory")
        sections = integer(data, pe+6, 2)
        if not 1 <= sections <= 96:
            raise ValueError("Section count")
        self.sections = []
        for i in range(sections):
            s = opt+opt_size+40*i
            span(data,s,40)
            va, size, raw = (integer(data,s+p,4) for p in (12,16,20))
            span(data,raw,size)
            self.sections.append((va,size,raw))
        cli_size = integer(data,opt+d+14*8+4,4)
        if cli_size < 32:
            raise ValueError("Short CLI header")
        cli = self.offset(integer(data,opt+d+14*8,4),32)
        size = integer(data,cli+12,4)
        if not 0 < size <= MAX_MEMBER:
            raise ValueError("Metadata limit")
        root = span(data,self.offset(integer(data,cli+8,4),size),size)
        self.methods,self.fields,self.types = self.parse_metadata(root)


def u7(data, pos, end):
    result = 0
    for i in range(5):
        if pos >= end:
            raise ValueError("Truncated 7-bit integer")
        value = integer(data,pos,1)
        pos += 1
        if i == 4 and value > 7:
            raise ValueError("7-bit integer overflow")
        result |= (value & 127) << (7*i)
        if value < 128:
            if i and not value:
                raise ValueError("Overlong 7-bit integer")
            return result,pos
    raise ValueError("Invalid 7-bit integer")


def resource_bytes(data):
    """Only ResourceReader V2 built-in byte arrays; never deserialize objects."""
    if len(data)>MAX_MODULE or integer(data,0,4)!=0xbeefcace or integer(data,4,4)!=1:
        raise ValueError("Unsupported resource header")
    p = 12 + integer(data,8,4)
    if integer(data,p,4)!=2 or integer(data,p+8,4)!=0:
        raise ValueError("Only v2 with no custom types")
    n = integer(data,p+4,4)
    if not 1<=n<=1000:
        raise ValueError("Resource count limit")
    p = (p+12+7)&~7
    span(data,p,n*8+4)
    names_start = p+n*8+4
    data_start = integer(data,p+n*8,4)
    if not names_start<=data_start<=len(data):
        raise ValueError("Resource data section")
    items, names, name_ranges, offsets = [], set(), [], set()
    for i in range(n):
        pos = names_start+integer(data,p+n*4+i*4,4)
        if not names_start<=pos<data_start:
            raise ValueError("Resource name position")
        size,q = u7(data,pos,data_start)
        if not 0<size<=2048 or size%2 or q+size+4>data_start:
            raise ValueError("Resource name size")
        name = span(data,q,size).decode("utf-16le")
        off = data_start+integer(data,q+size,4)
        if name in names or off in offsets or not data_start<=off<len(data):
            raise ValueError("Duplicate or invalid resource entry")
        items.append((off,name)); names.add(name); offsets.add(off)
        name_ranges.append((pos,q+size+4))
    name_ranges.sort()
    if any(b[0]<a[1] for a,b in zip(name_ranges,name_ranges[1:])):
        raise ValueError("Overlapping resource names")
    items.sort()
    result = {}
    for i,(off,name) in enumerate(items):
        end = items[i+1][0] if i+1<len(items) else len(data)
        code,pos = u7(data,off,end)
        if code!=32 or pos+4>end:
            raise ValueError("Not a built-in byte array")
        size = integer(data,pos,4)
        if pos+4+size!=end:
            raise ValueError("Resource byte array length mismatch")
        result[name] = span(data,pos+4,size)
    return result


def text_roles(raw):
    """Strict plain UTF-8/UTF-16 text; E/R-looking rows are not verified procedures."""
    encodings=["utf-8-sig"]
    if len(raw)%2==0 and raw.startswith((b"\xff\xfe",b"\xfe\xff")):
        encodings.append("utf-16")
    elif len(raw)>=8 and len(raw)%2==0:
        # Without a BOM accept only strong ASCII-in-UTF16LE evidence.
        if raw[1::2].count(b"\0")*4>=len(raw[1::2])*3 and raw[::2].count(b"\0")==0:
            encodings.append("utf-16le")
    for enc in encodings:
        try:
            t=raw.decode(enc)
        except UnicodeError:
            continue
        if not t or any(not(c.isprintable() or c in "\r\n\t") for c in t):
            continue
        roles=Counter()
        for line in t.splitlines():
            if len(line.split()) >= 5:
                role,_=row_role(line)
                if role.startswith(("E_","R_")):
                    roles[role]+=1
        return True,roles
    return False,Counter()


def scan_zip(body,names):
    hits, name_hits, crc_hits = set(),set(),set()
    crc = {}
    for name in names:
        crc.setdefault(format(zlib.crc32(name.encode("ascii")),"X"),set()).add(name)
    counters, kinds, roles, methods = Counter(),Counter(),Counter(),Counter()
    with zipfile.ZipFile(io.BytesIO(body)) as z:
        items=z.infolist()
        if len(items)>MAX_MEMBERS or sum(i.file_size for i in items)>MAX_TOTAL:
            raise ValueError("ZIP expansion limit")
        seen=set()
        for i in items:
            s=i.filename
            p=PurePosixPath(s)
            if (not s or s in seen or p.is_absolute() or "\\" in s or ":" in s
                    or any(x in (".","..") for x in s.split("/") if x)
                    or any(ord(c)<32 for c in s)):
                raise ValueError("Unsafe/duplicate ZIP name")
            seen.add(s)
            if i.is_dir():
                counters["directories"]+=1
                continue
            counters["members"]+=1
            counters["declared_bytes"]+=i.file_size
            counters["hex_names"]+=bool(re.fullmatch(r"[0-9A-Fa-f]+",s))
            counters["multiple_of_16"]+=i.file_size%16==0
            name_hits.update({s}&names)
            crc_hits.update(crc.get(s.upper(),()))
            methods[str(i.compress_type)]+=1
            if i.flag_bits&1:
                counters["encrypted_zip_skipped"]+=1
                continue
            if i.file_size>MAX_MEMBER or i.compress_type not in (zipfile.ZIP_STORED,zipfile.ZIP_DEFLATED):
                raise ValueError("Unsupported ZIP member")
            with z.open(i) as f:
                raw=f.read(MAX_MEMBER+1)
            if len(raw)!=i.file_size:
                raise ValueError("ZIP member size mismatch")
            counters["inspected"]+=1
            a,u=bounded_names(raw,names)
            hits.update(a|u)
            signature=kind(raw)
            kinds[signature]+=1
            if signature=="GZIP":
                # A two-byte magic hit alone does not establish a container.
                try:
                    with gzip.GzipFile(fileobj=io.BytesIO(raw)) as nested:
                        expanded=nested.read(MAX_MEMBER+1)
                    if len(expanded)>MAX_MEMBER:
                        raise ValueError("Nested GZIP limit")
                except (OSError, EOFError, zlib.error):
                    counters["invalid_gzip_signature"]+=1
                else:
                    counters["valid_gzip_members"]+=1
                    counters["nested_gzip_expanded_bytes"]+=len(expanded)
                    if counters["nested_gzip_expanded_bytes"]+counters["declared_bytes"]>MAX_TOTAL:
                        raise ValueError("Nested GZIP aggregate limit")
                    # Keep nested bytes outside the first-level evidence claim.
            is_text,r=text_roles(raw)
            counters["plain_text"]+=is_text
            roles.update(r)
            counters["members_with_row_markers"]+=bool(r)
    return {"counts":dict(counters),"signatures":dict(kinds),"compression":dict(methods),
            "row_markers":dict(roles),"literal_name_leads":len(hits),
            "exact_member_name_leads":len(name_hits),"direct_crc32_name_leads":len(crc_hits),
            "profile_matches":hits|name_hits|crc_hits}


def file_data(path,max_size):
    if not 0<path.stat().st_size<=max_size:
        raise ValueError("File size limit")
    data=path.read_bytes()
    if not 0<len(data)<=max_size:
        raise ValueError("File size changed")
    return data


def config_metadata(data):
    if len(data)>256*1024 or b"\0" in data or re.search(rb"<!\s*(DOCTYPE|ENTITY)",data,re.I):
        raise ValueError("Unsupported config XML")
    root=ET.fromstring(data)
    if root.tag!="configuration":
        raise ValueError("Unexpected config root")
    refs={x.get("name","") for x in root.iter("{urn:schemas-microsoft-com:asm.v1}assemblyIdentity")}
    return {"sections":sorted({x.tag for x in root if re.fullmatch(r"[A-Za-z0-9._-]+",x.tag)}),
            "binding_assembly_names":sorted(x for x in refs if re.fullmatch(r"[A-Za-z0-9._-]+",x))}


def source(path,data):
    return {"file":path.name,"bytes":len(data),"sha256":hashlib.sha256(data).hexdigest()}


def audit(module, scan, queue, config, sqlce):
    anchors=read_csv(scan_text(scan),("group","section","row","prot","sim","systemId","init"))
    rows=read_csv(text_file(queue),("profile_key","protocol","sim","catalog_system_id","sections",
                                    "source_rows","clear_rows_state","live_profile_verified"))
    hd_index(anchors,rows)
    names={q["protocol"] for q in rows}
    data=file_data(module,MAX_MODULE)
    img=LargeMetadata(data)
    meta=inspect(img)
    resources=embedded_rows(manifest_table(img),directory(img))
    methods=[{"name":n,"rid":rid,"visible_body":body_kind(img.code(rva) if rva else None)}
             for rid,(owner,n,rva) in img.methods.items() if owner==PROVIDER and n in METHODS]
    results=[]
    all_hits=set()
    for name,b in resources:
        if b is None:
            results.append({"name":name,"external":True})
            continue
        k=kind(b)
        row={"name":name,"kind":k,"bytes":len(b)}
        if k=="DOTNET_RESOURCES":
            row["built_in_arrays"]=[]
            for key,raw in resource_bytes(b).items():
                item={"key":key,"bytes":len(raw),"kind":kind(raw)}
                if item["kind"]=="ZIP":
                    item.update(scan_zip(raw,names))
                    hit=item.pop("profile_matches")
                    all_hits.update(hit)
                    item["hd_profile_name_leads"]=sum(q["protocol"] in hit for q in rows)
                row["built_in_arrays"].append(item)
        elif k=="GZIP":
            with gzip.GzipFile(fileobj=io.BytesIO(b)) as f:
                raw=f.read(MAX_MEMBER+1)
            if len(raw)>MAX_MEMBER:
                raise ValueError("GZIP limit")
            row["standard_expanded_bytes"]=len(raw)
            row["standard_expanded_kind"]=kind(raw)
        results.append(row)
    conf=file_data(config,256*1024)
    native=file_data(sqlce,MAX_MEMBER)
    return {"module":{**source(module,data),"identity":meta["identity"],
                       "assembly_references":[{"name":r["name"],"version":r["version"]} for r in meta["references"]],
                       "types":len(img.types),"methods":len(img.methods),"fields":len(img.fields),
                       "direct_implementers":meta["direct_implementers"],"visible_provider_methods":methods},
            "hd_profiles":len(rows),"hd_names":len(names),"resource_name_leads":len(all_hits),
            "hd_profile_name_leads":sum(q["protocol"] in all_hits for q in rows),
            "resources":results,
            "config":{**source(config,conf),**config_metadata(conf)},
            "sqlce":{**source(sqlce,native),**pe_summary(native)},
            "verified_read_procedures_added":0,"verified_erase_procedures_added":0,
            "trailer_procedures_added":0,"live_tx":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    for arg in ("module","scan-zip","hd-queue","config","sqlce"):
        parser.add_argument("--"+arg,type=Path,required=True)
    a=parser.parse_args()
    print(json.dumps(audit(a.module,a.scan_zip,a.hd_queue,a.config,a.sqlce),ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
