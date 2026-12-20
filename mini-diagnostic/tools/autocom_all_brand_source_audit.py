#!/usr/bin/env python3
"""All-make HD source inventory. Evidence leads, not diagnostic commands.

Only already-readable HD catalogue, HD-marked help HTML and commercial
connector filename metadata. No passenger help bodies, protected payload
decoding, vehicle I/O, or authorization. Unknown makes remain explicit.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
from html.parser import HTMLParser
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, trailer_index

# Prefixes are name clues, not ECU/vehicle identity. Supplier names stay separate.
PROFILE_PREFIXES=(("hdvolvo","Volvo"),("hdmb","Mercedes-Benz"),("hdren","Renault Trucks"),
                  ("hdsca","Scania"),("hdman","MAN"))
HELP_ALIASES={
    "volvo":"Volvo","vovlo":"Volvo","volvobus":"Volvo",
    "mb":"Mercedes-Benz","mbtruck":"Mercedes-Benz","mbbus":"Mercedes-Benz",
    "man":"MAN","manbus":"MAN","scania":"Scania","sca":"Scania","scan":"Scania",
    "scabus":"Scania","scaniabus":"Scania","ren":"Renault Trucks","renault":"Renault Trucks",
    "daf":"DAF","dafmotorturbotest":"DAF","iveco":"IVECO","ive":"IVECO",
    "ivecoeurocargo":"IVECO","ivegearboxagile":"IVECO",
    "isuzu":"Isuzu","hino":"Hino","nissan":"Nissan","fordcargo":"Ford Trucks",
    "mitsu":"Mitsubishi Fuso","mitsubishi":"Mitsubishi Fuso",
    "knorr":"TRAILER:Knorr-Bremse","haldex":"TRAILER:Haldex",
    "trailer":"TRAILER:general","tr":"TRAILER:general",
}
# Explicit truck/commercial-model clues only; never entire mixed passenger makes.
# Filenames are not confirmed installations or physical pin assignments.
PLUG_RULES=(
    ("DAF",r"daf_(?:lf|cf|xf|xd|xb|xg)"),
    ("IVECO",r"iveco_(?:daily|eurocargo|stralis|trakker|sway|xway|tway)"),
    ("MAN",r"man_(?:tg[asxlm]|f2000|l2000|m2000|tge)"),
    ("Scania",r"scania_(?:\d{4}|[lprgst]-series|\d-series)"),
    ("Volvo",r"volvo_(?:fh|fm|fl|fe|f10|f12|f16)(?:\d|_|$)"),
    ("Mercedes-Benz",r"(?:mb|mercedes)_(?:actros|arocs|atego|axor|antos|sprinter|econic)"),
    ("Renault Trucks",r"renault_(?:master|magnum|premium|midlum|kerax|mascott|maxity)"),
    ("Isuzu",r"isuzu_(?:f_n|n_series|f_series|giga|elf|forward)"),
    ("Mitsubishi Fuso",r"mitsubishi_(?:fuso|canter)"),
    ("Nissan",r"nissan_(?:atleon|cabstar|atlas|nt400)"),
    ("Ford Trucks",r"ford_cargo"),
    ("Ford",r"ford_transit"),
    ("Hyundai",r"hyundai_(?:hd\d+|mighty|xcient|trago)"),
    ("Hino",r"hino_(?:300|500|700|dutro|ranger|profia)"),
    ("Volkswagen",r"(?:vw|volkswagen)_(?:crafter|lt(?:\d|_))"),
    ("Fiat",r"fiat_ducato"),("Peugeot",r"peugeot_boxer"),
    ("Citroën",r"citro[eë]n_jumper"),("Opel",r"opel_movano"),
    ("Toyota",r"toyota_(?:dyna|toyoace)"),("Mazda",r"mazda_titan"),
    ("Kia",r"kia_(?:bongo|k(?:2500|2700|3000|4000))"),
)
HD_MARKER=re.compile(r"^(?:[89]?hd|blink_hd|mb_truck_)",re.I)
DTC=r"(?:\b(?:dtcs?|fault\s*codes?|error\s*codes?)\b|\bкод\w*\s+(?:неисправност\w*|ошиб\w*|сбо\w*)\b)"
READ=r"(?:\b(?:read(?:ing|out)?|retrieve|retrieval)\b|\b(?:чтени\w*|считыва\w*|счит\w*|прочит\w*)\b)"
ERASE=r"(?:\b(?:clear(?:ing|ed)?|eras(?:e|ing|ed)|delet(?:e|ing|ed))\b|\b(?:стира\w*|сотри\w*|стер\w*|удал\w*|очист\w*|сброс\w*)\b)"
def mention(text,verb):
    # Proximity within one text segment; a mention may be a prohibition or condition.
    return bool(re.search(verb+r"[^.!?;]{0,65}"+DTC+"|"+DTC+r"[^.!?;]{0,65}"+verb,text,re.I))

class Visible(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.hidden=0
        self.title=False
        self.titles=[]
        self.parts=[]
    def handle_starttag(self,tag,attrs):
        if tag in ("script","style"):self.hidden+=1
        if tag=="title":self.title=True
        if tag in ("p","div","li","br","tr","h1","h2","h3"):self.parts.append(". ")
    def handle_endtag(self,tag):
        if tag in ("script","style") and self.hidden:self.hidden-=1
        if tag=="title":self.title=False
        if tag in ("p","div","li","tr","h1","h2","h3"):self.parts.append(". ")
    def handle_data(self,data):
        if self.hidden:return
        if self.title:self.titles.append(data)
        else:self.parts.append(data)
    def texts(self):
        return (" ".join(" ".join(self.titles).split())," ".join(" ".join(self.parts).split()))

def sha(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()

def registry_makes(files):
    out=[]
    for path in files:
        if path.stat().st_size>2*1024*1024:raise ValueError("Registry exceeds bound")
        names=re.findall(r'TruckCandidate\("([^"\n]+)"',path.read_text(encoding="utf-8"))
        if not names or len(names)!=len(set(names)):raise ValueError("Missing or repeated make declaration")
        out.append(set(names))
    return out[0]|out[1],set.union(*out)

def profile_label(name):
    if not re.fullmatch(r"[89]hd[A-Za-z0-9_-]+",name):raise ValueError("Non-HD profile")
    n=name[1:].lower()
    for prefix,maker in PROFILE_PREFIXES:
        if n.startswith(prefix):
            return maker,("EXPLICIT_BUS_NAME" if n.startswith(prefix+"bus") else "TRUCK_FAMILY_NAME_CLUE")
    return "UNASSIGNED_SUPPLIER_OR_OTHER","UNASSIGNED_HD_NAME"

def profiles(anchor,queue):
    index=hd_index(anchor,queue)
    by_key={q["profile_key"]:q for q in queue}
    out=[]
    for key,refs in sorted(index.items()):
        q=by_key[key]
        make,scope=profile_label(q["protocol"])
        out.append({"profile_key":key,"name_make_clue":make,"scope_hint":scope,
                    "protocol":q["protocol"],"sim":q["sim"],"catalog_system_id":q["catalog_system_id"],
                    "sections":q["sections"],"source_rows":q["source_rows"],"anchor_rows":len(refs),
                    "exact_read_state":"NO_EXPORT","exact_erase_state":"NO_EXPORT",
                    "live_authorization":False})
    return out

def help_label(name):
    n=name.casefold()
    if n.startswith("mb_truck_"):return "Mercedes-Benz","TRUCK_NAME_CLUE"
    if n.startswith("blink_hd_"):
        token=n.removeprefix("blink_hd_").split("_")[0]
        if token=="trailer":return "TRAILER:general","TRAILER_NAME_CLUE"
        if token=="volvo":return "Volvo","TRUCK_NAME_CLUE"
        return "UNASSIGNED_HD_HELP","UNASSIGNED_HD_NAME"
    m=re.match(r"^[89]?hd_?([a-z]+)",n)
    token=m[1] if m else ""
    maker=HELP_ALIASES.get(token,"UNASSIGNED_HD_HELP")
    scope=("TRAILER_NAME_CLUE" if maker.startswith("TRAILER:") else
           "EXPLICIT_BUS_NAME" if token.endswith("bus") else
           "TRUCK_NAME_CLUE" if maker!="UNASSIGNED_HD_HELP" else "UNASSIGNED_HD_NAME")
    return maker,scope

def trailer_maker_clue(stem):
    # Only for explicitly trailer-marked help names; a family name is
    # not a part number, exact revision or a verified diagnostic path.
    if not help_label(stem)[0].startswith("TRAILER:"):return None
    n=stem.casefold()
    if "knorr" in n:return "Knorr-Bremse"
    if "haldex" in n:return "Haldex"
    if "wabco" in n:return "WABCO / ZF"
    return "UNSPECIFIED_TRAILER"

DIRECT_TRAILER_HELP={
    "kb-a18":"hd_knorr_a18_faultcodes.html",
    "kb-kb3ta":"hd_knorr_kb3ta_faultcodes.html",
    "haldex-modal":"hd_haldex_modal_faultcodes.html",
}

def mapped_keys(path):
    if path.stat().st_size>2*1024*1024:raise ValueError("Resource map size")
    mapping={}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        if not HD_MARKER.match(line):continue
        m=re.fullmatch(r"([^=]+)=(\d+)(?:=(\d+))?",line)
        if not m or m[1].casefold() in mapping:raise ValueError("Bad or duplicate HD mapping")
        mapping[m[1].casefold()]=m[2]
    return mapping

def help_inventory(path,mapping):
    output=[]
    names=set()
    expanded=0
    with zipfile.ZipFile(path) as z:
        if len(z.infolist())>20000:raise ValueError("Help archive member bound")
        for i in z.infolist():
            if not HD_MARKER.match(i.filename) or not i.filename.lower().endswith(".html"):continue
            if (PurePosixPath(i.filename).name!=i.filename or i.filename.casefold() in names or
                i.flag_bits&1 or i.file_size>256*1024):
                raise ValueError("Invalid selected HD help entry")
            names.add(i.filename.casefold())
            expanded+=i.file_size
            if expanded>32*1024*1024:raise ValueError("HD help expanded bound")
            stem=PurePosixPath(i.filename).stem
            maker,scope=help_label(stem)
            v=Visible()
            v.feed(z.read(i).decode("utf-8-sig"))
            v.close()
            title,body=v.texts()
            row={"file":i.filename,"make_clue":maker,"scope_hint":scope,
                 "resource_id":mapping.get(stem.casefold()),"trailer_maker_clue":trailer_maker_clue(stem),
                 "read_title":mention(title,READ),
                 "erase_title":mention(title,ERASE),"read_body":mention(body,READ),
                 "erase_body":mention(body,ERASE),"dtc_name_clue":bool(re.search(r"fault.?code|dtc|longterm.?erase",stem,re.I)),
                 "wire_procedure":False}
            output.append(row)
    return sorted(output,key=lambda r:r["file"].casefold())

def plug_inventory(path):
    out=defaultdict(set)
    with zipfile.ZipFile(path) as z:
        if len(z.infolist())>20000:raise ValueError("Plug archive member bound")
        for i in z.infolist():
            p=PurePosixPath(i.filename)
            if len(p.parts)!=2 or p.parts[0] not in ("Plugs","Large_Plugs") or p.suffix.lower()!=".acb":continue
            for maker,rule in PLUG_RULES:
                if re.match(rule,p.stem.casefold()):
                    out[maker].add(p.name.casefold())
                    break
    return {k:sorted(v) for k,v in sorted(out.items())}

def build_summary(curated,makes,profile_rows,help_rows,plugs,trailers,mapping):
    p=defaultdict(list);h=defaultdict(list)
    for r in profile_rows:p[r["name_make_clue"]].append(r)
    for r in help_rows:h[r["make_clue"]].append(r)
    rows=[]
    for maker in sorted(makes):
        pr,hr=p[maker],h[maker]
        title_leads=sum(r["read_title"] or r["erase_title"] for r in hr)
        leads=sum(r["read_title"] or r["erase_title"] or r["read_body"] or r["erase_body"] or r["dtc_name_clue"] for r in hr)
        rows.append({"make":maker,"registry_scope":"CURATED" if maker in curated else "EXTERNAL_LABEL_ONLY",
            "hd_full_keys":len(pr),"hd_nonbus_name_keys":sum(r["scope_hint"]!="EXPLICIT_BUS_NAME" for r in pr),
            "hd_explicit_bus_name_keys":sum(r["scope_hint"]=="EXPLICIT_BUS_NAME" for r in pr),
            "hd_source_rows":sum(r["anchor_rows"] for r in pr),"hd_help_files":len(hr),
            "mapped_help_files":sum(r["resource_id"] is not None for r in hr),
            "dtc_title_mentions":title_leads,"dtc_help_leads":leads,"connector_filename_clues":len(plugs.get(maker,[])),
            "source_state":("HD_KEY_LABEL_PRESENT" if pr else "HD_HELP_NO_KEY" if hr else
                            "COMMERCIAL_CONNECTOR_NAME_ONLY" if plugs.get(maker) else "NO_MARKED_SOURCE_CLUE"),
            "exact_read_profiles":0,"exact_erase_profiles":0,"live_authorization":False})
    help_by_name={r["file"]:r for r in help_rows}
    supplier_help=Counter(r["trailer_maker_clue"] for r in help_rows if r["trailer_maker_clue"])
    trailer=[]
    for key,v in sorted(trailers.items()):
        direct=help_by_name.get(DIRECT_TRAILER_HELP.get(key))
        trailer.append({"module_id":key,**v,"supplier_help_files_not_module_binding":supplier_help[v["maker"]],
             "direct_module_help_filename":direct["file"] if direct else None,
             "direct_module_help_resource":direct["resource_id"] if direct else None,
             "exact_read_variant":False,"exact_erase_variant":False,"live_authorization":False})
    return {"registry_make_labels":len(makes),"curated_make_labels":len(curated),
            "external_only_make_labels":len(makes-curated),"hd_full_keys":len(profile_rows),
            "hd_source_rows":sum(r["anchor_rows"] for r in profile_rows),
            "hd_keys_by_name_clue":dict(Counter(r["name_make_clue"] for r in profile_rows)),
            "explicit_bus_name_keys":sum(r["scope_hint"]=="EXPLICIT_BUS_NAME" for r in profile_rows),
            "hd_help_files":len(help_rows),"hd_resource_mappings":len(mapping),
            "exact_html_mapping_matches":sum(r["resource_id"] is not None for r in help_rows),
            "help_count_by_name_clue":dict(Counter(r["make_clue"] for r in help_rows)),
            "dtc_help_leads":sum(r["read_title"] or r["erase_title"] or r["read_body"] or r["erase_body"] or r["dtc_name_clue"] for r in help_rows),
            "dtc_title_mentions":sum(r["read_title"] or r["erase_title"] for r in help_rows),
            "trailer_help_by_supplier_clue":dict(supplier_help),
            "direct_trailer_module_help_names":sum(bool(r["direct_module_help_filename"]) for r in trailer),
            "mapping_without_selected_html":len(set(mapping)-{PurePosixPath(r["file"]).stem.casefold() for r in help_rows}),
            "makes_with_any_name_clue":sum(bool(r["hd_full_keys"] or r["hd_help_files"] or r["connector_filename_clues"]) for r in rows),
            "trailer_reference_modules":len(trailer),"trailer_reference_makers":dict(Counter(r["maker"] for r in trailer)),
            "make_rows":rows,"trailer_rows":trailer,"profile_rows":profile_rows,
            "help_rows":help_rows,"plug_name_clues":plugs,"new_exact_read_bindings":0,"new_exact_erase_bindings":0,
            "live_authorization":False}

def write_csv(path,rows):
    if not rows:return
    with path.open("x",encoding="utf-8-sig",newline="") as f:
        writer=csv.DictWriter(f,fieldnames=list(rows[0]),delimiter=";")
        writer.writeheader();writer.writerows(rows)

def main():
    a=argparse.ArgumentParser(description=__doc__)
    for n in ("scan-zip","hd-queue","trailer-matrix","resource-map","help-zip","plugs-zip",
              "truck-catalog","russia-registry","external-registry"):
        a.add_argument("--"+n,type=Path,required=True)
    a.add_argument("--output-dir",type=Path)
    args=a.parse_args()
    curated,makes=registry_makes([args.truck_catalog,args.russia_registry,args.external_registry])
    anchor=read_csv(scan_text(args.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue=read_csv(text_file(args.hd_queue),("profile_key","protocol","sim","catalog_system_id","sections","source_rows","clear_rows_state","live_profile_verified"))
    pr=profiles(anchor,queue)
    mapping=mapped_keys(args.resource_map)
    hr=help_inventory(args.help_zip,mapping)
    plugs=plug_inventory(args.plugs_zip)
    result=build_summary(curated,makes,pr,hr,plugs,trailer_index(args.trailer_matrix),mapping)
    result["source_sha256"]={k:sha(v) for k,v in vars(args).items() if k not in ("output_dir","plugs_zip")}
    # Plug bodies are not opened for inspection; hash the original archive in chunks.
    digest=hashlib.sha256()
    with args.plugs_zip.open("rb") as f:
        while chunk:=f.read(1024*1024):digest.update(chunk)
    result["source_sha256"]["plugs_zip"]=digest.hexdigest()
    if args.output_dir:
        args.output_dir.mkdir()
        for key in ("make_rows","trailer_rows","profile_rows","help_rows"):
            write_csv(args.output_dir/(key+".csv"),result[key])
        write_csv(args.output_dir/"plug_name_clues.csv",[
            {"make_clue":k,"connector_filename":v,"route_verified":False}
            for k,values in plugs.items() for v in values])
    print(json.dumps({k:v for k,v in result.items() if k not in ("profile_rows","help_rows","plug_name_clues")},ensure_ascii=False,indent=2))

if __name__=="__main__":
    main()
