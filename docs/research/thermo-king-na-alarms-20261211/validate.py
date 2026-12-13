"""Reproduce the review-only Thermo King NA index from one exact original PDF."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent
MINI = HERE.parents[2] / "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/ReeferAlarmReference.kt"
PDF_SHA = "b923d19be8e50f6be305b0c0b396841cfefc68606cbc0faea5e74cdf78e0cdcf"
PDF_SOURCE = ("https://www.thermoking.com/content/dam/thermoking/documents/"
              "technical-literature/TK-40933-Thermo-king-alarm-codes.pdf")
ROW = re.compile(r"^\s*(\(?(?:\d{2,3}|[A-Za-z][A-Za-z0-9]{1,3}|-\s*[Cc]\s*-)\)?)\s{2,}(.*)")

def read(pdf):
    pdf=Path(pdf)
    if hashlib.sha256(pdf.read_bytes()).hexdigest()!=PDF_SHA:
        raise ValueError("Wrong document or revision, re-review instead of ingesting")
    pages=subprocess.check_output(["pdftotext","-layout",str(pdf),"-"],text=True).split("\f")
    if len(pages)!=5 or not all("Rev 15 (Sep 2021)" in p for p in pages[:4]):
        raise ValueError("Unexpected revision layout")
    archive=MINI.read_text(encoding="utf-8").split("private val tk = mapOf(",1)[1].split("\n    )",1)[0]
    archived=re.findall(r'^\s*"([^"]+)" to ',archive,re.M)
    assert len(archived)==len(set(archived))
    rows={}
    all_rows=Counter()
    for n,page in enumerate(pages[:4],1):
        section="general" if n<3 else "precedent-500" if n==3 else "dsr"
        for line in page.splitlines():
            if "PRECEDENT 600 SERIES YANMAR DIAGNOSTIC TROUBLE CODES" in line:
                assert n==3 and section=="precedent-500"
                section="precedent-600-yanmar"
            match=ROW.match(line)
            if not match or match[1] in {"Num","Code"}:
                continue
            printed=match[1]
            code=printed.strip("()").replace(" ","").upper()
            label=re.split(r"\s{2,}",match[2],maxsplit=1)[0].strip()
            all_rows[section]+=1
            if code not in archived:
                continue
            if code in rows:
                raise ValueError(f"{code}: multiple original rows; hold rather than overwrite")
            assert section!="precedent-600-yanmar"
            tags=[tag for tag,pattern in (("zone",r"\(zone\)"),("cr",r"\(cr\)"),
                                           ("das",r"\(das\)")) if re.search(pattern,label,re.I)]
            rows[code]={"key":code,"printed":printed,"section":section,"pdfPage":n,
                        "canCooccurWith84":printed.startswith("("),"explicitMarkers":tags}
    assert set(archived)==set(rows), sorted(set(archived)-set(rows))
    return {"edition":"TK 40933-8-CH Rev 15 (Sep 2021)","authority":"manufacturer, North America",
            "source":PDF_SOURCE,"sha256":PDF_SHA,"status":"review-only","runtime":False,
            "allSourceRowsBySection":dict(all_rows),
            "rows":[rows[k] for k in sorted(rows)]}

if __name__=="__main__":
    index=read(sys.argv[1])
    if "--generate" in sys.argv:
        rows=index.pop("rows")
        header=json.dumps(index,ensure_ascii=False,indent=2)[:-2]
        print(header+',\n  "rows": [\n'+",\n".join("    "+json.dumps(row,ensure_ascii=False) for row in rows)+"\n  ]\n}")
        sys.exit(0)

    class ReviewOnly(unittest.TestCase):
        def test_exact_snapshot(self):
            self.assertEqual(index,json.loads((HERE/"index.json").read_text()))

        def test_sections_and_separation(self):
            counts=Counter(row["section"] for row in index["rows"])
            self.assertEqual(len(index["rows"]),115)
            self.assertEqual(set(counts),{"general","precedent-500","dsr"})
            self.assertEqual({row["key"] for row in index["rows"] if row["section"]=="precedent-500"},
                             {"528","529","538","539","540"})
            self.assertGreater(index["allSourceRowsBySection"]["precedent-600-yanmar"],0)
            self.assertFalse(index["runtime"])

        def test_literal_not_integer(self):
            rows={row["key"]:row for row in index["rows"]}
            self.assertEqual(rows["02"]["printed"],"02")
            self.assertNotIn("2",rows)
            for printed in ["bAt","tP4","-C-","P2E"]:
                self.assertEqual(rows[printed.upper()]["printed"],printed)
                self.assertEqual(rows[printed.upper()]["section"],"dsr")

        def test_scope_and_markers_are_not_actions_or_equivalences(self):
            rows={r["key"]:r for r in index["rows"]}
            self.assertTrue(rows["09"]["canCooccurWith84"])
            self.assertFalse(rows["84"]["canCooccurWith84"])
            self.assertIn("zone",rows["02"]["explicitMarkers"])
            self.assertIn("cr",rows["97"]["explicitMarkers"])
            for held in ["00","88","600","699"]:
                self.assertNotIn(held,rows)
            self.assertTrue(all(set(r)=={"key","printed","section","pdfPage","canCooccurWith84","explicitMarkers"} for r in rows.values()))

        def test_svg_is_local_and_names_three_routes(self):
            art=(HERE/"map.svg").read_text()
            for s in ["Общий индекс","Precedent 500","DSR","Yanmar"]:
                self.assertIn(s,art)
            self.assertNotIn("href=",art)

    unittest.main(argv=[sys.argv[0]])
