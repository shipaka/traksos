import json
import unittest
from autocom_driver_log_import import normalize

class DriverImportTest(unittest.TestCase):
    def records(self):
        return [
            dict(kind="meta",serial="private"),
            dict(kind="data",t=0.1,dir="tx",bytes="2A 32 30 31 0D"),
            dict(kind="data",t=0.2,dir="rx",bytes="2A 33 32 30 31 0D"),
            dict(kind="meta_end",errors=0)
        ]
    def check(self,rows,assertion=True):
        return normalize(map(json.dumps,rows),host_cdp_layer=assertion)
    def test_normalize(self):
        report,chunks=self.check(self.records())
        self.assertTrue(report["clean_candidate"])
        self.assertFalse(report["ecu_read_verified"])
        self.assertEqual(chunks[0]["hex"],"2a3230310d")
        self.assertEqual(chunks[1]["direction"],"RX")
        self.assertNotIn("private",repr(report))
    def test_echo_not_promoted(self):
        rows=self.records()
        rows.insert(2,dict(kind="data",t=0.15,dir="eh",bytes="2A 32 30 31 0D"))
        report,chunks=self.check(rows)
        self.assertEqual(len(chunks),2)
        self.assertEqual(report["excluded_echo_records"],1)
        self.assertFalse(report["clean_candidate"])
    def test_missing_provenance(self):
        with self.assertRaises(ValueError): self.check(self.records(),False)
    def test_incomplete_or_trailing_session(self):
        for rows in (self.records()[:-1],self.records()+[dict(kind="meta")]):
            with self.assertRaises(ValueError): self.check(rows)
    def test_invalid_time_and_error(self):
        rows=self.records()
        rows[2]["t"]=0.01
        with self.assertRaises(ValueError): self.check(rows)
        rows=self.records()
        rows[-1]["errors"]=1
        self.assertFalse(self.check(rows)[0]["clean_candidate"])

if __name__=="__main__":
    unittest.main()
