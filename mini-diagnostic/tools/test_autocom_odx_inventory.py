import json
from pathlib import Path
import tempfile
import unittest
from xml.parsers import expat
import zipfile
from autocom_odx_inventory import inspect_file, inspect_xml

SAMPLE = b'<ODX><DIAG-LAYER-CONTAINER><ECU-VARIANT><DIAG-SERVICE ID="PRIVATE"><REQUEST/><POS-RESPONSE/></DIAG-SERVICE><DTC/><DTC/><ECU-VARIANT-PATTERN/></ECU-VARIANT></DIAG-LAYER-CONTAINER></ODX>'

class OdxInventoryTest(unittest.TestCase):
    def test_declarations_not_coverage(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"local.odx-d"
            p.write_bytes(SAMPLE)
            r = inspect_file(p)
            self.assertEqual(r["documents"], 1)
            self.assertEqual(r["declarations"]["DTC"], 2)
            self.assertEqual(r["declarations"]["DIAG-SERVICE"], 1)
            self.assertNotIn("PRIVATE", json.dumps(r))
            for k in ("references_resolved","license_verified","cdp_compatibility_verified",
                      "vehicle_io","raw_payload_exported","catalog_imported"):
                self.assertFalse(r[k])

    def test_archive_multiple_documents(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"local.pdx"
            with zipfile.ZipFile(p, "w") as z:
                z.writestr("a.odx-d", SAMPLE)
                z.writestr("b.odx-d", SAMPLE)
                z.writestr("index.xml", "<index/>")
            r = inspect_file(p)
            self.assertEqual(r["documents"], 2)
            self.assertEqual(r["skipped_members"], 1)
            self.assertEqual(r["declarations"]["DTC"], 4)

    def test_namespace_and_dtd(self):
        self.assertEqual(inspect_xml(b'<ODX xmlns="urn:example"><DTC/></ODX>')["DTC"], 1)
        for data in (b'<!DOCTYPE ODX [<!ENTITY x "private">]><ODX>&x;</ODX>',
                     b'<!DOCTYPE ODX SYSTEM "file:///private"><ODX/>',
                     b'<not-odx/>', b'<ODX><DTC></ODX>'):
            with self.assertRaises((ValueError, expat.ExpatError)):
                inspect_xml(data)

    def test_depth_limit(self):
        with self.assertRaises(ValueError):
            inspect_xml(b"<ODX>" + b"<x>"*64 + b"</x>"*64 + b"</ODX>")

    def test_unsafe_archive_and_no_documents(self):
        for names in (["../a.odx-d"], ["a.odx-d","A.odx-d"], ["index.xml"], ["C:/a.odx-d"]):
            with tempfile.TemporaryDirectory() as d:
                p = Path(d)/"local.pdx"
                with zipfile.ZipFile(p,"w") as z:
                    for n in names:
                        z.writestr(n,SAMPLE)
                with self.assertRaises(ValueError):
                    inspect_file(p)

if __name__ == "__main__":
    unittest.main()
