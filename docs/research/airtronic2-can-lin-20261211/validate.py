"""Rebuild this review-only index from the exact manufacturer documents and Mini archive."""
from pathlib import Path
import re, sys, hashlib, json, subprocess, unittest
from collections import defaultdict

HERE=Path(__file__).resolve().parent
APP=HERE.parents[2]/"mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/HeaterReference.kt"
SOURCES={
 "0B":{"sha256":"6ac1d46f6791b2bd32ee8e44efc578deac7c1c95c49f01ac492c977f21d1c6e1","offset":15,
       "range":[1,5],"date":"10.2019","url":"https://www.butlertechnik.com/downloads/cms/eberspacher-airtronic-s2-m2-p000-fault-code-repair-troubleshooting-manual.pdf"},
 "0D":{"sha256":"c9bdd46ecc0423d0d8706b146b4aa7396df59626de6b9756bb79d599909d16e8","offset":0,
       "range":[16,21],"date":"02.2020","url":"https://eberspacherdirect.com/wp-content/uploads/2020/09/Eberspacher-Airtronic-S2D2L-Manual-Troubleshooting.pdf"},
}
# Codes begin in the left-most table column. Internal prose references are not rows.
ROW=re.compile(r"(?m)^ {0,4}(P000[0-9A-F]{3})(?:[ ]*\((\d{3})\))?(?:[ \t]+|$)")
GROUPS={"10":"outlet-sensor","11":"inlet-sensor","12":"flame-start","13":"external-sensor",
        "14":"air-pressure","20":"fuel-pump","21":"glow-plug","22":"blower","26":"aux-output",
        "30":"controller","31":"power","33":"controller","34":"controller","39":"adr",
        "44":"control-panel"}
OVERRIDES={"P00010A":"thermal-protection","P000114":"thermal-protection","P000115":"thermal-protection",
           "P000116":"thermal-protection","P00011A":"thermal-protection"}
def rows_for(path,edition):
 s=SOURCES[edition]
 if hashlib.sha256(Path(path).read_bytes()).hexdigest()!=s["sha256"]:
    raise ValueError(f"Wrong {edition} source bytes")
 pages=subprocess.check_output(["pdftotext","-layout",path,"-"],text=True).split("\f")
 rows={}
 for n in range(s["range"][0],s["range"][1]+1):
    page=pages[n-1]
    assert "25.2720.95.2682."+edition in page and s["date"] in page
    for m in ROW.finditer(page):
        assert m[1] not in rows,(edition,n,m[1])
        rows[m[1]]={"lin":m[2],"pdfPage":n,"printedPage":n+s["offset"]}
 return rows
def archive():
 text=APP.read_text()
 a=text.split("private val table2=mapOf(",1)[1].split("\n    )",1)[0]
 b=text.split("private val table3=mapOf(",1)[1].split("\n    )",1)[0]
 can=set(re.findall(r'"(P000[0-9A-F]{3})" to ',a))
 lin={code:sorted(re.findall(r'P000[0-9A-F]{3}',label))
      for code,label in re.findall(r'"(\d{3})" to "([^"]+)"',b)}
 return can,lin
def index(b,d):
 B,D=rows_for(b,"0B"),rows_for(d,"0D")
 can,lin=archive()
 assert set(B)==set(D)==can
 rev=defaultdict(list)
 rows=[]
 for key in sorted(can):
    assert B[key]["lin"]==D[key]["lin"]
    alias=B[key]["lin"]
    if alias:rev[alias].append(key)
    rows.append({"can":key,"lin":alias,"node":OVERRIDES.get(key,GROUPS[key[4:6]]),
                 "0B":B[key],"0D":D[key]})
 assert dict(rev)==lin
 return {"status":"review-only","runtime":False,"sources":SOURCES,"can":rows,"linChoices":lin}

if __name__=="__main__":
 b,d=sys.argv[1:3];expected=index(b,d)
 if "--generate" in sys.argv:
    rows=expected.pop("can")
    print(json.dumps(expected,ensure_ascii=False,indent=2)[:-2]+',\n  "can": [\n'
          +",\n".join("    "+json.dumps(row,ensure_ascii=False) for row in rows)+"\n  ]\n}")
    sys.exit(0)

 class References(unittest.TestCase):
    def test_exact_archive(self):
        self.assertEqual(expected,json.loads((HERE/"index.json").read_text()))
        self.assertEqual(len(expected["can"]),59)
        self.assertEqual(len(expected["linChoices"]),48)
        self.assertFalse(expected["runtime"])
    def test_ambiguous_lin_is_not_a_conversion(self):
        self.assertEqual({key:codes for key,codes in expected["linChoices"].items() if len(codes)>1},
                         {"010":["P000310","P000311"],"011":["P000312","P000313"],
                          "090":["P000301","P000302"]})
        self.assertNotIn("10",expected["linChoices"])
    def test_absent_alias_stays_absent(self):
        row=next(r for r in expected["can"] if r["can"]=="P00010A")
        self.assertEqual(row["lin"],"051")
        self.assertIsNone(next(r for r in expected["can"] if r["can"]=="P000122")["lin"])
    def test_locators_move_without_changing_key(self):
        row=next(r for r in expected["can"] if r["can"]=="P000440")
        self.assertEqual((row["0B"]["pdfPage"],row["0B"]["printedPage"],row["0D"]["pdfPage"]),(5,20,21))
        self.assertEqual(row["lin"],"083")
    def test_art_is_local_and_keeps_choices(self):
        src=(HERE/"map.svg").read_text()
        for t in ["P000310","P000311","010","CAN","LIN"]: self.assertIn(t,src)
        self.assertNotIn("href=",src)
 unittest.main(argv=[sys.argv[0]])
