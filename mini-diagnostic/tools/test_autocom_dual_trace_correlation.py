import unittest
from autocom_dual_trace_correlation import correlate

class DualTraceTest(unittest.TestCase):
    host=[(100,200,"*608_18_00_FF_00","*88 0")]
    bus=[(110,190,bytes.fromhex("18 00 FF 00"),bytes.fromhex("58 00"))]
    def run_review(self,host=None,bus=None,**kwargs):
        config=dict(max_delay_ms=50,same_capture=True,aligned_clock=True)
        config.update(kwargs)
        return correlate(self.host if host is None else host,self.bus if bus is None else bus,**config)
    def test_exact(self):
        r=self.run_review()
        self.assertEqual(r["exact_unique"],1)
        self.assertEqual(r["findings"][0]["state"],"MATCHED_ZERO_CANDIDATE")
        self.assertFalse(r["no_faults_verified"])
        self.assertFalse(r["route_verified"])
    def test_unconfirmed(self):
        self.assertEqual(self.run_review(aligned_clock=False)["state"],"CAPTURE_OR_CLOCK_UNCONFIRMED")
    def test_wrong_payload_and_clock(self):
        self.assertEqual(self.run_review(bus=[(110,190,self.bus[0][2],b"\x58\x01")])["findings"][0]["state"],"NO_EXACT_MATCH")
        self.assertEqual(self.run_review(bus=[(0,90,*self.bus[0][2:])])["findings"][0]["state"],"NO_TIMED_BUS_TRANSACTION")
    def test_repeated_candidate_is_not_chosen(self):
        q,a=self.bus[0][2:]
        r=self.run_review(bus=[(110,125,q,a),(150,190,q,a)],max_delay_ms=100)
        self.assertEqual(r["exact_unique"],0)
        self.assertEqual(r["findings"][0]["state"],"AMBIGUOUS_ASSOCIATION")
    def test_overlap(self):
        self.assertEqual(self.run_review(host=self.host+self.host)["state"],"TIME_ORDER_OR_OVERLAP")

if __name__=="__main__":
    unittest.main()
