from pathlib import Path
import hashlib
import json
import re
import subprocess
from collections import Counter
from xml.etree import ElementTree

root = Path(__file__).resolve().parents[3]
here = Path(__file__).resolve().parent
expected = [
  [
    "docs/editorial/webasto-stc-format-20261212/README.md",
    "56a3d6b2977bab28c6d26496dbe778f8a94c3509",
    1260
  ],
  [
    "docs/editorial/webasto-stc-format-20261212/index.json",
    "bb2ba7370c124318e15c2fde6eeebf4e09a1a586",
    1260
  ],
  [
    "docs/editorial/webasto-stc-format-20261212/source-map.svg",
    "5d870babd28f47770fca8fa98a7885fa7184e21a",
    1260
  ],
  [
    "docs/editorial/eberspacher-routing-20261212/README.md",
    "90fab0c05d23572cf42843b704e1bc5007aa503c",
    1245
  ],
  [
    "docs/editorial/eberspacher-routing-20261212/lookup-map.svg",
    "627e71eb5be3b089f186a43e4a37a46ee9978923",
    1245
  ],
  [
    "docs/editorial/eberspacher-routing-20261212/lookup.mjs",
    "ac5423d8c89447e11685604f5950b3c8a39e436f",
    1245
  ],
  [
    "docs/editorial/eberspacher-routing-20261212/matrix.json",
    "3d160da2aa8e57209d10d2be07e91958c05739d4",
    1245
  ],
  [
    "docs/editorial/eberspacher-routing-20261212/verify.mjs",
    "4168be6feba5533edaaeabc0f1124b8210c90cb9",
    1245
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/README.md",
    "567b53fea95d5d321b91db86eb6e35165bb5f5d2",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/index.tsv",
    "0bda78b09947dc1b04c6636f0405025dd4a654fc",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/lookup.svg",
    "04b02984c1cee223cb11a36e8be4af600eabc4e4",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/tp7-comparison.tsv",
    "3f71ea5aee55c74664cec4fccdcbea629866bad9",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/variants.tsv",
    "d2fc2962652b5db8ddee8e19514b2f50a766cfc0",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-cl-tp7-2020/verify.mjs",
    "0d52449e7c0bf377992ad98c32463728cbaf9cd9",
    1242
  ],
  [
    "docs/editorial/hydronic-s3-editions-2019-2020/README.md",
    "900e5398dd8427bf490157ff8ac4f2d1dba3191d",
    1238
  ],
  [
    "docs/editorial/hydronic-s3-editions-2019-2020/index.tsv",
    "41e92338ab2e594be7fe9a602a6676b6ba6d3233",
    1238
  ],
  [
    "docs/editorial/hydronic-s3-editions-2019-2020/lookup.svg",
    "dcbc7059f3c60e55b616b8abbc79042f88c397f2",
    1238
  ],
  [
    "docs/editorial/hydronic-s3-editions-2019-2020/variants.tsv",
    "00542d75b9b79bf92b8974642ec365cd142b8a08",
    1238
  ],
  [
    "docs/editorial/hydronic-s3-editions-2019-2020/verify.mjs",
    "6733ccae5e08dc801313029bdee56c7def14e43d",
    1238
  ],
  [
    "docs/research/airtronic2-can-lin-20261211/README.md",
    "9936bd7fbc0834675a0ba53f03d8a439d2efdf57",
    1112
  ],
  [
    "docs/research/airtronic2-can-lin-20261211/index.json",
    "9562164fae9d2d186ecb0e6daf09ad5541d9d0cb",
    1112
  ],
  [
    "docs/research/airtronic2-can-lin-20261211/map.svg",
    "b1a1b8c343b5db25eeec93cb524e72c9d271eeb8",
    1112
  ],
  [
    "docs/research/airtronic2-can-lin-20261211/validate.py",
    "66a2bf7c3fd28731deefa25016db5f4d43b996ae",
    1112
  ],
  [
    "docs/research/thermo-king-na-alarms-20261211/README.md",
    "94c976a497723b8f89c0fefd50ba0aa292b71571",
    1108
  ],
  [
    "docs/research/thermo-king-na-alarms-20261211/index.json",
    "b17793b1975ef4226b1b6d2b4a3db48a27716105",
    1108
  ],
  [
    "docs/research/thermo-king-na-alarms-20261211/map.svg",
    "91da83924fbb04170f9daa30c4529501f427abd7",
    1108
  ],
  [
    "docs/research/thermo-king-na-alarms-20261211/validate.py",
    "b5c470582fb653be9a67e1f5dc897d07c9416370",
    1108
  ]
]
assert len(expected) == len({p for p, _, _ in expected}) == 27
assert len({n for _, _, n in expected}) == 6

def blob(raw):
    return hashlib.sha1(f"blob {len(raw)}".encode()+b"\x00"+raw).hexdigest()

def pick(n, tail):
    return next(root / p for p, _, key in expected if key == n and p.endswith(tail))

for path, sha, _ in expected:
    payload = (root / path).read_bytes()
    assert blob(payload) == sha, path
    if path.endswith(".svg"):
        assert ElementTree.fromstring(payload).tag == "{http://www.w3.org/2000/svg}svg", path
assert ElementTree.parse(here / "routing.svg").getroot().get("viewBox") == "0 0 320 370"
for n in (1245,1242,1238):
    subprocess.run(["node", str(pick(n, "verify.mjs"))], cwd=root, check=True)

a=json.loads((here / "routes.json").read_text())
raw=(root / a["source"]).read_bytes()
assert a["sourceBlob"]==blob(raw)
source=json.loads(raw)
assert not a["publishable"] and a["status"]=="editorial_review_only"
assert source["runtime"] is False and source["edition"]==a["edition"]
assert [(x["printed"],x["section"],x["pdfPage"]) for x in a["routes"]] == [(x["printed"],x["section"],x["pdfPage"]) for x in source["rows"]]
assert len(a["routes"])==115
idx={(x["section"],x["printed"].upper()):x for x in a["routes"]}
assert len(idx)==115 and all(x["status"]=="no_vehicle_applicability" for x in idx.values())
assert set(x["section"] for x in a["routes"])==set(a["coveredSections"]) < set(a["sections"])
assert set(a["sections"])-set(a["coveredSections"])=={"precedent-600-yanmar"}

def lookup(family, edition, section, code):
    if family!="thermo-king-na" or edition!=a["edition"] or section not in a["sections"] or not isinstance(code,str):
        return None
    code=code.strip()
    if not re.fullmatch(r"(?:[A-Za-z0-9-]+|\([0-9]+\))",code,flags=re.ASCII):
        return None
    return idx.get((section,code.upper()))

for (section,code),row in idx.items():
    assert lookup("thermo-king-na",a["edition"],section," "+code.lower()+" ")==row
    for other in set(a["sections"])-{section}:
        assert lookup("thermo-king-na",a["edition"],other,code) is None
for family,edition,section,code in [
    ("webasto",a["edition"],"general","02"),
    ("thermo-king-na","другая редакция","general","02"),
    ("thermo-king-na",a["edition"],None,"02"),
    ("thermo-king-na",a["edition"],"general",2),
    ("thermo-king-na",a["edition"],"general","2"),
    ("thermo-king-na",a["edition"],"general","０２"),
    ("thermo-king-na",a["edition"],"general","-C-")]:
    assert lookup(family,edition,section,code) is None
webasto=json.loads(pick(1260,"index.json").read_text())
air=json.loads(pick(1112,"index.json").read_text())
assert webasto["status"]=="review_only_no_import" and webasto["holds"]
assert air["runtime"] is False and air["status"]=="review-only"
print("PASS: 27 exact source files, 115 exact pointers, " + str(dict(Counter(s for s,_ in idx))) + ", no cross-family guess.")
