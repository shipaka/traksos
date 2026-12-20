#!/usr/bin/env python3
"""Static provenance of clear/read protocol groups; no assembly execution.

Outputs names and local metadata references, never protocol contents, method
bodies, credentials or decryption material. A static reference is not proof
that a particular runtime branch or vehicle profile was used.
"""
import argparse
import json
from pathlib import Path
from collections import Counter
from autocom_managed_symbol_audit import (
    ManagedImage, MAX_IMAGE, integer, ONE, TWO, FOUR, EIGHT, ZERO,
)

CONTAINER = "autocom.obd.OBD1ProtocolContainer2"
FIELD_NAMES = {"e_cmds","r_cmds","e_hash","r_hash"}
LOADER_NAMES = {
    "setOBDProtocol","getProtocolSource","getProtocolData","getObdProtocolData",
    "getIsiProtocolContainer","getObdProtocolContainer","setObdProtocolContainer",
    "getIDTProtocolRowsLinkedToTPMSProtocols","addProtocolToTables","addProtocolToHashTable",
    "manipulate_E_and_R_Cmds","manipulateEraseAndReadFaultCodesCmds",
    "getEraseFaultCodeCmds","getReadFaultCodeCmd","getReadFaultCodeCmdAll",
    "getEGroupPreCmds","getEGroupPostCmds","getRGroupPreCmds","getRGroupPostCmds",
    "getE_cmds","getR_cmds","setE_cmds","setR_cmds","clearECommands","clearRCommands",
    "canEraseFaultCodes","canReadFaultCodes","getStartCmds","getExitCmds",
    "getData","getName","sendPreCmds","sendPostCmds","eraseDTCFromEcu","eraseAndReadDtcs",
    "eraseDtcCodes","readDTCFromEcu","getInitCommandsBySimNbr","sortInitCommandsBySimNumber",
}
GENERIC_TYPES={"wow_group.eobd.BasicEOBDDevice","wow_group.eobd.EOBDSession",
               "autocom.eobd.EobdInterface"}
GENERIC_NAMES={"eraseFaultCodes","clearDiagnosticInformation","clearDiagnosticInformation_WWH",
               "clearDiagnosticInformation_J1939","processClearDiagnosticInformation",
               "processClearDiagnosticInformation_WWH","service4","service14","servicePGN"}
GENERIC_FIELDS={"__<>DM11","__<>DM3","__<>pgn"}
PROVIDER_TYPES = {
    "autocom.temp.externals.ProtocolSource",
    "autocom.domain.services.obd.scan.ScanInterfaceCallback",
    "CommonSoftware.Core.Contracts.IProtocolProvider",
    "Diagnostic.Protocols.Interfaces.IEncryptedProtocolProvider",
    "Diagnostic.Callbacks.DiagnosticProtocolSourceCallback",
    "Diagnostic.Callbacks.DiagnosticScanInterfaceCallback",
    "Diagnostic.AdpCallbacks",
}
PROVIDER_METHODS = {
    "getProtocolData","GetOBDProtocolData","GetProtocolDataFromZip",
    "GetEncryptedProtocol","ContainsOBDProtocol","GetAllFileNamesFromZip",
    "LoadACPZip","GetBlinkProtocolData",
}


def operands(code):
    """Yield only decoded 4-byte operands; skip entire switch/other operands."""
    i=0
    while i<len(code):
        op=code[i];i+=1
        if op==0xfe:
            op=0xfe00|integer(code,i,1);i+=1
        if op==0x45:
            count=integer(code,i,4);i+=4
            if count>(len(code)-i)//4:
                raise ValueError("Invalid switch")
            i+=4*count
            continue
        if op in ONE:n=1
        elif op in TWO:n=2
        elif op in FOUR:n=4
        elif op in EIGHT:n=8
        elif op in ZERO:n=0
        else:raise ValueError("Unrecognized IL opcode")
        if i+n>len(code):raise ValueError("Truncated IL operand")
        if n==4:yield op,integer(code,i,4)
        i+=n


def origin(image):
    methods=image.methods
    fields={rid:f for rid,f in image.fields.items() if f[0]==CONTAINER and f[1] in FIELD_NAMES}
    access=set();calls=set();constructors=set()
    generic_calls=set();generic_fields=set()
    bad=Counter();body_count=0;ok=0;provider=[]
    for rid,(typ,m,rva) in methods.items():
        name=f"{typ}.{m}"
        if typ in PROVIDER_TYPES and m in PROVIDER_METHODS:
            try: length=len(image.code(rva)) if rva else None
            except ValueError:length=None
            provider.append({"method":name,"body_present":bool(rva),"body_size":length})
        if not rva:continue
        body_count+=1
        try:
            local_access=set();local_calls=set();local_construct=set()
            local_generic=set();local_generic_fields=set()
            for op,token in operands(image.code(rva)):
                kind=token>>24;target=token&0xffffff
                if kind==4 and op in range(0x7b,0x81):
                    if target not in image.fields:raise ValueError("Invalid field token")
                    if target in fields:
                        mode="write" if op in (0x7d,0x80) else "address" if op in (0x7c,0x7f) else "read"
                        local_access.add((name,fields[target][1],mode))
                    ft,fn=image.fields[target]
                    if (typ in GENERIC_TYPES and m in GENERIC_NAMES and
                        ft=="wow_group.j1939.structures.enums.J1939PGN" and fn in GENERIC_FIELDS):
                        local_generic_fields.add((name,f"{ft}.{fn}"))
                if kind==6 and op in (0x28,0x6f,0x73,0xfe06,0xfe07):
                    if target not in methods:raise ValueError("Invalid method token")
                    ct,cm,_=methods[target]
                    callee=f"{ct}.{cm}"
                    if typ in GENERIC_TYPES and m in GENERIC_NAMES and ct in GENERIC_TYPES and cm in GENERIC_NAMES:
                        local_generic.add((name,callee))
                    if op==0x73 and ct==CONTAINER and cm==".ctor":
                        local_construct.add((name,callee))
                    if (m in LOADER_NAMES or (typ==CONTAINER and m==".ctor")) and (
                        cm in LOADER_NAMES or (ct==CONTAINER and cm==".ctor")
                    ):
                        # Local method call/constructor references only;
                        # delegates are listed as references, not executions.
                        local_calls.add((name,callee,"construct" if op==0x73 else
                                           "method-reference" if op in (0xfe06,0xfe07) else "call"))
            access.update(local_access);calls.update(local_calls);constructors.update(local_construct)
            generic_calls.update(local_generic);generic_fields.update(local_generic_fields);ok+=1
        except ValueError as ex:bad[str(ex)]+=1
    return {"types":len(image.types),"methods":len(methods),"bodies":body_count,
            "parsed_bodies":ok,"unresolved_body_counts":dict(bad),
            "field_access":sorted(access),"container_constructor_references":sorted(constructors),
            "selected_loader_references":sorted(calls),
            "generic_clear_method_references":sorted(generic_calls),
            "generic_clear_field_references":sorted(generic_fields),
            "provider_declarations":sorted(provider,key=lambda p:p["method"]),
            "command_contents_extracted":False,"live_authorization":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dll",nargs="+",type=Path)
    args=parser.parse_args()
    if len(args.dll)>12:raise ValueError("Too many inputs")
    results=[]
    for f in args.dll:
        if f.stat().st_size>MAX_IMAGE:raise ValueError("Image size limit")
        results.append({"name":f.name,**origin(ManagedImage(f.read_bytes()))})
    print(json.dumps(results,indent=2,ensure_ascii=False))


if __name__=="__main__":
    main()
