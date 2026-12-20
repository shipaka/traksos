#!/usr/bin/env python3
"""Read only CLR metadata and selected local MethodDef call references.

Independent interoperability audit. Does not load assemblies, invoke methods,
decode private catalog payloads, resolve protected material, output IL or
manufacture a diagnostic command. A static edge does not establish a branch
condition or a command safe for any connected vehicle.
"""
import argparse
import json
from pathlib import Path
import struct

MAX_IMAGE = 32 * 1024 * 1024
MAX_METHODS = 100000

NAMES = {
    "eraseDTCFromEcu", "readOrEraseDTCBasedOnScanType", "readOrEraseDTCFromEcu",
    "readOrEraseDtc", "eraseAndReadDtcs", "eraseFaultCodes", "eraseFaultCodesISS",
    "eraseDtcCodes", "getEraseFaultCodeCmd", "getEraseFaultCodeCmds", "EraseFaultCodes",
    "getP73GlobalEraseProtocolRows", "setP73GlobalEraseProtocolRows",
    "addP73GlobalEraseProtocolRows", "isGlobalEraseSupported", "isGlobalEraseExecuted",
    "setGlobalEraseHasBeenExecuted", "scanAddGlobalEraseP73ProtocolRow",
    "p73QuickScanSystemReadOrErase", "getScanType", "getReadDtcRows",
    "compareInitCmds", "compareReadDtcCmds", "groupInitCmdsBySize", "compareProtocolRow",
    "get_QuickScanSystemId", "scanSystem_new",
    "getE_cmds", "getR_cmds", "canEraseFaultCodes", "manipulateEraseAndReadFaultCodesCmds",
    "getReadFaultCodeCmd", "getReadFaultCodeCmdAll", "getStartCmds", "getExitCmds",
    "getInitCommandsBySimNbr", "setInitCommandsBySimNbr", "sortInitCommandsBySimNumber",
    "sendInitCommand", "sendJ1939InitCommand",
}

# ECMA-335 instruction operand widths. Skip operands before interpreting the
# next opcode, so e.g. a call-looking byte inside a string token is not an edge.
ONE = set(range(0x0e,0x14)) | {0x1f,0xde,0xfe12,0xfe19} | set(range(0x2b,0x38))
TWO = set(range(0xfe09,0xfe0f))
FOUR = ({0x20,0x22,0x27,0x28,0x29,0x6f,0x79,0x8c,0x8d,0x8f,0xa3,0xa4,0xa5,
         0xc2,0xc6,0xd0,0xdd,0xfe06,0xfe07,0xfe15,0xfe16,0xfe1c}
        | set(range(0x38,0x45)) | set(range(0x70,0x76)) | set(range(0x7b,0x82)))
EIGHT = {0x21,0x23}
ZERO = (set(range(0x00,0x0e)) | set(range(0x14,0x1f)) | {0x25,0x26,0x2a,0x76,0x7a,0x8e,
        0xc3,0xdf,0xe0,0xfe0f,0xfe11,0xfe13,0xfe14,0xfe17,0xfe18,0xfe1a,0xfe1d,0xfe1e}
        | set(range(0x46,0x6f)) | set(range(0x82,0x8c)) | set(range(0x90,0xa3))
        | set(range(0xb3,0xbb)) | set(range(0xd1,0xdd)) | set(range(0xfe00,0xfe06)))


def integer(data, offset, width):
    if offset < 0 or offset + width > len(data):
        raise ValueError("Integer outside input")
    return int.from_bytes(data[offset:offset+width],"little")


def span(data, offset, size):
    if offset < 0 or size < 0 or offset+size > len(data):
        raise ValueError("Span outside input")
    return data[offset:offset+size]


def il_local_references(code):
    calls, fields, i = set(), set(), 0
    while i < len(code):
        op = code[i]
        i += 1
        if op == 0xfe:
            op = 0xfe00 | integer(code,i,1)
            i += 1
        if op == 0x45:
            count = integer(code,i,4)
            i += 4
            if count > (len(code)-i)//4:
                raise ValueError("Invalid switch")
            i += count*4
            continue
        if op in ONE: width = 1
        elif op in TWO: width = 2
        elif op in FOUR: width = 4
        elif op in EIGHT: width = 8
        elif op in ZERO: width = 0
        else: raise ValueError("Unrecognized IL opcode")
        if i+width > len(code):
            raise ValueError("Truncated IL operand")
        if op in (0x28,0x6f):
            token = integer(code,i,4)
            if token >> 24 == 6 and token & 0xffffff:
                calls.add(token & 0xffffff)
        if op in range(0x7b,0x81):
            token=integer(code,i,4)
            if token>>24==4 and token&0xffffff:
                fields.add(token&0xffffff)
        i += width
    return calls,fields


def il_local_calls(code):
    return il_local_references(code)[0]


class ManagedImage:
    def __init__(self,data):
        if len(data)>MAX_IMAGE or data[:2]!=b"MZ":
            raise ValueError("Expected bounded PE image")
        self.data=data
        pe=integer(data,0x3c,4)
        if span(data,pe,4)!=b"PE\0\0":
            raise ValueError("Invalid PE signature")
        opt=pe+24
        opt_size=integer(data,pe+20,2)
        magic=integer(data,opt,2)
        directory=96 if magic==0x10b else 112 if magic==0x20b else -1
        if directory<0 or directory+15*8>opt_size:
            raise ValueError("No CLR directory")
        sections=integer(data,pe+6,2)
        if not 1<=sections<=96:
            raise ValueError("Section count")
        self.sections=[]
        for i in range(sections):
            s=opt+opt_size+40*i
            va=integer(data,s+12,4)
            raw_size=integer(data,s+16,4)
            raw=integer(data,s+20,4)
            span(data,raw,raw_size)
            self.sections.append((va,raw_size,raw))
        cli=self.offset(integer(data,opt+directory+14*8,4),16)
        metadata_size=integer(data,cli+12,4)
        root=span(data,self.offset(integer(data,cli+8,4),metadata_size),metadata_size)
        self.methods,self.fields,self.types=self.parse_metadata(root)

    def offset(self,rva,size):
        hits=[raw+rva-va for va,n,raw in self.sections if va<=rva and rva+size<=va+n]
        if len(hits)!=1:
            raise ValueError("Unmapped or ambiguous RVA")
        return hits[0]

    @staticmethod
    def parse_metadata(root):
        if root[:4]!=b"BSJB":
            raise ValueError("Invalid CLR metadata")
        pos=16+integer(root,12,4)
        count=integer(root,pos+2,2)
        pos+=4
        if not 1<=count<=32:
            raise ValueError("Stream count")
        streams={}
        for _ in range(count):
            start=pos+8
            stop=root.find(b"\0",start,min(start+32,len(root)))
            if stop<0:
                raise ValueError("Stream name")
            name=root[start:stop].decode("ascii")
            if name in streams:
                raise ValueError("Duplicate stream")
            streams[name]=span(root,integer(root,pos,4),integer(root,pos+4,4))
            pos=(stop+4)&~3
        table=streams.get("#~")
        strings=streams.get("#Strings")
        if table is None or strings is None:
            raise ValueError("Optimized CLR tables required")
        heap=integer(table,6,1)
        if heap&~7:
            raise ValueError("Unsupported heap flags")
        valid=integer(table,8,8)
        pos=24
        rows={}
        for i in range(64):
            if valid&(1<<i):
                rows[i]=integer(table,pos,4);pos+=4
        if rows.get(3,0) or rows.get(5,0) or not 1<=rows.get(6,0)<=MAX_METHODS or not 1<=rows.get(2,0)<=MAX_METHODS:
            raise ValueError("Unsupported metadata table size or method pointer table")
        def index(i):return 4 if rows.get(i,0)>=65536 else 2
        def coded(bits,*ids):return 4 if max(rows.get(i,0) for i in ids)>=1<<(16-bits) else 2
        st=4 if heap&1 else 2
        guid=4 if heap&2 else 2
        blob=4 if heap&4 else 2
        sizes={0:2+st+3*guid,1:coded(2,0,26,35,1)+2*st,
               2:4+2*st+coded(2,2,1,27)+index(4)+index(6),
               3:index(4),4:2+st+blob,5:index(6),6:8+st+blob+index(8)}
        offsets={}
        for i in range(7):
            offsets[i]=pos
            pos+=rows.get(i,0)*sizes[i]
        if pos>len(table):
            raise ValueError("Truncated metadata tables")
        def name(i):
            end=strings.find(b"\0",i,min(i+4096,len(strings)))
            if end<0:
                raise ValueError("String outside heap")
            return strings[i:end].decode("utf8")
        types=[]
        for i in range(rows[2]):
            o=offsets[2]+sizes[2]*i
            nm=name(integer(table,o+4,st))
            ns=name(integer(table,o+4+st,st))
            first=integer(table,o+sizes[2]-index(6),index(6))
            field_first=integer(table,o+sizes[2]-index(6)-index(4),index(4))
            types.append(((ns+"." if ns else "")+nm,first,field_first))
        types.append(("",rows[6]+1,rows.get(4,0)+1))
        starts=[x[1] for x in types]
        field_starts=[x[2] for x in types]
        if starts[0]!=1 or starts!=sorted(starts) or starts[-1]!=rows[6]+1:
            raise ValueError("Invalid MethodList")
        if field_starts[0]!=1 or field_starts!=sorted(field_starts):
            raise ValueError("Invalid FieldList")
        methods={}
        fields={}
        for (typ,start,field_start),(_,end,field_end) in zip(types,types[1:]):
            for rid in range(start,end):
                o=offsets[6]+sizes[6]*(rid-1)
                methods[rid]=(typ,name(integer(table,o+8,st)),integer(table,o,4))
            for rid in range(field_start,field_end):
                o=offsets[4]+sizes[4]*(rid-1)
                fields[rid]=(typ,name(integer(table,o+2,st)))
        return methods,fields,types[:-1]

    def code(self,rva):
        start=self.offset(rva,1)
        header=integer(self.data,start,1)
        if header&3==2:
            size=header>>2
            return span(self.data,self.offset(rva+1,size),size)
        if header&3==3:
            h=(integer(self.data,start,2)>>12)*4
            self.offset(rva,max(h,12))
            if h<12:
                raise ValueError("Invalid fat header")
            size=integer(self.data,start+4,4)
            return span(self.data,self.offset(rva+h,size),size)
        raise ValueError("Unknown method body format")

    def report(self):
        names={rid:f"{typ}.{name}" for rid,(typ,name,_) in self.methods.items()
               if name in NAMES or typ.endswith(".EraseDtcLine")}
        definitions=sorted(set(names.values()))
        edges=set()
        field_edges=set()
        skipped=[]
        for rid,full in names.items():
            rva=self.methods[rid][2]
            if not rva:continue
            try:
                calls,fields=il_local_references(self.code(rva))
                if any(c not in self.methods for c in calls) or any(f not in self.fields for f in fields):
                    raise ValueError("Invalid local reference token")
                edges.update((full,names[c]) for c in calls if c in names)
                field_edges.update((full,f"{self.fields[f][0]}.{self.fields[f][1]}")
                                   for f in fields if any(k in self.fields[f][1].lower()
                                   for k in ("erase","e_cmd","r_cmd","globalerase","initcmd","protocolrow")))
            except ValueError:
                skipped.append(full)
        return {"type_count":len(self.types),"method_count":len(self.methods),
                "selected_definitions":definitions,
                "selected_local_call_edges":sorted(edges),
                "selected_local_field_edges":sorted(field_edges),
                "bodies_unresolved":sorted(set(skipped)),
                "command_bytes_exported":False,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dll",nargs="+",type=Path)
    args=parser.parse_args()
    if len(args.dll)>12:
        raise ValueError("Too many libraries")
    results=[]
    for f in args.dll:
        if f.stat().st_size>MAX_IMAGE:
            raise ValueError("Image size limit")
        results.append({"name":f.name,**ManagedImage(f.read_bytes()).report()})
    print(json.dumps(results,indent=2,ensure_ascii=False))


if __name__=="__main__":
    main()
