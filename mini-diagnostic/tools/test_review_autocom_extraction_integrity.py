import json
import unittest
from io import StringIO
from extract_autocom_ftdi import extract as usb_extract
from extract_autocom_spp import extract as spp_extract
from review_autocom_extraction_integrity import review

class ExtractionIntegrityTest(unittest.TestCase):
    def fixtures(self, suffix=""):
        usb=StringIO()
        raw=StringIO()
        us=usb_extract(["1\t0\t2a3230410d\t\n","2\t1\t\t2a4344502b0d"+suffix+"\n"],usb,raw)
        spp=StringIO()
        host,adapter="00:11:22:33:44:55","00:11:22:33:44:66"
        ss=spp_extract([
            f"2\t0\t20\t20\t1\t1\t{host}\t{adapter}\t2\t5\t2a3230410d\n",
            f"3\t1\t20\t20\t1\t1\t{adapter}\t{host}\t2\t6\t2a4344502b0d\n"],
            spp,host,adapter,1,1,2)
        return usb.getvalue().splitlines(True),us,spp.getvalue().splitlines(True),ss
    def test_real_extractor_outputs_have_consistent_counts(self):
        r=review(*self.fixtures())
        self.assertEqual(r["state"],"COUNTS_CONSISTENT_UNVERIFIED")
        self.assertEqual(r["usb_integrity"]["unaccounted_payload_bytes"],0)
        self.assertEqual(r["spp_integrity"]["frames"],2)
        self.assertFalse(r["ecu_read_verified"])
        self.assertFalse(r["usb_integrity"]["summary_authenticity_proven"])
        self.assertNotIn("*CDP+",json.dumps(r))
    def test_unfinished_binary_data_flagged(self):
        r=review(*self.fixtures("ff"))
        self.assertEqual(r["state"],"LIMITED_ASCII_EVIDENCE")
        self.assertEqual(r["usb_integrity"]["unaccounted_payload_bytes"],1)
        self.assertIn("RX_unfinished_at_capture_end",r["usb_integrity"]["reported_issues"])
    def test_frame_removed_after_extraction(self):
        u,us,s,ss=self.fixtures()
        with self.assertRaises(ValueError):review(u[:1],us,s,ss)
    def test_impossible_byte_count(self):
        u,us,s,ss=self.fixtures();us["bytes"]=1
        with self.assertRaises(ValueError):review(u,us,s,ss)
    def test_swapped_summaries(self):
        u,us,s,ss=self.fixtures()
        with self.assertRaises(ValueError):review(u,ss,s,us)
    def test_false_claim_is_rejected(self):
        u,us,s,ss=self.fixtures();ss["ecu_read_verified"]=True
        with self.assertRaises(ValueError):review(u,us,s,ss)
    def test_unknown_counter_is_rejected(self):
        u,us,s,ss=self.fixtures();us["counts"]["unexpected"]=1
        with self.assertRaises(ValueError):review(u,us,s,ss)
    def test_spp_rows_disagree(self):
        u,us,s,ss=self.fixtures();ss["counts"]["rows"]+=1
        with self.assertRaises(ValueError):review(u,us,s,ss)
    def test_boolean_counter_is_rejected(self):
        u,us,s,ss=self.fixtures();us["counts"]["TX_frames"]=True
        with self.assertRaises(ValueError):review(u,us,s,ss)

if __name__=="__main__":
    unittest.main()
