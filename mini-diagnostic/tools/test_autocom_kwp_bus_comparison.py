import unittest
from autocom_kwp_bus_comparison import compare_kwp

class AutocomKwpBusComparisonTest(unittest.TestCase):
    def check(self, reply, pdu, request="*608_18_00_FF_00", bus_request=b"\x18\x00\xff\x00"):
        r=compare_kwp(request,reply,bus_request,pdu)
        self.assertFalse(r["ecu_read_verified"])
        self.assertFalse(r["no_faults_verified"])
        self.assertFalse(r["vehicle_io"])
        self.assertFalse(r["raw_payload_exported"])
        return r

    def test_synthetic_nonzero_width(self):
        r=self.check("*88 2 1 2 3 4 5 6",bytes([88,2,1,2,3,4,5,6]))
        self.assertEqual(r["state"],"MATCHED_NONZERO_CANDIDATE")
        self.assertEqual(r["equal_record_width_candidate"],3)

    def test_variable_width_is_not_guessed(self):
        r=self.check("*88 2 1 2 3 4 5",bytes([88,2,1,2,3,4,5]))
        self.assertIsNone(r["equal_record_width_candidate"])
        self.assertEqual(r["candidate_count"],2)

    def test_zero_and_trailing(self):
        self.assertEqual(self.check("*88 0",b"\x58\x00")["state"],"MATCHED_ZERO_CANDIDATE")
        self.assertEqual(self.check("*88 0 1",b"\x58\x00\x01")["state"],"ZERO_WITH_TRAILING_DATA")

    def test_request_or_reply_mismatch(self):
        self.assertEqual(self.check("*88 0",b"\x58\x00",bus_request=b"\x18\x02\xff\x00")["state"],"REQUEST_BYTES_DIFFER")
        self.assertEqual(self.check("*88 0",b"\x58\x01")["state"],"REPLY_BYTES_DIFFER")

    def test_negative_and_pending(self):
        self.assertEqual(self.check("*127 24 120",b"\x7f\x18\x78")["state"],"MATCHED_PENDING_CANDIDATE")
        self.assertEqual(self.check("*127 24 17",b"\x7f\x18\x11")["state"],"MATCHED_NEGATIVE_CANDIDATE")
        self.assertEqual(self.check("*127 25 120",b"\x7f\x19\x78")["state"],"INVALID_NEGATIVE_CANDIDATE")

    def test_bad_or_unrelated(self):
        for reply,pdu,state in [
            ("*88 256",b"\x58","INVALID_REPLY"),
            ("*88 0\r",b"\x58\x00","INVALID_REPLY"),
            ("*97 116 0",b"\x61\x74\x00","UNEXPECTED_SERVICE"),
            ("*88 1",b"\x58\x01","COUNT_WITHOUT_RECORDS"),
            ("*88 0",b"","INVALID_BUS_PDU")]:
            self.assertEqual(self.check(reply,pdu)["state"],state)

if __name__=="__main__":
    unittest.main()
