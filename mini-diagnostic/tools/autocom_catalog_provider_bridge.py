#!/usr/bin/env python3
"""Locate catalog/provider contracts and assembly dependencies in local CLR metadata.

No assembly loading, protected payload/crypto analysis, data-provider invocation,
command reconstruction or transmission. Name+version+culture matches are not
binary identity/authenticity. Missing supplied modules are not proof of a provider.
"""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path

from autocom_clear_name_links import Metadata
from autocom_clear_provider_contract import Links
from autocom_managed_symbol_audit import integer, MAX_IMAGE

METHODS = {
    "CommonSoftware.Core.Contracts.IProtocolProvider": {
        "ContainsOBDProtocol", "GetOBDProtocolData", "GetProtocolDataFromZip",
        "GetAllFileNamesFromZip", "GetParallelProtocolData",
    },
    "Diagnostic.Core.Services.Interfaces.VehicleSelection.IAutocomVehicleProvider": {
        "GetProtocolsBySystemId", "getInitSimInProtocol", "GetSystem",
    },
    "Diagnostic.Core.Services.Interfaces.Diagnostic.IScanProvider": {
        "GetScanIsiIdentifiers", "GetEngineCodes",
    },
    "Diagnostic.Protocols.Interfaces.IEncryptedProtocolProvider": {"Exists"},
}
MAX_INPUTS = 64
MAX_ROWS = 250000


class Tables:
    """Bounded #~ layout through AssemblyRef, not a general CLR parser."""
    def __init__(self, heaps):
        self.table = t = heaps["#~"]
        self.strings = heaps["#Strings"]
        flags = integer(t, 6, 1)
        if flags & ~7:
            raise ValueError("Unsupported heap flags")
        first = 24
        self.counts = counts = {}
        valid = integer(t, 8, 8)
        for i in range(64):
            if valid & (1 << i):
                counts[i] = integer(t, first, 4)
                first += 4
                if counts[i] > MAX_ROWS:
                    raise ValueError("Metadata row limit")
        if counts.get(3, 0) or counts.get(5, 0) or counts.get(7, 0):
            raise ValueError("Pointer tables not supported")
        def ix(i):
            return 4 if counts.get(i, 0) >= 65536 else 2
        def cw(bits, *ids):
            return 4 if max(counts.get(i, 0) for i in ids) >= 1 << (16-bits) else 2
        self.st = st = 4 if flags & 1 else 2
        guid = 4 if flags & 2 else 2
        self.blob = blob = 4 if flags & 4 else 2
        self.scope = scope = cw(2, 0, 26, 35, 1)
        self.param_width = ix(8)
        tdor = cw(2, 2, 1, 27)
        mr = cw(1, 6, 10)
        self.sizes = sizes = {
            0:2+st+3*guid, 1:scope+2*st,
            2:4+2*st+tdor+ix(4)+ix(6), 3:ix(4), 4:2+st+blob, 5:ix(6),
            6:8+st+blob+ix(8), 7:ix(8), 8:4+st, 9:ix(2)+tdor,
            10:cw(3,2,1,26,6,27)+st+blob, 11:2+cw(2,4,8,23)+blob,
            12:cw(5,6,4,1,2,8,9,10,0,14,23,20,17,26,27,32,35,38,39,40,42,44,43)+cw(3,6,10)+blob,
            13:cw(1,4,8)+blob, 14:2+cw(2,2,6,32)+blob, 15:6+ix(2), 16:4+ix(4),
            17:blob,18:ix(2)+ix(20),19:ix(20),20:2+st+tdor,21:ix(2)+ix(23),
            22:ix(23),23:2+st+blob,24:2+ix(6)+cw(1,20,23),
            25:ix(2)+2*mr,26:st,27:blob,28:2+cw(1,4,6)+st+ix(26),
            29:4+ix(4),30:8,31:4,32:16+blob+2*st,33:4,34:12,35:12+2*blob+2*st,
        }
        self.offsets = {}
        for i in range(36):
            self.offsets[i] = first
            first += counts.get(i, 0)*sizes[i]
        if first > len(t):
            raise ValueError("Truncated metadata")
        self.starts = [self.get(6, i, 8+st+blob, self.param_width)
                       for i in range(1, counts.get(6, 0)+1)] + [counts.get(8, 0)+1]
        if self.starts[0] != 1 or self.starts != sorted(self.starts):
            raise ValueError("Invalid ParamList")

    def get(self, table, rid, offset, width):
        if not (1 <= rid <= self.counts.get(table, 0) and
                0 <= offset <= self.sizes[table]-width):
            raise ValueError("Metadata row field outside bounds")
        return integer(self.table, self.offsets[table]+(rid-1)*self.sizes[table]+offset, width)

    def string(self, table, rid, offset):
        index = self.get(table, rid, offset, self.st)
        end = self.strings.find(b"\0", index, min(len(self.strings), index+4096))
        if end < 0:
            raise ValueError("Invalid string")
        return self.strings[index:end].decode("utf-8")

    def identity(self, table, rid):
        if table not in (32, 35):
            raise ValueError("Not an assembly table")
        offset = 4 if table == 32 else 0
        version = ".".join(str(self.get(table, rid, offset+2*i, 2)) for i in range(4))
        pos = (16 if table == 32 else 12)+self.blob
        name, culture = self.string(table, rid, pos), self.string(table, rid, pos+self.st)
        if not name or not all(c.isprintable() for c in name+culture):
            raise ValueError("Invalid assembly name")
        return {"name":name, "version":version, "culture":culture}

    def params(self, rid):
        if not 1 <= rid < len(self.starts):
            raise ValueError("Invalid method RID")
        out = {}
        for p in range(self.starts[rid-1], self.starts[rid]):
            seq = self.get(8,p,2,2)
            if seq in out:
                raise ValueError("Duplicate parameter sequence")
            out[seq] = self.string(8,p,4)
        return [{"sequence":seq,"name":out[seq]} for seq in sorted(out) if seq]

    def direct_type_scopes(self):
        out = defaultdict(list)
        for rid in range(1,self.counts.get(1,0)+1):
            scope = self.get(1,rid,0,self.scope)
            tag, ref = scope & 3, scope >> 2
            # Only direct AssemblyRef resolution; nested type scopes not inferred.
            if tag != 2:
                continue
            if not 1 <= ref <= self.counts.get(35,0):
                raise ValueError("Invalid AssemblyRef scope")
            name = self.string(1,rid,self.scope)
            ns = self.string(1,rid,self.scope+self.st)
            out[ref].append(f"{ns}.{name}" if ns else name)
        return out


def inspect(image):
    t = Tables(image.heaps)
    if t.counts.get(32) != 1 or t.counts.get(6) != len(image.methods):
        raise ValueError("Expected one assembly definition and matching methods")
    scopes = t.direct_type_scopes()
    refs = [{**t.identity(35,rid),"direct_type_refs":sorted(scopes[rid])}
            for rid in range(1,t.counts.get(35,0)+1)]
    links = Links(image)
    methods = []
    for rid,(owner,name,rva) in image.methods.items():
        if name in METHODS.get(owner, ()):
            methods.append({"type":owner,"method":name,"rid":rid,
                            "has_body":bool(rva),"parameter_metadata":t.params(rid)})
    return {"identity":t.identity(32,1),"references":refs,
            "catalog_contract_methods":methods,
            "direct_implementers":sorted((owner,target) for owner,target in links.interfaces
                                         if target in METHODS),
            "unresolved_interfaces":sum(target is None for _,target in links.interfaces)}


def identity_key(x):
    return x["name"].casefold(),x["version"],x["culture"].casefold()


def summarize(images):
    # Deduplicate exact binaries, retaining observed filenames. Name matches are
    # not proof of binary identity; two different copies can have one identity.
    by_name = defaultdict(list)
    for row in images:
        if row["status"] == "PARSED":
            by_name[row["identity"]["name"].casefold()].append(row)
    for row in images:
        if row["status"] != "PARSED":
            continue
        for ref in row["references"]:
            candidates = by_name[ref["name"].casefold()]
            matching = [x for x in candidates if identity_key(x["identity"]) == identity_key(ref)]
            ref["presence"] = ("MULTIPLE_NAME_VERSION_CULTURE_MATCHES" if len(matching)>1
                    else "NAME_VERSION_CULTURE_MATCH" if matching
                    else "NAME_PRESENT_DIFFERENT_VERSION_OR_CULTURE" if candidates
                    else "NOT_FOUND_IN_PARSED_INPUTS")
            ref["matching_file_sha256"] = sorted(x["sha256"] for x in matching)
    return {"images":images,"parsed_unique_images":sum(x["status"]=="PARSED" for x in images),
            "unparsed_unique_images":sum(x["status"]!="PARSED" for x in images),
            "oem_profile_bindings":0,"live_authorization":False}


def audit(paths):
    if not 1 <= len(paths) <= MAX_INPUTS:
        raise ValueError("Input file count")
    rows = {}
    for p in paths:
        if not 0 < p.stat().st_size <= MAX_IMAGE:
            raise ValueError("Image size limit")
        data = p.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        if sha in rows:
            rows[sha]["files"].append(p.name)
            continue
        row = {"files":[p.name],"sha256":sha}
        try:
            row.update(status="PARSED", **inspect(Metadata(data)))
        except (ValueError, KeyError, UnicodeError) as e:
            row.update(status="UNPARSED", reason=str(e))
        rows[sha] = row
    return summarize(list(rows.values()))


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("dll",nargs="+",type=Path)
    print(json.dumps(audit(parser.parse_args().dll),indent=2))


if __name__ == "__main__":
    main()
