import unittest
from autocom_dtc_observation import observe

class AutocomDtcObservationTest(unittest.TestCase):
    request="*608_18_00_FF_00"

    def test_published_zero_shape_never_proves_no_faults(self):
        r=observe(self.request,"*88 0")
        self.assertEqual(r["state"],"ZERO_COUNT_CANDIDATE")
        self.assertEqual(r["candidate_count"],0)
        self.assertFalse(r["no_faults_verified"])
        self.assertFalse(r["ecu_read_verified"])

    def test_parameter_conflict(self):
        self.assertEqual(observe(self.request,"*97 116 243 204")["state"],"PARAMETER_SID_CONFLICT")

    def test_nonzero_not_decoded(self):
        for frame,state in [("*88 1","NONZERO_WITHOUT_RECORDS"),("*88 1 1 2 3","NONZERO_UNDECODED_CANDIDATE")]:
            r=observe(self.request,frame)
            self.assertEqual(r["state"],state)
            self.assertEqual(r["candidate_count"],1)
            self.assertFalse(r["ecu_read_verified"])

    def test_zero_and_extra_data(self):
        for frame,state in [("*88","MISSING_COUNT_CANDIDATE"),("*88 0 1","ZERO_WITH_TRAILING_DATA"),("*255","UNEXPECTED_PREFIX")]:
            self.assertEqual(observe(self.request,frame)["state"],state)

    def test_negative_candidates(self):
        self.assertEqual(observe(self.request,"*127 24 120")["state"],"NEGATIVE_OR_PENDING_CANDIDATE")
        self.assertEqual(observe(self.request,"*127 25 120")["state"],"UNMATCHED_NEGATIVE_CANDIDATE")

    def test_invalid_or_unrelated(self):
        for frame in ("*88 256","*88 FF","*88  0","*88 0\r","*88 0\n*88 0","*88 -1"):
            self.assertEqual(observe(self.request,frame)["state"],"INVALID_DECIMAL_FRAME")
        self.assertEqual(observe("*608_21_18","*88 0")["state"],"UNSUPPORTED_REQUEST")

if __name__=="__main__":
    unittest.main()
