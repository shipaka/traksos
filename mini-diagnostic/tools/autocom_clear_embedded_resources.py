#!/usr/bin/env python3
"""Read CLR manifest resources and standard ZIP/GZIP containers offline.

Only public PE/CLR metadata and directly readable standard containers; no
native execution/disassembly, proprietary decoding, credentials, or live TX.
A profile-name/marker hit is a lead, not a decoded E/R row.
"""
import argparse
from collections import Counter
import gzip
import hashlib
import io
import json
from pathlib import Path
import zipfile
import zlib

from autocom_clear_name_links import Metadata, bounded_names, catalog
from autocom_managed_symbol_audit import integer, span, MAX_IMAGE
from autocom_clear_source_inventory import MARKERS
from autocom_clear_provider_contract import audit as provider_audit

LIMIT=64*1024*1024
TOTAL_LIMIT=256*1024*1024
MAX_MEMBERS=10000


def manifest_table(image):
    t=image.heaps["#~"]
    s=image.heaps["#Strings"]
    flags=integer(t,6,1)
    if flags&~7:raise ValueError("Unsupported heap flags")
    valid=integer(t,8,8)
    counts={}
    pos=24
    for i in range(64):
        if valid&(1<<i):
            counts[i]=integer(t,pos,4)
            pos+=4
    def ix(i):return 4 if counts.get(i,0)>=65536 else 2
    def cw(bits,*ids):return 4 if max(counts.get(i,0) for i in ids)>=1<<(16-bits) else 2
    st=4 if flags&1 else 2
    guid=4 if flags&2 else 2
    blob=4 if flags&4 else 2
    tdor=cw(2,2,1,27)
    mr=cw(1,6,10)
    impl=cw(2,38,35,39)
    sizes={
        0:2+st+3*guid,1:cw(2,0,26,35,1)+2*st,
        2:4+2*st+tdor+ix(4)+ix(6),3:ix(4),4:2+st+blob,5:ix(6),
        6:8+st+blob+ix(8),7:ix(8),8:4+st,9:ix(2)+tdor,
        10:cw(3,2,1,26,6,27)+st+blob,
        11:2+cw(2,4,8,23)+blob,
        12:cw(5,6,4,1,2,8,9,10,0,14,23,20,17,26,27,32,35,38,39,40,42,44,43)+cw(3,6,10)+blob,
        13:cw(1,4,8)+blob,14:2+cw(2,2,6,32)+blob,
        15:6+ix(2),16:4+ix(4),17:blob,18:ix(2)+ix(20),
        19:ix(20),20:2+st+tdor,21:ix(2)+ix(23),22:ix(23),
        23:2+st+blob,24:2+ix(6)+cw(1,20,23),
        25:ix(2)+2*mr,26:st,27:blob,28:2+cw(1,4,6)+st+ix(26),
        29:4+ix(4),30:8,31:4,32:16+blob+2*st,33:4,34:12,
        35:12+2*blob+2*st,36:4+ix(35),37:12+ix(35),
        38:4+st+blob,39:8+2*st+impl,40:8+st+impl,
    }
    for i in range(40):
        pos+=counts.get(i,0)*sizes[i]
    n=counts.get(40,0)
    if n>MAX_MEMBERS or pos+n*sizes[40]>len(t):raise ValueError("Manifest resource table geometry")
    rows=[]
    for i in range(n):
        off=pos+i*sizes[40]
        offset=integer(t,off,4)
        name_idx=integer(t,off+8,st)
        end=s.find(b"\0",name_idx,min(len(s),name_idx+4096))
        if end<0:raise ValueError("Invalid resource name")
        name=s[name_idx:end].decode("utf-8")
        implementation=integer(t,off+8+st,impl)
        if implementation:
            tag,rid=implementation&3,implementation>>2
            table={0:38,1:35,2:39}.get(tag)
            if table is None or not 1<=rid<=counts.get(table,0):
                raise ValueError("Invalid resource implementation")
        rows.append((name,offset,implementation))
    return rows


def directory(image):
    d=image.data
    pe=integer(d,0x3c,4)
    opt=pe+24
    h=96 if integer(d,opt,2)==0x10b else 112
    cli_size=integer(d,opt+h+14*8+4,4)
    if cli_size<32:raise ValueError("Short CLI header")
    cli=image.offset(integer(d,opt+h+14*8,4),32)
    rva,size=integer(d,cli+24,4),integer(d,cli+28,4)
    if not size:
        return b""
    if not rva or size>LIMIT:
        raise ValueError("Resource directory limit")
    return span(d,image.offset(rva,size),size)


def embedded_rows(rows,data):
    ranges=[]
    out=[]
    names=set()
    for name,offset,implementation in rows:
        if not name or name in names:raise ValueError("Duplicate/empty resource name")
        names.add(name)
        if implementation:
            out.append((name,None))
            continue
        size=integer(data,offset,4)
        body=span(data,offset+4,size)
        end=offset+4+size
        ranges.append((offset,end))
        out.append((name,body))
    ranges.sort()
    if any(b[0]<a[1] for a,b in zip(ranges,ranges[1:])):
        raise ValueError("Overlapping resource bodies")
    return out


def kind(data):
    if data.startswith(b"\x1f\x8b"):return "GZIP"
    if data.startswith((b"PK\x03\x04",b"PK\x05\x06")):return "ZIP"
    if data.startswith(b"MZ"):return "PE"
    if len(data)>=6 and integer(data,0,4)==len(data)-4 and data[4:6]==b"MZ":return "LENGTH_PREFIXED_PE"
    if data.startswith(b"\xce\xca\xef\xbe"):return "DOTNET_RESOURCES"
    return "OTHER"


def pe_summary(data):
    pe=integer(data,0x3c,4)
    if span(data,pe,4)!=b"PE\0\0":raise ValueError("Invalid PE signature")
    n=integer(data,pe+6,2)
    if not 1<=n<=96:raise ValueError("Section count")
    opt=pe+24
    opt_size=integer(data,pe+20,2)
    magic=integer(data,opt,2)
    h=96 if magic==0x10b else 112 if magic==0x20b else -1
    if h<0 or h+15*8>opt_size:raise ValueError("Unsupported PE optional header")
    start=opt+opt_size
    sections=[]
    for i in range(n):
        p=start+i*40
        name=span(data,p,8).split(b"\0",1)[0].decode("ascii",errors="replace")
        rawsize=integer(data,p+16,4)
        ptr=integer(data,p+20,4)
        span(data,ptr,rawsize)
        sections.append(name)
    return {"machine":hex(integer(data,pe+4,2)),"sections":sections,
            "clr_directory_present":bool(integer(data,opt+h+14*8,4) and integer(data,opt+h+14*8+4,4))}


def marker_hits(data):
    return [s for s in MARKERS if s.encode("ascii") in data or s.encode("utf-16le") in data]


class Probe:
    def __init__(self,names):
        self.names=names
        self.seen={}
        self.total=0
        self.hits=set()
    def probe(self,body,depth=0):
        if len(body)>LIMIT:raise ValueError("Container body limit")
        sha=hashlib.sha256(body).hexdigest()
        if sha in self.seen:return {"sha256":sha,"duplicate":True}
        self.total+=len(body)
        if self.total>TOTAL_LIMIT:raise ValueError("Total inspected bytes limit")
        a,u=bounded_names(body,self.names)
        hits=a|u
        self.hits.update(hits)
        k=kind(body)
        result={"sha256":sha,"bytes":len(body),"kind":k,"exact_profile_names":len(hits),
                "literal_markers":marker_hits(body)}
        self.seen[sha]=result
        if depth>=3:
            result["depth_stop"]=True
            return result
        try:
            if k=="GZIP":
                with gzip.GzipFile(fileobj=io.BytesIO(body)) as f:raw=f.read(LIMIT+1)
                if len(raw)>LIMIT:raise ValueError("GZIP expansion limit")
                result["decoded"]=self.probe(raw,depth+1)
            elif k=="ZIP":
                with zipfile.ZipFile(io.BytesIO(body)) as z:
                    rows=z.infolist()
                    if len(rows)>MAX_MEMBERS:raise ValueError("ZIP member limit")
                    names=set()
                    suffixes=Counter()
                    members=[]
                    skipped=Counter()
                    for i in rows:
                        if i.is_dir():continue
                        if i.filename in names:raise ValueError("Duplicate ZIP member")
                        names.add(i.filename)
                        suffixes[Path(i.filename).suffix.lower()]+=1
                        if i.flag_bits&1:
                            skipped["encrypted"]+=1;continue
                        if i.file_size>LIMIT or self.total+i.file_size>TOTAL_LIMIT:
                            skipped["size_limit"]+=1;continue
                        with z.open(i) as member:
                            raw=member.read(LIMIT+1)
                        if len(raw)!=i.file_size or len(raw)>LIMIT:
                            skipped["size_mismatch"]+=1;continue
                        name_matches,_=bounded_names(i.filename.encode("utf-8"),self.names)
                        self.hits.update(name_matches)
                        m=self.probe(raw,depth+1)
                        # Report exact member names and metadata only, never raw contents.
                        members.append({"name":i.filename,"name_matches":len(name_matches),**m})
                    result.update(member_count=len(names),suffixes=dict(suffixes),skipped=dict(skipped),members=members)
            elif k=="LENGTH_PREFIXED_PE":
                result["decoded"]=self.probe(body[4:],depth+1)
            elif k=="PE":
                result["pe"]=pe_summary(body)
                if result["pe"]["clr_directory_present"] and len(body)<=MAX_IMAGE:
                    r=provider_audit(Metadata(body))
                    result["managed_provider_summary"]={key:r[key] for key in
                        ("contract_definitions","contract_type_refs","declared_implementers","named_methods","contract_calls")}
        except (ValueError,UnicodeError,OSError,EOFError,zipfile.BadZipFile,RuntimeError,zlib.error) as e:
            result["unparsed"]=type(e).__name__+": "+str(e)
        return result


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog",type=Path,required=True)
    parser.add_argument("--dll",type=Path,nargs="+",required=True)
    parser.add_argument("--other",type=Path,nargs="*",default=[])
    a=parser.parse_args()
    if len(a.dll)>40 or len(a.other)>20:raise ValueError("Input count")
    rows=catalog(a.catalog)
    active=[r for r in rows if r["catalog_state"]=="ANCHOR_WINDOW"]
    p=Probe({r["protocol"] for r in active})
    out=[]
    for path in a.dll:
        if not 0<path.stat().st_size<=MAX_IMAGE:raise ValueError("Image size limit")
        data=path.read_bytes()
        base={"file":path.name,"sha256":hashlib.sha256(data).hexdigest()}
        try:
            image=Metadata(data)
            body=directory(image)
            records=embedded_rows(manifest_table(image),body)
            out.append({**base,"status":"PARSED","resource_directory_bytes":len(body),
                        "resource_directory_sha256":hashlib.sha256(body).hexdigest(),
                        "resources":[{"name":name,**p.probe(b)} if b is not None else
                                     {"name":name,"external":True} for name,b in records]})
        except (ValueError,UnicodeError) as e:
            out.append({**base,"status":"UNPARSED","reason":str(e)})
    other=[]
    for path in a.other:
        if not 0<path.stat().st_size<=LIMIT:raise ValueError("Other file size limit")
        other.append({"file":path.name,**p.probe(path.read_bytes())})
    print(json.dumps({"profiles":len(active),"names":len(p.names),"sources":out,"other":other,
                      "unique_payloads":len(p.seen),"unique_payload_bytes":p.total,
                      "exact_profile_names_found":len(p.hits),
                      "profiles_with_name_lead":sum(r["protocol"] in p.hits for r in active),
                      "clear_rows_extracted":0,"live_authorization":False},indent=2))


if __name__=="__main__":
    main()
