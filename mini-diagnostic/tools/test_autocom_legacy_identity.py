import json
import unittest
from autocom_legacy_identity import j1587,j1939,kwp

def frame(mid,pid,data):
    b=bytes([mid,pid,len(data)])+data
    return b+bytes([-sum(b)%256])

class LegacyIdentityTest(unittest.TestCase):
    def test_j1587_separate_subject_and_sender(self):
        r=j1587(frame(128,243,b"\x81MAKE *M*SERIAL"))
        self.assertEqual(r["state"],"COMPONENT_CANDIDATE")
        self.assertTrue(r["described_mid_differs"])
        self.assertNotIn("SERIAL",json.dumps(r))
        self.assertFalse(r["identity_verified"])

    def test_j1587_software_and_checksum(self):
        b=frame(128,234,b"A*B")
        self.assertEqual(j1587(b)["fields"],2)
        self.assertEqual(j1587(b[:-1]+bytes([b[-1]^1]))["state"],"CHECKSUM_ERROR")
        self.assertEqual(j1587(frame(128,192,b"123"))["state"],"SECTIONED_PARAMETER_UNSUPPORTED")

    def test_j1587_layout_bounds(self):
        self.assertEqual(j1587(frame(128,234,b"A**B"))["state"],"UNSUPPORTED_SOFTWARE_LAYOUT")
        self.assertEqual(j1587(frame(128,243,b"\x80BAD*M*S"))["state"],"UNSUPPORTED_COMPONENT_LAYOUT")
        self.assertEqual(j1587(frame(128,234,b"A"*18))["state"],"INVALID_FRAME")

    def test_j1939_software_count_and_no_padding_guess(self):
        self.assertEqual(j1939(65242,0,b"\x02A*B*")["fields"],2)
        self.assertEqual(j1939(65242,0,b"\x03A*B*")["state"],"FIELD_COUNT_MISMATCH")
        self.assertEqual(j1939(65242,0,b"\x02A*B*\xff")["state"],"UNSUPPORTED_SOFTWARE_LAYOUT")

    def test_j1939_component_and_ecu_are_distinct(self):
        self.assertEqual(j1939(64965,0,b"P*S*L*T*M*")["state"],"ECU_CANDIDATE")
        self.assertEqual(j1939(65259,0,b"M*P*S*U*")["state"],"COMPONENT_CANDIDATE")
        self.assertEqual(j1939(64965,0,b"M*P*S*U*")["state"],"FIELD_COUNT_MISMATCH")
        self.assertEqual(j1939(65259,254,b"M*P*S*U*")["state"],"INVALID_SOURCE")

    def test_kwp_unknown_record_format(self):
        r=kwp(b"\x1a\x80",b"\x5aABC",associated=True)
        self.assertEqual(r["record_bytes"],3)
        self.assertFalse(r["record_format_established"])
        self.assertFalse(r["live_read_allowed"])
        self.assertEqual(kwp(b"\x1a",b"\x5aA")["state"],"UNASSOCIATED")

    def test_kwp_negative_and_unrelated(self):
        for pdu,state in [(b"\x7f\x1a\x78","PENDING_CANDIDATE"),
                          (b"\x7f\x1a\x11","NEGATIVE_CANDIDATE"),
                          (b"\x7f\x22\x11","UNMATCHED_NEGATIVE"),
                          (b"\x62\x01","UNEXPECTED_REPLY")]:
            self.assertEqual(kwp(b"\x1a\x80",pdu,associated=True)["state"],state)

if __name__=="__main__":
    unittest.main()
