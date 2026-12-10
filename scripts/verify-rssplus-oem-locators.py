#!/usr/bin/env python3
"""Rebuild an editorial-only locator index; doesn't load, copy or publish OEM descriptions."""
import argparse
from collections import defaultdict
import hashlib
import json
from pathlib import Path
import re
import subprocess

ROOT = Path(__file__).resolve().parents[1]
PACKS = ROOT / "mini-diagnostic/docs/research-data"
DEST = ROOT / "docs/editorial/rssplus-mm0888-2020-locators.json"
SOURCE = "https://www.wabco-customercentre.com/catalog/docs/mm0888_web.pdf"
SHA = "7c9861d71cdeea8e8bebc3ba43e0a4819ee99093af8471c479bc742eb141a87b"
# Three table cells wrap onto multiple text lines; read these from the rendered
# page column, not from other text on the page. Keep the printed long code.
VISUAL_CELL = {110: ("642590.03", "64260.04"), 111: ("64275.03",)}
NAMES = ("displayed-sid-fmi", "extension-oem-dotted")


def require(condition, message):
    if not condition:
        raise ValueError(message)


def run(pdf):
    require(hashlib.sha256(pdf.read_bytes()).hexdigest() == SHA, "Unexpected OEM edition; do not reuse these pages")
    results = {ns: defaultdict(set) for ns in NAMES}
    extraction = (
        (NAMES[0], range(43, 102), r"^\s*(\d{1,3})[ \t]+(\d{1,2})[ \t]+\S"),
        (NAMES[1], range(102, 137), r"^\s*(\d{3,}\.\d{2})[ \t]+\S"),
    )
    for ns, span, regex in extraction:
        for page in span:
            text = subprocess.check_output(
                ["pdftotext", "-f", str(page), "-l", str(page), "-layout", str(pdf), "-"], text=True,
            )
            for line in text.splitlines():
                m = re.match(regex, line)
                if m:
                    key = f"{int(m[1])}/{int(m[2])}" if ns == NAMES[0] else m[1]
                    results[ns][key].add(page)
    for page, cells in VISUAL_CELL.items():
        for key in cells:
            results[NAMES[1]][key].add(page)
    packs = sorted(PACKS.glob("wabco-rssplus*.json"))
    require(len(packs) == 7, "Expected explicit seven research packets")
    paths = {ns: defaultdict(list) for ns in NAMES}
    holds = set()
    for pack in packs:
        raw = json.loads(pack.read_text())
        require(raw["edition"] == "MM0888 03.2020" and raw["source"] == SOURCE, f"Wrong provenance in {pack.name}")
        for pointer, entries in (
            ("/records", raw["records"]),
            ("/extensionModule/records", raw.get("extensionModule", {}).get("records", [])),
            ("/duplicateObservations", raw.get("duplicateObservations", [])),
        ):
            for i, row in enumerate(entries):
                ns, key = ((NAMES[1], row["code"]) if "code" in row else (NAMES[0], f"{row['sid']}/{row['fmi']}"))
                require(row["page"] in results[ns].get(key, set()), f"OEM key/page mismatch: {pack.name} {pointer}/{i}")
                paths[ns][key].append({"packet":pack.name,"pointer":f"{pointer}/{i}","page":row["page"]})
                if row.get("reviewHold"):
                    holds.add((ns,key))

    sections = {}
    for ns in NAMES:
        rows = []
        sort_key = (lambda pair: tuple(map(int, pair[0].split("/")))) if ns == NAMES[0] else (lambda pair: pair[0])
        for key, pages in sorted(results[ns].items(), key=sort_key):
            refs = paths[ns].get(key, [])
            present = [r for r in refs if not r["pointer"].startswith("/duplicateObservations/")]
            require(len(present) <= 1, f"Unexpected duplicate imported observation: {ns} {key}")
            status = ("review-hold" if (ns,key) in holds else
                      "existing-observation" if present else "locator-only")
            r = {"key":key,"pages":sorted(pages),"stage":status}
            if refs:
                r["researchPointers"]=refs
            rows.append(r)
        sections[ns] = {
            "uniqueLocators":len(rows),
            "existingObservations":sum(row["stage"]!="locator-only" for row in rows),
            "newLocatorOnly":sum(row["stage"]=="locator-only" for row in rows),
            "explicitReviewHolds":sum(row["stage"]=="review-hold" for row in rows),
            "duplicateResearchPointers":sum(r["pointer"].startswith("/duplicateObservations/") for refs in paths[ns].values() for r in refs),
            "rows":rows,
        }
    require([(sections[n]["existingObservations"],sections[n]["newLocatorOnly"],sections[n]["explicitReviewHolds"])
             for n in NAMES]==[(264,20,3),(38,20,2)], "Audit baseline changed: review namespaces, missing pages and holds")
    return {
        "kind":"editorial_locators_only_not_import",
        "oem":{"source":SOURCE,"edition":"MM0888 03.2020","sha256":SHA,"pageScheme":"1-based PDF pages, same as printed tables"},
        "stationCatalogueScope":"WABCO RSSplus trailer ABS only; scope and rights not approved for product",
        "sourceNamespaces":sections,
    }


if __name__ == "__main__":
    cli=argparse.ArgumentParser(description=__doc__)
    cli.add_argument("oem_pdf",type=Path)
    cli.add_argument("--write",action="store_true")
    args=cli.parse_args()
    payload=run(args.oem_pdf)
    # Keep one record on a line so an edition diff is useful in review.
    rows={}
    for n,sec in payload["sourceNamespaces"].items():
        token="__rows_"+n+"__"
        rows[token]=sec["rows"]
        sec["rows"]=token
    text=json.dumps(payload,ensure_ascii=False,indent=2)+"\n"
    for token,records in rows.items():
        lines=",\n".join("        "+json.dumps(row,ensure_ascii=False,separators=(",",":")) for row in records)
        text=text.replace(json.dumps(token),"[\n"+lines+"\n      ]")
    for n,sec in payload["sourceNamespaces"].items():
        sec["rows"]=rows[sec["rows"]]
    if args.write:
        DEST.write_text(text)
    else:
        require(DEST.read_text()==text,"Committed locator index is not reproducible")
    print(json.dumps({ns:{k:v for k,v in section.items() if k!="rows"}
                      for ns,section in payload["sourceNamespaces"].items()},ensure_ascii=False))
