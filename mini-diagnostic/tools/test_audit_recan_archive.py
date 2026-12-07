import io
import tarfile
import tempfile
import unittest
from pathlib import Path
from audit_recan_archive import audit, inspect_archive

class RecanAuditTest(unittest.TestCase):
    def test_standard_and_extended_shapes(self):
        r=audit(["1.0,can0,1A2,1,00000001\n",
                 "1.1,can0,7E8,1,00000000\n",
                 "1.2,can1,18FECA00,1,00000000\n"])
        self.assertEqual(r["valid"],3)
        self.assertEqual(r["identifier_widths"],{"11_bit_shape":2,"29_bit_shape":1})
        self.assertEqual(r["pgn_shape_counts"],{"0FECA":1})
        self.assertEqual(r["unique_bus_ids"],3)
        self.assertFalse(r["host_commands_recovered"])
    def test_bad_rows(self):
        r=audit(["1.0,can0,800,1,00000000\n","1.1,can0,123,2,00000000\n","1.2,can0,20000000,0,\n"])
        self.assertEqual(r["invalid"],3)
    def test_timestamp_backwards(self):
        r=audit(["2.0,can0,123,0,\n","1.0,can0,123,0,\n"])
        self.assertEqual(r["backwards"],1)
        self.assertIsNone(r["duration_s"])
    def test_archive_shape(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"raw.tar.gz"
            for name in ("raw.csv","../raw.csv"):
                with tarfile.open(p,"w:gz") as t:
                    data=b"1.0,can0,123,1,00000000\n"
                    m=tarfile.TarInfo(name);m.size=len(data)
                    t.addfile(m,io.BytesIO(data))
                if name=="raw.csv":
                    self.assertEqual(inspect_archive(p)["valid"],1)
                else:
                    with self.assertRaises(ValueError):inspect_archive(p)
if __name__=="__main__":
    unittest.main()
