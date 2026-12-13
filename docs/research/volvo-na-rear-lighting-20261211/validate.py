"""Verify reference locators and independently recorded labels against exact Volvo PDFs."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import sys
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
doc = json.loads((ROOT/"cards.json").read_text())
old,new = doc["cards"]

def pdf_pages(card,file):
    raw=Path(file).read_bytes()
    if not raw.startswith(b"%PDF-") or hashlib.sha256(raw).hexdigest()!=card["sha256"]:
        raise ValueError("Wrong source bytes or compressed HTTP response; use the uncompressed official PDF")
    return subprocess.check_output(["pdftotext","-layout",file,"-"],text=True).split("\f")

if __name__=="__main__":
    pold,pnew = pdf_pages(old,sys.argv[1]),pdf_pages(new,sys.argv[2])
    class ReviewTests(unittest.TestCase):
        def test_editions_and_page_counts(self):
            self.assertEqual(len(pold),187)
            self.assertEqual(len(pnew),113)
            self.assertIn("USA156700655",pold[19])
            self.assertIn("Date 7.2021",pold[20])
            self.assertIn("USA183485344",pnew[22])
            self.assertIn("Date 10.2024",pnew[75])

        def test_named_end_of_frame_connectors(self):
            self.assertIn("Connectors located at the end of frame",pold[old["locationPage"]-1])
            txt=pold[old["contactsPage"]-1]
            abc=(r"\b1\s+Black\s+Trailer Marker",r"\b2\s+Brown\s+Trailer Tail",
                 r"\b3\s+Red\s+Stop",r"\bA\s+Yellow\s+LH Turn",r"\bB\s+Green\s+RH Turn",
                 r"\bC\s+Blue\s+Auxiliary",r"\bA\s+White\s+Ground")
            for regex in abc:
                self.assertRegex(txt,regex)
            self.assertEqual([(pin,col) for rows in old["contactBranches"].values() for pin,col,_ in rows],
                             [("1","Black"),("2","Brown"),("3","Red"),("A","Yellow"),
                              ("B","Green"),("C","Blue"),("A","White")])
            self.assertIn("sepa-\n rate STOP and TURN",pold[old["locationPage"]-1])

        def test_vnl_contact_mapping_not_another_standard(self):
            labels=["Ground","Position light, side marker","Left turn","Brake lights",
                    "Right turn","Tail lights, license plate","Auxiliary ABS power"]
            txt=pnew[new["contactsPage"]-1]
            self.assertIn("nector near the BOC",txt)
            self.assertEqual(list(new["contactBranches"]),["J560 as numbered on page 23"])
            actual=new["contactBranches"]["J560 as numbered on page 23"]
            self.assertEqual([row[0] for row in actual],list("1234567"))
            self.assertTrue(all(row[1] is None for row in actual))
            for pin,label in enumerate(labels,1):
                self.assertRegex(txt,rf"(?m)^\s*{pin}\s+{re.escape(label)}\s*$")
            self.assertNotIn("Назад"," ".join(row[2] for row in actual))

        def test_module_and_new_voltage_are_scoped(self):
            m=pnew[new["modulePage"]-1]
            x=pnew[new["identifiersPage"]-1]
            self.assertRegex(m,r"12 V trailer light.*24 V truck")
            self.assertRegex(m,r"TBIOM\s+is inside the power box")
            self.assertRegex(x,r"\bA269\s+TBIOM")
            self.assertRegex(x,r"\bX46\s+Trailer connector")
            self.assertEqual((new["sourceVoltageV"],new["lightingVoltageV"]),(24,12))

        def test_no_invented_fuses_or_export(self):
            self.assertFalse(doc["runtime"])
            self.assertEqual(doc["status"],"review-only")
            for c in doc["cards"]:
                self.assertIsNone(c["fuseId"])
                xml=ET.parse(ROOT/c["illustration"]).getroot()
                self.assertEqual(xml.get("role"),"img")
                self.assertNotIn("href=",ET.tostring(xml,encoding="unicode"))

    unittest.main(argv=[sys.argv[0]])
