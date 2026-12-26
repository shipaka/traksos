"""Reconcile existing public Mini trailer facts to a non-commercial exact-number reference.

Usage: python mini_oem_exact.py MiniPartCatalog.kt CatalogModuleParts.kt POST21_SHOP_DATA OUTPUT_JSON
Never touches runtime index, supplier, review, product or fitment tables. External pages
were used only to independently verify factual identifiers in the pinned Mini source,
not to extract or redistribute the manufacturer tables or descriptive material.
"""
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys

MINI_BLOB = "89894a7cb9d7a3730eea9af84986c4b3ccdb29e8"
MODULE_BLOB = "850909ffbfe880926a2e76e1de2ab2666ca1887f"
INDEX_SHA = "07d6199d13f76a772c66977501761d18b8adeef2c758480855d604e42dac711b"
RESERVE_SHA = "51188969797aaa868b07b2eb21cafd30a3ad4fc1dca4f2f06ad9fe4f94752d0d"
ROW = re.compile(r'row\("([^"]+)",VehicleKind\.(TRUCK|TRAILER),"([^"]+)","([^"]+)",PartRole\.([A-Z]+),"([^"]*)","([^"]+)",PartEvidence\.(OEM|SECONDARY)\)')
MODULE = re.compile(r'CatalogModulePart\("([^"]+)","([^"]+)","([^"]*)","([^"]+)"\)')
GEN1 = "https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/"
GEN2 = "https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/"
GEN2_ES = "https://www.haldex.com/es/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen2-series/"
GEN4 = "https://www.haldex.com/globalassets/europe/61.-documents/haldex/006700150_en.pdf"
IEBS = "https://aftermarket.zf.com/en/aftermarket-portal/knowledge-hub/iebs-trailer-modulator/"
GEN4_CARD = "https://www.haldex.com/en/eu/ebs-system/eb-system/942013001/"
# Independent full-number verification, not wildcard prefix expansions. Only
# IDs already in our pinned source may pass. Locators reference source sections,
# never duplicate their wording or imply interchangeability/fitment.
VERIFIED = {
    GEN1: ("EB+ Gen1", "EB+ GEN1 — systems 1M/2M/3M",
           "810003101 810005101 810004101 810006101 810001102 810001101 810007101 "
           "810005302 810007301 810008303 810008301 810001303 810001302 810001301 "
           "810006301 810009302 810009301 810016001 810010002 810010001 810017001 "
           "812001101 812001201 812001301 812001202 812012001 812013001 812010001 "
           "810020001 810014002 810021001 810011001 812011001"),
    GEN2: ("EB+ Gen2", "Gen2 series: exact assembly identifiers", "820023001"),
    GEN2_ES: ("EB+ Gen2", "3M system: exact master identifier", "820026001"),
    GEN4: ("EB+ 4.0", "PDF independently checked at printed pages 9, 13–15 and 27",
           "842005001 842005011 842006001 842015001 842015011 842001001 842001011 "
           "842002001 842011001 842011121 842011811 842011401 842003001 842003011 842004001 "
           "842013001 842013011 842013131 942015001 942011001 942011121 942011811 "
           "942011401 942013131 841001001 810023001"),
    IEBS: ("iEBS", "Variants: exact modulator identifiers",
           "4801021050 4801022010 4801022020 4801022030 4801023010 4801023020 4801023030 "
           "4801023050 4801023110 4801023120 4801023130 4801023150 4801024010 4801024020 "
           "4801024030 4801024050 4801024110 4801024120 4801024130 4801024150"),
    GEN4_CARD: ("EB+ 4.0", "Product card: exact identifier and family", "942013001"),
}
FAMILIES = {"haldex-eb1":"EB+ Gen1","haldex-eb2":"EB+ Gen2","haldex-eb3":"EB+ Gen3",
            "haldex-eb4":"EB+ 4.0","haldex-uabs":"U-ABS",
            "zf-tebs-c":"TEBS C","zf-tebs-d":"TEBS D","zf-tebs-e":"TEBS E","zf-iebs":"iEBS",
            "zf-vcs":"VCS","zf-vcs2":"VCS II","sorl-trailer-abs":"TABS+RSS"}

def blob(path):
    data = path.read_bytes()
    return hashlib.sha1(f"blob {len(data)}\0".encode()+data).hexdigest()

def number(value):
    return re.sub(r"[^0-9A-Z]", "", value.upper())

def brand(value):
    normalized = number(value)
    return {"WABCOZF":"WABCO","ZF":"WABCO","KNORRBREMSE":"KNORR"}.get(normalized, normalized)

def eligible_src(url):
    return url.startswith(("https://www.haldex.com/","https://aftermarket.zf.com/",
                           "https://www.wabco-customercentre.com/","https://sorl.ru/"))

def parsed(mini, module):
    rows = defaultdict(set)
    for b,k,a,f,r,v,u,e in ROW.findall(mini):
        if k=="TRAILER" and e=="OEM" and re.fullmatch(r"[0-9]{9,11}",a) and eligible_src(u):
            rows[(brand(b),a)].add((f,r,v,u.split("#",1)[0],"MiniPartCatalog.kt"))
    for a,f,v,u in MODULE.findall(module):
        if f.startswith(("haldex-","zf-","sorl-trailer-abs")) and re.fullmatch(r"[0-9]{9,11}",a) and eligible_src(u):
            family=FAMILIES.get(f,f)
            b="HALDEX" if f.startswith("haldex-") else "WABCO" if f.startswith("zf-") else "SORL"
            rows[(b,a)].add((family,"REFERENCE",v,u.split("#",1)[0],"CatalogModuleParts.kt"))
    return rows

def existing(snapshot, label, sha):
    man=json.loads((snapshot/"manifest.json").read_text())[label]
    raw=gzip.decompress(b"".join((snapshot/f"{label}.{i}.gzpart").read_bytes() for i in range(man["count"])))
    if man["sha"]!=sha or hashlib.sha256(raw).hexdigest()!=sha or len(raw)!=man["size"]:
        raise ValueError(f"{label} is not the pinned post-pack21 snapshot")
    db=sqlite3.connect(":memory:")
    db.deserialize(raw)
    if db.execute("pragma integrity_check").fetchone()!=("ok",):
        raise ValueError("invalid SQLite snapshot")
    return db

def compare(rows, index, reserve):
    known=set()
    pairs=set()
    for b,a,n in index.execute("select brand,article,number from items union all select brand,article,number from comparison13"):
        known.update((number(a),number(n)))
        pairs.add((brand(b),number(a)))
    for b,a in reserve.execute("select m.make,d.number from directory d join makes m on m.id=d.make_id"):
        known.add(number(a));pairs.add((brand(b),number(a)))
    by_number=Counter(a for _,a in rows)
    stats=Counter(candidate_brand_keys=len(rows),missing_brand_keys=sum(k not in pairs for k in rows))
    result=[]
    for (b,a), recs in sorted(rows.items()):
        if a in known:
            stats["existing_number_hold"]+=1
            continue
        stats["new_number_candidate"]+=1
        if by_number[a]!=1 or len(recs)!=1:
            stats["ambiguous_hold"]+=1
            continue
        f,_r,_v,url,src=next(iter(recs))
        approved=VERIFIED.get(url)
        if not approved or a not in approved[2].split():
            stats["unverified_or_rights_hold"]+=1
            continue
        # The single Gen3 slave number is explicitly identified on p27, not
        # part of a prefix/variant expansion. No repair or fitment guidance.
        family="EB+ Gen3" if a=="810023001" else approved[0]
        if f!=family:
            stats["family_conflict_hold"]+=1
            continue
        result.append(dict(brand=b,article=a,family=family,sourceUrl=url,
                           sourceLocator=approved[1],miniSource=src))
    stats["accepted"]=len(result)
    return result, dict(sorted(stats.items()))

def main(mini, module, snapshot, output):
    if blob(mini)!=MINI_BLOB or blob(module)!=MODULE_BLOB:
        raise ValueError("Mini source blob changed; re-audit required")
    with existing(snapshot,"index",INDEX_SHA) as index, existing(snapshot,"reserve",RESERVE_SHA) as reserve:
        entries, stats=compare(parsed(mini.read_text(),module.read_text()),index,reserve)
    payload={"version":1,"scope":"civilian-trailer-diagnostic-exact-reference-only",
             "sourceBlobs":{"MiniPartCatalog.kt":MINI_BLOB,"CatalogModuleParts.kt":MODULE_BLOB},
             "dedupIndexSha":INDEX_SHA,"dedupReserveSha":RESERVE_SHA,"counts":stats,"entries":entries}
    output.write_text(json.dumps(payload,ensure_ascii=False,sort_keys=True,indent=2)+"\n")
    print(json.dumps(stats,sort_keys=True))

if __name__=="__main__":
    if len(sys.argv)!=5:raise SystemExit(__doc__)
    main(*map(Path,sys.argv[1:]))
