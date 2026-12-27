"""Offline preflight for an authorized commercial-vehicle reference CSV.

Usage: python prepare_authorized_import.py SOURCE.csv RIGHTS.json SHOP_DATA OUTPUT_DIR
       [--diagnostic-references REFERENCE_JSON]
No network, database mutation, payment, SKU creation or automatic review.
Outputs are private local staging files for the existing admin CSV importer.
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import csv
from dataclasses import dataclass
import gzip
import hashlib
import io
import json
from pathlib import Path
import re
import sqlite3

MAX_ROWS = 10_000                 # existing admin catalogCsv.ts
MAX_BYTES = 2_000_000             # existing admin file upload / parser
MAX_INPUT_BYTES = 256_000_000
MAX_INPUT_ROWS = 500_000
CSV_FIELDS = ("brand", "article", "name", "category", "searchTerms")
INPUT_REQUIRED = frozenset(("brand", "article", "name", "category", "vehicle_scope", "source_locator"))
INPUT_FIELDS = INPUT_REQUIRED | {"searchTerms"}
TRUCK_CATEGORIES = frozenset("engine fuel cooling filtration transmission drivetrain brakes steer suspension electric sensors exhaust hydraulic cabin wheels climate".split())
TRAILER_CATEGORIES = frozenset("trailer_axles trailer_brakes trailer_ebs trailer_suspension trailer_coupling trailer_body trailer_lights trailer_air trailer_wheels".split())
SHARED_CATEGORIES = frozenset("kit socket plug cable light fuse air fasteners bearings seals".split())
# No free-form broad categories, own lab products, buses, passenger vehicles,
# or military products are admitted. Scope is an explicit declaration per row.
NON_FREIGHT = re.compile(r"\b(?:bus|buses|coach|passenger(?:[ -]+car)?|military|"
                        r"car|cars|minibus|minibuses|microbus|microbuses|minivan|minivans|suv|suvs|"
                        r"автобус\w*|микроавтобус\w*|минив[эе]н\w*|легков\w*|пассажирск\w*|военн\w*|бронетехник\w*)\b", re.I)
CONTROL = re.compile(r"[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]")
ID_RAW = re.compile(r"[A-Za-zА-Яа-яЁё0-9+ ._/-]+\Z")
ID_EXACT = re.compile(r"[A-ZА-ЯЁ0-9+]{4,24}\Z")
HEX64 = re.compile(r"[0-9a-f]{64}\Z")
MAXLEN = {"brand":80, "article":100, "name":120, "category":30, "searchTerms":400, "source_locator":300, "vehicle_scope":20}
RIGHTS_FIELDS = frozenset(("sourceId","sourceNote","rightsConfirmed","rightsBasis","rightsEvidence","scope","inputSha256","purpose"))

def sha256(data): return hashlib.sha256(data).hexdigest()
def file_sha(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()
def json_text(x): return json.dumps(x, ensure_ascii=False, sort_keys=True, indent=2) + "\n"

def number_key(value):
    # Same separator removal as shopArchive.numberKey; no transliteration or
    # stripping of significant zeroes. A collision is held, not an alias.
    return re.sub(r"[ ._/-]", "", value.upper()) if isinstance(value,str) else ""

def brand_key(value):
    key = number_key(value.strip())
    # Existing brand aliases are for HOLD only, never automatic replacement.
    return {"WABCOZF":"WABCO","ZF":"WABCO","KNORRBREMSE":"KNORR"}.get(key,key)

def safe_text(value, minlen, maxlen):
    return (isinstance(value,str) and minlen<=len(value)<=maxlen and not CONTROL.search(value)
            and not value.startswith(("=","+","-","@")))

def rights_declaration(path, digest):
    raw=path.read_bytes()
    if len(raw)>100_000: raise ValueError("rights declaration too large")
    def unique(pairs):
        result={}
        for k,v in pairs:
            if k in result: raise ValueError("duplicate JSON rights field")
            result[k]=v
        return result
    grant=json.loads(raw,object_pairs_hook=unique)
    if not isinstance(grant,dict) or set(grant)!=RIGHTS_FIELDS: raise ValueError("rights declaration fields differ")
    if grant["rightsConfirmed"] is not True: raise ValueError("explicit rights declaration required")
    if grant["scope"]!="civilian-trucks-trailers" or grant["purpose"]!="reference-review-only":
        raise ValueError("rights scope must explicitly cover civilian freight reference review")
    if not isinstance(grant["inputSha256"],str) or not HEX64.fullmatch(grant["inputSha256"]) or grant["inputSha256"]!=digest:
        raise ValueError("rights declaration does not match exact input bytes")
    for k,maxlen in (("sourceId",80),("sourceNote",300),("rightsBasis",300),("rightsEvidence",500)):
        if not safe_text(grant[k],3,maxlen): raise ValueError("invalid or absent rights provenance: "+k)
    return grant,sha256(raw)

@dataclass(frozen=True)
class Record:
    line: int
    brand: str
    article: str
    name: str
    category: str
    searchTerms: str
    scope: str
    source_locator: str

    @property
    def number(self): return number_key(self.article)
    @property
    def brand_number(self): return brand_key(self.brand),self.number
    @property
    def fingerprint(self):
        return (self.brand,self.article,self.name,self.category,self.searchTerms,self.scope,self.source_locator)
    def csv_values(self): return (self.brand,self.article,self.name,self.category,self.searchTerms)

def valid_row(data):
    for k in INPUT_FIELDS:
        if not safe_text(data[k],0 if k=="searchTerms" else 1,MAXLEN[k]):
            return "invalid_field"
    if len(data["brand"])<2 or len(data["article"])<2 or len(data["name"])<2 or len(data["source_locator"])<3:
        return "invalid_field"
    if data["vehicle_scope"] not in ("truck","trailer"):
        return "nonfreight_or_unverified_scope"
    category=data["category"]
    if category not in SHARED_CATEGORIES | TRUCK_CATEGORIES | TRAILER_CATEGORIES:
        return "unknown_or_unapproved_category"
    if ((category in TRUCK_CATEGORIES and data["vehicle_scope"]!="truck") or
        (category in TRAILER_CATEGORIES and data["vehicle_scope"]!="trailer")):
        return "scope_category_mismatch"
    if NON_FREIGHT.search(" ".join(data[k] for k in ("brand","name","searchTerms"))):
        return "mixed_or_nonfreight_label"
    number=number_key(data["article"])
    if not ID_RAW.fullmatch(data["article"]) or not ID_EXACT.fullmatch(number) or not re.search(r"[0-9]{3}",number):
        return "unverified_exact_number_format"
    # VIN-like 17-character identifiers are not catalog numbers in this workflow.
    if len(number)==17 and re.fullmatch(r"[A-HJ-NPR-Z0-9]{17}",number) and re.search(r"[A-Z]",number):
        return "vin_like_identifier"
    return None

def read_records(path):
    if path.stat().st_size>MAX_INPUT_BYTES: raise ValueError("split source before preflight (256 MB bound)")
    rows=[]; holds=[]; blocked_numbers=set()
    # Strict canonical CSV, deliberately no spreadsheet alias/header guessing.
    with path.open("r",encoding="utf-8-sig",newline="") as f:
        reader=csv.reader(f,strict=True)
        try: header=next(reader)
        except StopIteration: raise ValueError("input CSV is empty")
        if len(set(header))!=len(header) or not INPUT_REQUIRED.issubset(header) or not set(header).issubset(INPUT_FIELDS):
            raise ValueError("input requires canonical columns and only optional searchTerms")
        count=0
        while True:
            start=reader.line_num+1
            try: cells=next(reader)
            except StopIteration: break
            if not cells or (len(cells)==1 and not cells[0].strip()): continue
            count+=1
            if count>MAX_INPUT_ROWS: raise ValueError("split source before preflight (500k row bound)")
            if len(cells)!=len(header):
                holds.append((start,"wrong_column_count")); continue
            raw=dict(zip(header,cells))
            data={k:v.strip() for k,v in raw.items()}
            data.setdefault("searchTerms","")
            reason="invalid_field" if any(CONTROL.search(v) for v in raw.values()) else valid_row(data)
            if reason:
                holds.append((start,reason))
                number=number_key(data.get("article",""))
                if ID_EXACT.fullmatch(number): blocked_numbers.add(number)
                continue
            rows.append(Record(start,*(data[k] for k in CSV_FIELDS),data["vehicle_scope"],data["source_locator"]))
    if not count: raise ValueError("input contains no records")
    return rows,holds,count,blocked_numbers

def open_snapshot(root,label):
    manifest=json.loads((root/"manifest.json").read_text())
    spec=manifest[label]
    if (type(spec["count"]) is not int or not 1<=spec["count"]<=1024 or
        type(spec["size"]) is not int or not 1<=spec["size"]<=512_000_000 or
        not isinstance(spec["sha"],str) or not HEX64.fullmatch(spec["sha"])):
        raise ValueError("bad shop snapshot manifest")
    compressed=b"".join((root/f"{label}.{i}.gzpart").read_bytes() for i in range(spec["count"]))
    with gzip.GzipFile(fileobj=io.BytesIO(compressed)) as gz:
        data=gz.read(spec["size"]+1)
    if len(data)!=spec["size"] or sha256(data)!=spec["sha"]:
        raise ValueError(label+" snapshot checksum mismatch")
    db=sqlite3.connect(":memory:")
    db.deserialize(data)
    db.execute("pragma query_only=on")
    db.execute("pragma trusted_schema=off")
    if db.execute("pragma quick_check").fetchone()!=("ok",):
        db.close(); raise ValueError(label+" invalid SQLite")
    return db,spec["sha"]

def known_snapshot(shop_data, candidates, reference_path=None):
    known=defaultdict(set)
    index,index_sha=open_snapshot(shop_data,"index")
    try:
        # Distinguish item and comparison reference, do not claim inventory.
        for table in ("items","comparison13"):
            for brand,article,number in index.execute(f"select brand,article,number from {table}"):
                for key in {number_key(article),number_key(number)} & candidates:
                    known[key].add((table,brand_key(brand)))
    finally: index.close()
    reserve,reserve_sha=open_snapshot(shop_data,"reserve")
    try:
        for brand,article in reserve.execute("select m.make,d.number from directory d join makes m on m.id=d.make_id where m.scope='commercial_directory'"):
            key=number_key(article)
            if key in candidates: known[key].add(("commercial_reserve",brand_key(brand)))
    finally: reserve.close()
    reference_path=reference_path if reference_path is not None else shop_data/"diagnostic-references.json"
    reference_sha=None
    if reference_path.exists():
        raw=reference_path.read_bytes()
        ref=json.loads(raw)
        if ref.get("version")!=1 or ref.get("scope")!="civilian-trailer-diagnostic-exact-reference-only" or not isinstance(ref.get("entries"),list):
            raise ValueError("invalid diagnostic reference snapshot")
        seen=set()
        for row in ref["entries"]:
            key=number_key(row["article"])
            if key in seen: raise ValueError("ambiguous diagnostic reference snapshot")
            seen.add(key)
            if key in candidates: known[key].add(("diagnostic_reference",brand_key(row["brand"])))
        reference_sha=sha256(raw)
    return known,{"indexSha256":index_sha,"reserveSha256":reserve_sha,"diagnosticReferenceSha256":reference_sha}

def classify(rows,known,blocked_numbers=frozenset()):
    groups=defaultdict(list)
    for row in rows: groups[row.number].append(row)
    accepted=[]; rejected=[]; duplicates=[]
    for number,group in sorted(groups.items()):
        # No implicit equivalence: conflicting manufacturer, category, article
        # formatting, description, scope or provenance all remain held.
        if number in blocked_numbers:
            rejected.extend((r.line,"number_also_on_rejected_input_row") for r in group)
        elif len({r.brand_number for r in group})>1:
            rejected.extend((r.line,"cross_brand_number_collision") for r in group)
        elif len({r.fingerprint for r in group})>1:
            rejected.extend((r.line,"same_number_conflicting_records") for r in group)
        elif number in known:
            key=group[0].brand_number[0]
            references=known[number]
            reason=("existing_snapshot_other_brand" if any(b!=key for _,b in references)
                    else "existing_diagnostic_reference" if all(t=="diagnostic_reference" for t,_ in references)
                    else "existing_comparison_reference" if all(t=="comparison13" for t,_ in references)
                    else "existing_archive_or_reserve")
            rejected.extend((r.line,reason) for r in group)
        else:
            group.sort(key=lambda r:r.line)
            accepted.append(group[0])
            duplicates.extend((r.line,"identical_record_collapsed") for r in group[1:])
    accepted.sort(key=lambda r:(r.brand_number,r.article,r.line))
    return accepted,rejected,duplicates

def csv_line(values):
    out=io.StringIO(newline="")
    csv.writer(out,lineterminator="\n",quoting=csv.QUOTE_MINIMAL).writerow(values)
    return out.getvalue().encode("utf-8")

def write_outputs(output, accepted, holds, duplicates, count, grant, grant_sha, snapshot, source_digest):
    # A nonempty/existing output directory is never overwritten. The report
    # is the last file and seals the output set; a failure leaves no report.
    output.mkdir(mode=0o700,parents=False,exist_ok=False)
    chunks=[]; header=csv_line(CSV_FIELDS); current=bytearray(header); entries=[]
    with (output/"row-provenance.jsonl").open("x",encoding="utf-8",newline="\n") as pro:
        def flush():
            if not entries: return
            name=f"catalog-{len(chunks)+1:04d}.csv"
            payload=bytes(current)
            (output/name).write_bytes(payload)
            chunks.append({"file":name,"rows":len(entries),"bytes":len(payload),"sha256":sha256(payload)})
            for i,r in enumerate(entries,2):
                pro.write(json.dumps({"chunk":name,"csvLine":i,"inputLine":r.line,"brand":r.brand,"article":r.article,"vehicleScope":r.scope,"sourceLocator":r.source_locator},ensure_ascii=False,sort_keys=True)+"\n")
        for r in accepted:
            line=csv_line(r.csv_values())
            if len(entries)>=MAX_ROWS or len(current)+len(line)>MAX_BYTES:
                flush();current=bytearray(header);entries=[]
            if len(current)+len(line)>MAX_BYTES: raise ValueError("one CSV row exceeds admin byte limit")
            current.extend(line);entries.append(r)
        flush()
    with (output/"hold-lines.jsonl").open("x",encoding="utf-8",newline="\n") as f:
        for line,reason in sorted(holds+duplicates):
            f.write(json.dumps({"inputLine":line,"reason":reason},sort_keys=True)+"\n")
    report={"version":1,"status":"unpublished-preflight-only",
            "sourceId":grant["sourceId"],"sourceNote":grant["sourceNote"],
            "rightsDeclarationSha256":grant_sha,"inputSha256":source_digest,
            "snapshot":snapshot,"sourceRows":count,"acceptedCandidateNumbers":len(accepted),
            "heldRows":len(holds),"collapsedIdenticalRows":len(duplicates),
            "holdReasons":dict(sorted(Counter(reason for _,reason in holds).items())),
            "categories":dict(sorted(Counter(r.category for r in accepted).items())),
            "chunks":chunks,"provenanceSha256":file_sha(output/"row-provenance.jsonl"),
            "holdLinesSha256":file_sha(output/"hold-lines.jsonl"),"published":0,
            "notice":"Declared rights are not verified by software. Existing PostgreSQL review rows are not in the archive snapshot; admin dry-run and manual rights/review are still required."}
    assert count==len(accepted)+len(holds)+len(duplicates)
    assert sum(c["rows"] for c in chunks)==len(accepted)
    (output/"preflight-report.json").write_text(json_text(report),encoding="utf-8",newline="\n")
    return report

def prepare(source, rights, shop_data, output, reference=None):
    if output.exists(): raise ValueError("output must be a new local directory")
    if reference is not None and not reference.is_file(): raise ValueError("specified diagnostic reference file not found")
    if not source.is_file() or source.stat().st_size>MAX_INPUT_BYTES:
        raise ValueError("source must be a regular input file within the 256 MB bound")
    digest=file_sha(source)
    grant,grant_sha=rights_declaration(rights,digest)
    rows,holds,count,blocked_numbers=read_records(source)
    # Detect source mutation after rights check and parsing; no stale approval.
    if file_sha(source)!=digest: raise ValueError("source changed during preflight")
    known,snapshot=known_snapshot(shop_data,{r.number for r in rows},reference)
    accepted,rejected,duplicates=classify(rows,known,blocked_numbers)
    return write_outputs(output,accepted,holds+rejected,duplicates,count,grant,grant_sha,snapshot,digest)

if __name__=="__main__":
    parser=ArgumentParser(description=__doc__)
    for name in ("source","rights","shop_data","output"):
        parser.add_argument(name,type=Path)
    parser.add_argument("--diagnostic-references",type=Path)
    args=parser.parse_args()
    print(json_text(prepare(args.source,args.rights,args.shop_data,args.output,args.diagnostic_references)),end="")
