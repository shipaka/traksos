#!/usr/bin/env python3
"""Read public CLR metadata for diagnostic procedure-provider contracts.

No assembly loading/invocation or protected payload decoding. A reference,
implementation declaration or nontrivial method body is not an E/R export.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from autocom_clear_name_links import Metadata
from autocom_managed_symbol_audit import integer, MAX_IMAGE
from autocom_profile_origin_audit import PROVIDER_TYPES, PROVIDER_METHODS, operands

CONTRACTS = {
    "CommonSoftware.Core.Contracts.IProtocolProvider",
    "Diagnostic.Protocols.Interfaces.IEncryptedProtocolProvider",
    "autocom.temp.externals.ProtocolSource",
    "autocom.domain.services.obd.scan.ScanInterfaceCallback",
}
TARGET_NAMES = {s.casefold() for s in PROVIDER_METHODS}
TARGET_NAMES.update({"getobdprotocoldata","getprotocoldatasource"})
CACHE_FIELDS={
    ("System","obdProtocolData"),
    ("autocom.domain.services.obd.scan.ScanISS","protData"),
}
CACHE_METHODS={
    ("System","getObdProtocolData"),("System","setObdProtocolData"),
    ("autocom.domain.services.obd.scan.ScanISS","compareProtocols"),
    ("autocom.domain.services.obd.scan.ScanISS","getProtocolData"),
}
CACHE_CALLEES={"getProtocolName","getScanInterfaceCallback","getProtocolData","getObdProtocolData",
               "setObdProtocolData","getData","refineProtocol","getObdProtocol","get","put"}


def is_named(name):
    return name.rsplit(".", 1)[-1].casefold() in TARGET_NAMES


def body_kind(code):
    if code is None:
        return "NO_BODY"
    if code == b"\x14\x2a":
        return "RETURNS_NULL"
    if code == b"\x14\x7a":
        return "THROWS_NULL"
    if code == b"\x2a":
        return "RETURN_ONLY"
    return "OTHER_BODY"


class Links:
    """Only metadata tables 0..10; never resolves a TypeSpec by guessing."""
    def __init__(self, image):
        table = image.heaps["#~"]
        strings = image.heaps["#Strings"]
        flags = integer(table,6,1)
        if flags & ~7:
            raise ValueError("Unsupported heap flags")
        valid=integer(table,8,8)
        pos=24
        counts={}
        for i in range(64):
            if valid & (1<<i):
                counts[i]=integer(table,pos,4)
                pos+=4
        def count(i):
            return counts.get(i,0)
        def ix(i):
            return 4 if count(i)>=65536 else 2
        def cw(bits,*ids):
            return 4 if max(count(i) for i in ids)>=1<<(16-bits) else 2
        st=4 if flags&1 else 2
        guid=4 if flags&2 else 2
        blob=4 if flags&4 else 2
        scope=cw(2,0,26,35,1)
        tdor=cw(2,2,1,27)
        mrp=cw(3,2,1,26,6,27)
        sizes={0:2+st+3*guid,1:scope+2*st,
               2:4+2*st+tdor+ix(4)+ix(6),
               3:ix(4),4:2+st+blob,5:ix(6),
               6:8+st+blob+ix(8),7:ix(8),8:4+st,
               9:ix(2)+tdor,10:mrp+st+blob}
        offsets={}
        for i in range(11):
            offsets[i]=pos
            pos+=count(i)*sizes[i]
        if pos>len(table) or count(2)!=len(image.types) or count(6)!=len(image.methods):
            raise ValueError("Metadata table geometry")
        def row(i,rid):
            if not 1<=rid<=count(i):
                raise ValueError("Metadata row out of range")
            return offsets[i]+(rid-1)*sizes[i]
        def txt(offset):
            n=integer(table,offset,st)
            end=strings.find(b"\0",n,min(len(strings),n+4096))
            if end<0:
                raise ValueError("Invalid metadata name")
            return strings[n:end].decode("utf-8")
        self.types={i+1:t[0] for i,t in enumerate(image.types)}
        self.type_refs={}
        for rid in range(1,count(1)+1):
            o=row(1,rid)+scope
            name,ns=txt(o),txt(o+st)
            self.type_refs[rid]=f"{ns}.{name}" if ns else name
        def named_type(tag,rid,tag_map):
            kind=tag_map.get(tag)
            if kind is None or rid==0 or rid>count(kind):
                raise ValueError("Invalid coded token")
            if kind==2:
                return self.types[rid]
            if kind==1:
                return self.type_refs[rid]
            if kind==6:
                return image.methods[rid][0]
            return None
        self.type_flags={self.types[rid]:integer(table,row(2,rid),4)
                         for rid in self.types}
        self.interfaces=[]
        for rid in range(1,count(9)+1):
            o=row(9,rid)
            owner=integer(table,o,ix(2))
            if owner not in self.types:
                raise ValueError("Invalid interface implementer")
            ref=integer(table,o+ix(2),tdor)
            target=named_type(ref&3,ref>>2,{0:2,1:1,2:27})
            self.interfaces.append((self.types[owner],target))
        self.member_refs={}
        for rid in range(1,count(10)+1):
            o=row(10,rid)
            ref=integer(table,o,mrp)
            target=named_type(ref&7,ref>>3,{0:2,1:1,2:26,3:6,4:27})
            self.member_refs[rid]=(target,txt(o+mrp))


def audit(image):
    links=Links(image)
    impl={owner for owner,target in links.interfaces if target in CONTRACTS}
    candidates=[]
    provider_calls=set()
    calls_from_candidates=set()
    cache_access=set()
    cache_references=set()
    counts=Counter()
    for rid,(typ,name,rva) in image.methods.items():
        candidate=is_named(name)
        if candidate:
            try: kind=body_kind(image.code(rva) if rva else None)
            except ValueError: kind="UNPARSED"
            candidates.append({"method":f"{typ}.{name}","rid":rid,"body":kind,
                               "declared_contract":typ in CONTRACTS,
                               "implements_contract":typ in impl})
        if not rva:
            continue
        counts["method_bodies"]+=1
        pending=set()
        cache_pending=set()
        try:
            for op,token in operands(image.code(rva)):
                if op in range(0x7b,0x81) and token>>24==4:
                    field=image.fields.get(token&0xffffff)
                    if field is None:raise ValueError("Invalid local field token")
                    if field in CACHE_FIELDS:
                        mode="write" if op in (0x7d,0x80) else "address" if op in (0x7c,0x7f) else "read"
                        cache_pending.add((f"{typ}.{name}",f"{field[0]}.{field[1]}",mode))
                if op not in (0x28,0x6f):
                    continue
                tag,ref=token>>24,token&0xffffff
                if tag==6:
                    if ref not in image.methods:raise ValueError("Invalid local method token")
                    owner,method,_=image.methods[ref]
                elif tag==10:
                    if ref not in links.member_refs:raise ValueError("Invalid MemberRef token")
                    owner,method=links.member_refs[ref]
                else:
                    continue # MethodSpec or unresolved token; not a direct link.
                if owner is None:
                    continue
                pending.add((owner,method,"MethodDef" if tag==6 else "MemberRef"))
            counts["parsed_bodies"]+=1
        except ValueError:
            counts["unparsed_bodies"]+=1
            continue
        cache_access.update(cache_pending)
        src=f"{typ}.{name}"
        for owner,method,kind in pending:
            if owner in CONTRACTS and is_named(method):
                provider_calls.add((src, f"{owner}.{method}", kind))
            if candidate:
                calls_from_candidates.add((src,f"{owner}.{method}",kind))
            if (owner,method) in CACHE_METHODS or ((typ,name) in CACHE_METHODS and method in CACHE_CALLEES):
                cache_references.add((src,f"{owner}.{method}",kind))
    return {"types":len(links.types),"type_refs":len(links.type_refs),
            "interface_rows":len(links.interfaces),"member_refs":len(links.member_refs),
            **counts,"contract_definitions":sorted(t for t in links.types.values() if t in CONTRACTS),
            "contract_type_refs":sorted(set(links.type_refs.values()) & CONTRACTS),
            "declared_implementers":sorted((a,b,
                "INTERFACE" if links.type_flags[a]&0x20 else "ABSTRACT_CLASS" if links.type_flags[a]&0x80 else "CLASS")
                for a,b in links.interfaces if b in CONTRACTS),
            "named_methods":candidates,"contract_calls":sorted(provider_calls),
            "calls_from_named_methods":sorted(calls_from_candidates),
            "cache_field_access":sorted(cache_access),"cache_method_references":sorted(cache_references),
            "unresolved_typespec_interfaces":sum(b is None for a,b in links.interfaces),
            "unresolved_memberref_owner":sum(a is None for a,b in links.member_refs.values()),
            "clear_rows_extracted":0,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dll",nargs="+",type=Path)
    args=parser.parse_args()
    if len(args.dll)>20:
        raise ValueError("Too many inputs")
    results=[]
    for p in args.dll:
        if not 0<p.stat().st_size<=MAX_IMAGE:raise ValueError("Image size limit")
        data=p.read_bytes()
        base={"file":p.name,"sha256":hashlib.sha256(data).hexdigest()}
        try:
            results.append({**base,"status":"PARSED",**audit(Metadata(data))})
        except (ValueError,UnicodeError) as e:
            results.append({**base,"status":"UNPARSED","reason":str(e)})
    print(json.dumps(results,indent=2))


if __name__=="__main__":
    main()
