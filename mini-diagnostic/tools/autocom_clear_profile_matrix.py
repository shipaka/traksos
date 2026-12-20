#!/usr/bin/env python3
"""Build a private, source-keyed clear-procedure research queue.

Catalog identities, archive names and observed wire addresses are distinct
namespaces. A match never supplies a command or authorizes a live operation.
The input matrix is an authorized catalog export, not an encrypted archive
decoder. ZIPs are inspected by member names only.
"""
import argparse
import csv
import hashlib
import io
import json
from collections import Counter, defaultdict
from pathlib import Path, PurePosixPath
import re
import zipfile

MAX_CATALOG=4*1024*1024
MAX_ROWS=20000
MAX_ARCHIVE_MEMBERS=20000
# Observed Actros target labels in the two reference captures. These are not
# catalog identities or matching rules.
OBSERVED_TARGETS={"A4","A8","91","3D","02","BA","40"}
FIELDS=["profile_key","protocol","sim","catalog_system_id","sections","source_rows",
        "init_present","exact_plug_name_matches","exact_help_name_matches",
        "observed_actros_literal_collision","clear_rows_state","live_profile_verified"]


def read_csv(text,required):
    reader=csv.DictReader(io.StringIO(text),delimiter=";")
    if not reader.fieldnames or not set(required)<=set(reader.fieldnames) or len(set(reader.fieldnames))!=len(reader.fieldnames):
        raise ValueError("Unexpected CSV schema")
    rows=[]
    for row in reader:
        if len(rows)>=MAX_ROWS or None in row or any(v is None or len(v)>65536 for v in row.values()):
            raise ValueError("Invalid catalog row")
        rows.append(row)
    if not rows:raise ValueError("Empty catalog")
    return rows


def text_file(path):
    if path.stat().st_size>MAX_CATALOG:raise ValueError("Catalog size limit")
    return path.read_text(encoding="utf-8-sig")


def scan_text(path):
    with zipfile.ZipFile(path) as z:
        matches=[i for i in z.infolist() if i.filename=="matrix/systems.csv"]
        if len(matches)!=1 or matches[0].file_size>MAX_CATALOG or matches[0].flag_bits&1:
            raise ValueError("Expected bounded clear catalog export")
        return z.read(matches[0]).decode("utf-8-sig")


def zip_stems(path):
    names=defaultdict(list)
    with zipfile.ZipFile(path) as z:
        items=z.infolist()
        if len(items)>MAX_ARCHIVE_MEMBERS:raise ValueError("Archive member limit")
        for item in items:
            if not item.is_dir():
                name=PurePosixPath(item.filename).stem.casefold()
                names[name].append(item.filename)
    return dict(names)


def source_pair(value):
    m=re.fullmatch(r"([0-9]{3})\s*/\s*([0-9]+)",value.strip())
    if not m:raise ValueError("Invalid source row")
    return (m.group(1),m.group(2))


def build(scan_rows,catalog_rows,plugs,help_names):
    groups=defaultdict(set)
    sources={}
    for row in scan_rows:
        if row["group"]!="HD":raise ValueError("Only HD input allowed")
        ref=source_pair(row["section"]+"/"+row["row"])
        key=(row["prot"],row["sim"],row["systemId"],row["init"])
        if any(not v for v in key[:3]) or ref in sources:
            raise ValueError("Duplicate or incomplete source row")
        sources[ref]=key
        groups[key].add(ref)

    seen=set()
    out=[]
    sections=defaultdict(Counter)
    matches=Counter()
    for row in catalog_rows:
        refs=[source_pair(x) for x in row["Раздел и строка Scan"].split("|")]
        if not refs or len(refs)!=len(set(refs)) or any(x not in sources for x in refs):
            raise ValueError("Missing or repeated catalog provenance")
        key=sources[refs[0]]
        if (row["Протокол"],row["Sim"],row["ID каталога"])!=key[:3] or any(sources[x]!=key for x in refs):
            raise ValueError("Catalog record does not agree with source identity")
        if set(refs)!=groups[key] or key in seen:
            raise ValueError("Catalog provenance is incomplete or duplicated")
        seen.add(key)
        proto,sim,sysid,init=key
        stem=proto.casefold()
        nplug=len(plugs.get(stem,[]))
        nhelp=len(help_names.get(stem,[]))
        # Never output the initiation recipe or infer an erase from an archive
        # naming match. The digest preserves distinctions in exact input keys.
        identity=hashlib.sha256(json.dumps(key,ensure_ascii=False,separators=(",",":")).encode()).hexdigest()
        section_ids=sorted({r[0] for r in refs})
        state=("ARCHIVE_NAME_CANDIDATE_ONLY" if nplug else "PROFILE_ROW_SOURCE_UNRESOLVED")
        collision=sysid.upper() in OBSERVED_TARGETS
        item={"profile_key":identity,"protocol":proto,"sim":sim,"catalog_system_id":sysid,
              "sections":" | ".join(section_ids),
              "source_rows":" | ".join(f"{r[0]} / {r[1]}" for r in sorted(refs)),
              "init_present":init not in ("","*"),"exact_plug_name_matches":nplug,
              "exact_help_name_matches":nhelp,"observed_actros_literal_collision":collision,
              "clear_rows_state":state,"live_profile_verified":False}
        out.append(item)
        matches[state]+=1
        for sec in section_ids:
            sections[sec]["profiles"]+=1
            sections[sec]["archive_name_candidate_only"]+=bool(nplug)
            sections[sec]["clear_rows_verified"]+=0
            sections[sec]["init_present"]+=item["init_present"]
    if seen!=set(groups):
        raise ValueError("Catalog omits source profile variants")
    if len({x["profile_key"] for x in out})!=len(out):
        raise ValueError("Profile key collision")
    summary={"source_rows":len(sources),"distinct_profiles":len(out),"protocol_names":len({k[0] for k in groups}),
             "section_counts":{k:dict(v) for k,v in sorted(sections.items())},
             "plug_archive_members":sum(map(len,plugs.values())),
             "help_archive_members":sum(map(len,help_names.values())),
             "profile_states":dict(matches),
             "exact_help_name_profiles":sum(bool(i["exact_help_name_matches"]) for i in out),
             "actros_literal_collision_profiles":sum(i["observed_actros_literal_collision"] for i in out),
             "actros_exact_profile_binding_verified":0,
             "clear_rows_verified":0,"live_authorization":False}
    return out,summary


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--scan-zip",required=True,type=Path)
    parser.add_argument("--catalog",required=True,type=Path)
    parser.add_argument("--plugs",required=True,type=Path)
    parser.add_argument("--help-zip",required=True,type=Path)
    parser.add_argument("--output",required=True,type=Path,help="Private research CSV, must not already exist")
    args=parser.parse_args()
    scan=read_csv(scan_text(args.scan_zip),["section","systemId","prot","sim","init","row","group"])
    catalog=read_csv(text_file(args.catalog),["Протокол","Sim","ID каталога","Раздел и строка Scan"])
    rows,summary=build(scan,catalog,zip_stems(args.plugs),zip_stems(args.help_zip))
    with args.output.open("x",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=FIELDS,delimiter=";")
        writer.writeheader();writer.writerows(rows)
    print(json.dumps(summary,ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
