import csv
import gzip
import json
import os
from pathlib import Path
import shutil
import sqlite3
import subprocess
import tempfile
import unittest
from prepare_authorized_import import (CSV_FIELDS, MAX_BYTES, MAX_ROWS, prepare,
    file_sha, sha256, number_key, Record, write_outputs, json_text, valid_row)

HEADER=CSV_FIELDS+("vehicle_scope","source_locator")
def item(article,brand="SYNTHETIC",name="SYNTHETIC TEST ONLY",scope="truck",category="electric",locator="Synthetic fixture; no real source"):
    return [brand,article,name,category,"",scope,locator]

def fixture_db(root):
    root.mkdir(); specs={}
    for label,sql in [
      ("index","create table items(brand text,article text,number text); insert into items values('KNOWN','F123456','F123456'); create table comparison13(brand text,article text,number text); insert into comparison13 values('KNOWN','F234567','F234567');"),
      ("reserve","create table makes(id integer,make text,scope text); insert into makes values(1,'KNOWN','commercial_directory'); create table directory(make_id integer,number text); insert into directory values(1,'F345678');"),
    ]:
        con=sqlite3.connect(":memory:"); con.executescript(sql); data=con.serialize(); con.close()
        (root/f"{label}.0.gzpart").write_bytes(gzip.compress(data,mtime=0))
        specs[label]={"count":1,"size":len(data),"sha":sha256(data)}
    (root/"manifest.json").write_text(json_text(specs),encoding="utf-8")
    (root/"diagnostic-references.json").write_text(json_text({"version":1,"scope":"civilian-trailer-diagnostic-exact-reference-only","entries":[{"brand":"KNOWN","article":"F456789"}]}),encoding="utf-8")
    return root

def write_source(path,rows):
    with path.open("w",encoding="utf-8",newline="") as f: csv.writer(f).writerows([HEADER,*rows])
    return path

def grant_file(path,source,**overrides):
    grant={"sourceId":"SYNTHETIC TEST","sourceNote":"Synthetic fixture only; not inventory",
           "rightsConfirmed":True,"rightsBasis":"Generated solely for local automated tests",
           "rightsEvidence":"Synthetic data; no rights claims for actual products",
           "scope":"civilian-trucks-trailers","purpose":"reference-review-only","inputSha256":file_sha(source)}
    grant.update(overrides); path.write_text(json_text(grant),encoding="utf-8");return path

class AuthorizedImport(unittest.TestCase):
    def test_strict_scope_conflicts_exact_duplicates_and_known_layers(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp); shop=fixture_db(root/"shop")
            rows=[
              item("F123456",brand="KNOWN"), item("F234567",brand="KNOWN"),
              item("F345678",brand="OTHER"), item("F456789",brand="KNOWN"),
              item("F678901"),item("F678901"),item("F789012"),item("F789012",brand="OTHER"),
              item("F890123"),item("F-890123"),item("F901234",scope="bus"),item("F901234"),
              item("F912345",name="Деталь для автобусов и грузовиков"),
              item("F923456",scope="truck",category="trailer_ebs"),item("F934567",category="traksos"),
              item("F945678",name="=1+1"),item("A1234567890123456",name="VIN-like"),
              item("F956789",name="\tФонарь"),item("000123456",scope="trailer",category="trailer_lights"),
            ]
            src=write_source(root/"input.csv",rows); grant=grant_file(root/"grant.json",src)
            result=prepare(src,grant,shop,root/"out")
            self.assertEqual(result["status"],"unpublished-preflight-only")
            self.assertEqual(result["published"],0)
            self.assertEqual(result["acceptedCandidateNumbers"],2)
            self.assertEqual(result["collapsedIdenticalRows"],1)
            self.assertEqual(result["heldRows"],16)
            for reason,count in [("cross_brand_number_collision",2),("same_number_conflicting_records",2),
               ("number_also_on_rejected_input_row",1),("existing_archive_or_reserve",1),
               ("existing_snapshot_other_brand",1),("existing_comparison_reference",1),
               ("existing_diagnostic_reference",1)]:
                self.assertEqual(result["holdReasons"][reason],count)
            with (root/"out"/"catalog-0001.csv").open(encoding="utf-8",newline="") as f: accepted=list(csv.DictReader(f))
            self.assertEqual([x["article"] for x in accepted],["000123456","F678901"])
            self.assertEqual(number_key(accepted[0]["article"]),"000123456")
            result2=prepare(src,grant,shop,root/"out2");self.assertEqual(result,result2)
            for path in (root/"out").iterdir(): self.assertEqual(path.read_bytes(),(root/"out2"/path.name).read_bytes())
            with self.assertRaises(ValueError): prepare(src,grant,shop,root/"out")

    def test_explicit_mixed_passenger_labels_are_held(self):
        for label in ("Cars and trucks", "Truck/minibus", "Truck microbuses",
                      "Minivan / truck", "SUV and trucks", "для микроавтобусов и грузовиков",
                      "для минивэнов и грузовиков", "минивен / грузовик"):
            with self.subTest(label=label):
                data=dict(zip(HEADER,item("F998877",name=label)))
                self.assertEqual(valid_row(data),"mixed_or_nonfreight_label")
        data=dict(zip(HEADER,item("F998877",name="Truck circuit carrier")))
        self.assertIsNone(valid_row(data))
        data["searchTerms"]="truck; car"
        self.assertEqual(valid_row(data),"mixed_or_nonfreight_label")

    def test_rights_and_checksum_fail_closed_no_output_directory(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);shop=fixture_db(root/"shop")
            src=write_source(root/"input.csv",[item("T123456")])
            grant=grant_file(root/"grant.json",src,rightsConfirmed=False)
            with self.assertRaises(ValueError): prepare(src,grant,shop,root/"no-rights")
            self.assertFalse((root/"no-rights").exists())
            grant_file(grant,src)
            with src.open("a",encoding="utf-8") as f:f.write("changed")
            with self.assertRaises(ValueError): prepare(src,grant,shop,root/"changed")
            self.assertFalse((root/"changed").exists())
            src=write_source(src,[item("T123456")]);grant_file(grant,src)
            (shop/"index.0.gzpart").write_bytes(gzip.compress(b"not the approved index",mtime=0))
            with self.assertRaises(ValueError): prepare(src,grant,shop,root/"bad-snapshot")
            self.assertFalse((root/"bad-snapshot").exists())

    def test_synthetic_40k_real_parser_roundtrip_no_inventory(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp);shop=fixture_db(root/"shop")
            rows=[item(f"SYN{i:08d}") for i in range(40_000)]
            rows.extend([item("SYN00000000",brand="CONFLICT"),item("SYN00039999")])
            src=write_source(root/"input.csv",rows);grant=grant_file(root/"grant.json",src)
            report=prepare(src,grant,shop,root/"out")
            self.assertEqual(report["sourceRows"],40_002)
            self.assertEqual(report["acceptedCandidateNumbers"],39_999)
            self.assertEqual(report["heldRows"],2)
            self.assertEqual(report["collapsedIdenticalRows"],1)
            self.assertEqual([x["rows"] for x in report["chunks"]],[10_000,10_000,10_000,9_999])
            parser=Path(os.environ.get("TRAKSOS_CATALOG_PARSER",Path(__file__).resolve().parents[2]/"web/src/catalogCsv.ts"))
            if not parser.is_file() or not shutil.which("node"):
                self.skipTest("actual project web parser is unavailable in this isolated environment")
            script=r"""
import { pathToFileURL } from 'node:url';
import { readFileSync } from 'node:fs';
import { strict as assert } from 'node:assert';
const { parseCatalogCsv }=await import(pathToFileURL(process.argv[1]));
const root=process.argv[2]; const report=JSON.parse(readFileSync(root+'/preflight-report.json','utf8'));
const all=new Set();
for(const chunk of report.chunks){
 const csv=readFileSync(root+'/'+chunk.file,'utf8');
 const rows=parseCatalogCsv(csv,{electric:'Электрика'});
 assert.equal(rows.length,chunk.rows);
 for(const row of rows){assert.equal(row.brand,'SYNTHETIC');assert.ok(/^SYN\d{8}$/.test(row.article));assert.ok(!all.has(row.article));all.add(row.article);}
}
assert.equal(all.size,39999); assert.ok(!all.has('SYN00000000'));
console.log('actual browser CSV parser: 39,999 unique synthetic records, 4 chunks');
"""
            run=subprocess.run(["node","--experimental-strip-types","--input-type=module","-e",script,str(parser.resolve()),str(root/"out")],
               capture_output=True,text=True,check=True)
            print(run.stdout.strip())
            self.assertTrue(all(c["bytes"]<=MAX_BYTES and c["rows"]<=MAX_ROWS for c in report["chunks"]))

    def test_utf8_byte_cap_binds_before_row_cap(self):
        with tempfile.TemporaryDirectory() as temp:
            root=Path(temp)
            rows=[Record(i+2,"SYNTHETIC",f"SYN{i:08d}","ж"*120,"electric","ш"*400,"truck","Synthetic") for i in range(5_000)]
            grant={"sourceId":"SYNTHETIC","sourceNote":"Synthetic only"}
            report=write_outputs(root/"out",rows,[],[],len(rows),grant,"0"*64,{},"1"*64)
            self.assertGreater(len(report["chunks"]),1)
            self.assertTrue(all(c["bytes"]<=MAX_BYTES and c["rows"]<=MAX_ROWS for c in report["chunks"]))
            for c in report["chunks"]:
                p=root/"out"/c["file"]
                self.assertEqual(p.stat().st_size,c["bytes"])
                self.assertEqual(file_sha(p),c["sha256"])

if __name__=="__main__":unittest.main()
