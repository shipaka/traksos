"""Generate editorial navigation and optionally compare code/page to the source PDF."""
import argparse
from collections import Counter, defaultdict
from hashlib import sha256
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
REL = "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/WabcoAbsCReference.kt"
SRC = HERE.parents[2] / REL
PDF_SHA = "50f1b069c448e7abbafafae357c763ae0620ff94ac74aba078d6c49d26efb0cc"
PREFIX = {"1": "6S/6M", "2": "4S/4M", "4": "6S/4M"}
NO_FAULT = {"1-0-0", "2-0-0", "4-0-0"}
TOKEN = r"(?<![\w-])([124]-[0-9]{1,2}-[0-9]{1,2})(?![\w-])"
NODES = ["power", "wheel-speed", "abs-valve", "atc", "engine-link", "engine-brake", "source-conflict"]

def node(d):
    if 'противоречит' in d: return "source-conflict"
    if 'ATC' in d or 'пробуксовка' in d: return "atc"
    if 'J1922' in d: return "engine-link"
    if 'моторного тормоза' in d: return "engine-brake"
    if 'клапан abs' in d.lower(): return "abs-valve"
    if 'реле питания' in d.lower() or 'контакт' in d.lower(): return "power"
    if 'колесо' in d.lower() or 'третья ось' in d.lower(): return "wheel-speed"
    raise ValueError(f"Unclassified archive entry: {d}")

def project(text):
    groups=defaultdict(list)
    counts=Counter()
    for page,raw in re.findall(r'rows\(([1-4]),"""(.*?)"""\)', text, re.S):
        for line in raw.strip().splitlines():
            keys,desc=line.split("|",1)
            for key in keys.split():
                prefix=key.split('-')[0]
                if not re.fullmatch(TOKEN,key) or key in NO_FAULT:
                    raise ValueError("Invalid archive key")
                counts[key]+=1
                groups[(prefix,node(desc),int(page))].append(key)
    if not groups or any(count!=1 for count in counts.values()):
        raise ValueError("Missing or repeated key")
    return {
        "publication": "blocked",
        "scope": {"family":"WABCO North America ABS C","vehicles":"truck / tractor / bus","format":"TP94157 three-group blink",
                  "rawDtc":False,"applicability":"unconfirmed"},
        "archive": REL,
        "sourcePdfSha256": PDF_SHA,
        "configurations": [{"prefix":p,"layout":layout, "nodes":[{"system":n,"page":page,"keys":groups[(p,n,page)]}
            for n in NODES for page in range(1,5) if (p,n,page) in groups]} for p,layout in PREFIX.items()],
        "sourceOnlyNoFault": sorted(NO_FAULT),
    }

def check_pages(index,pdf):
    if sha256(pdf.read_bytes()).hexdigest()!=PDF_SHA:
        raise ValueError("Not the checked PDF; inspect the edition separately")
    pages=subprocess.check_output(["pdftotext","-layout",str(pdf),"-"],text=True).split("\f")
    if len([p for p in pages if p.strip()])!=4:
        raise ValueError("Expected four PDF pages")
    for page in range(1,5):
        expected={k for c in index["configurations"] for n in c["nodes"] if n["page"]==page for k in n["keys"]}
        actual=set(re.findall(TOKEN,pages[page-1]))
        holds=NO_FAULT if page==1 else set()
        if actual!=expected|holds:
            raise ValueError(f"Page {page}: absent {expected-actual}, extra {actual-expected-holds}")
        print(f"page {page}: {len(expected)} archive code/page matches ({len(holds)} separate no-fault entries)")

def main():
    parser=argparse.ArgumentParser()
    parser.add_argument("--check",action="store_true")
    parser.add_argument("--pdf", type=Path)
    args=parser.parse_args()
    index=project(SRC.read_text())
    if args.pdf: check_pages(index,args.pdf)
    rendered=json.dumps(index,ensure_ascii=False,indent=2)+"\n"
    dest=HERE/"index.json"
    if args.check:
        if dest.read_text()!=rendered: raise SystemExit("Index does not match the archive")
    else:
        dest.write_text(rendered)

if __name__=="__main__":
    main()
