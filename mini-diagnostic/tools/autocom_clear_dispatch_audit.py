#!/usr/bin/env python3
"""Read static E/R dispatch evidence and classify authorized plaintext rows.

Row roles are structural, not a decoded procedure, not validation of ECU or
context, and not a command generator. Never emits supplied row text.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path

from autocom_clear_name_links import Metadata, us_value
from autocom_clear_provider_contract import Links
from autocom_managed_symbol_audit import MAX_IMAGE
from autocom_profile_origin_audit import operands

SELECTED={
    "OBD1ProtocolContainer2":{"getEraseFaultCodeCmds","getReadFaultCodeCmd","canEraseFaultCodes",
                              "getEGroupPreCmds","getEGroupPostCmds","getRGroupPreCmds","getRGroupPostCmds",
                              "manipulate_E_and_R_Cmds","manipulateEraseAndReadFaultCodesCmds"},
    "CarInterface":{"eraseFaultCodes","eraseBlinkFaultCodes"},
    "ScanService":{"eraseDTCFromEcu","readOrEraseDTCBasedOnScanType"},
    "ScanISS":{"eraseDtcCodes"},
    "CommandSender":{"sendPrePost","sendPreCmds","sendPostCmds"},
    "OBDFaultcode":{"eraseFaultCodes","sendAndRetry"},
    "BlinkProtocolContainer2":{".ctor","getEraseFaultCodeCmd","canEraseFaultCodes"},
    "AdpTools":{"splitString"},
}
MARKERS={" ","E","R","S","s","e","p73","A","U","#","\n","OK","COMERR","ERROR","BUSY"}


def static_evidence(image):
    links=Links(image)
    results=[]
    for rid,(typ,name,rva) in image.methods.items():
        if not rva or name not in SELECTED.get(typ.rsplit(".",1)[-1],set()):
            continue
        code=image.code(rva)
        calls=[]
        fields=[]
        markers=[]
        for op,token in operands(code):
            tag,v=token>>24,token&0xffffff
            if op in (0x28,0x6f,0x73):
                if tag==6:
                    owner,method,_=image.methods[v]
                elif tag==10:
                    owner,method=links.member_refs[v]
                else:continue
                if owner is not None:calls.append(f"{owner}.{method}")
            if op in range(0x7b,0x81) and tag==4:
                owner,field=image.fields[v];fields.append(f"{owner}.{field}")
            if op==0x72 and tag==0x70:
                value=us_value(image.heaps["#US"],v)
                if value in MARKERS:markers.append(value)
        results.append({"method":f"{typ}.{name}","method_rid":rid,
                        "body_bytes":len(code),"source_body_sha256":hashlib.sha256(code).hexdigest(),
                        "whitelisted_markers":markers,"fields":fields,"calls":calls})
    return results


def row_role(row):
    """Match the observed E/R first token and second-token prefix checks.

    Does not interpret remaining fields or convert rows to wire messages.
    Strictly excludes malformed and other types instead of guessing.
    """
    if not isinstance(row,str) or not 1<=len(row)<=65536 or any(ord(c)<32 or ord(c)>126 for c in row):
        return "MALFORMED",None
    tokens=[t for t in row.split(" ") if t]
    if len(tokens)<2:
        return "MALFORMED",None
    group=tokens[0].upper()
    if group not in ("E","R"):
        return "OTHER",None
    second=tokens[1].lower()
    if second.startswith("s"):return group+"_PRE",None
    if second.startswith("e"):return group+"_POST",None
    return group+"_BODY",("P73" if second=="p73" else "OTHER_SELECTOR") if group=="E" else None


def classify(rows):
    if not isinstance(rows,list) or len(rows)>20000:
        raise ValueError("Invalid row list")
    counts=Counter()
    selectors=[]
    for row in rows:
        role,selector=row_role(row)
        counts[role]+=1
        if selector is not None:selectors.append(selector)
    return {"row_count":len(rows),"roles":dict(counts),
            "first_selected_erase_selector":selectors[0] if selectors else None,
            "mixed_erase_selectors":len(set(selectors))>1,
            "structural_erase_body_present":bool(selectors),
            "clear_rows_authorized":False,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--dll",type=Path,required=True)
    parser.add_argument("--rows-json",type=Path)
    a=parser.parse_args()
    if not 0<a.dll.stat().st_size<=MAX_IMAGE:raise ValueError("Image size limit")
    data=a.dll.read_bytes()
    out={"source_sha256":hashlib.sha256(data).hexdigest(),
         "methods":static_evidence(Metadata(data)),
         "clear_rows_extracted":0,"live_authorization":False}
    if a.rows_json:
        if not 0<a.rows_json.stat().st_size<=16*1024*1024:raise ValueError("Row input size")
        out["classified_rows"]=classify(json.loads(a.rows_json.read_text(encoding="utf-8-sig")))
    print(json.dumps(out,indent=2))


if __name__=="__main__":
    main()
