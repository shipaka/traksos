import json
import unittest
from autocom_iso11992_observation import inspect_did, inspect_severity

C_TX = bytes.fromhex("1907FF09")
L_TX = bytes.fromhex("1908FF09")
C_RX = bytes.fromhex("5907FF030002")
L_RX = bytes.fromhex("5908FF800212345601800312345609")


class Iso11992ObservationTest(unittest.TestCase):
    def run_pair(self, c=C_RX, l=L_RX, ct=C_TX, lt=L_TX, associated=True):
        r = inspect_severity(ct, c, lt, l, associated=associated)
        self.assertFalse(r["ecu_read_verified"])
        self.assertFalse(r["no_faults_verified"])
        self.assertFalse(r["live_read_allowed"])
        return r

    def test_functional_units_preserved(self):
        r = self.run_pair()
        self.assertEqual(r["state"], "FILTERED_LIST_CANDIDATE")
        self.assertEqual([x["unit_label"] for x in r["records"]], ["ABS", "EBS"])
        self.assertEqual(r["records"][0]["failure_type"], 0x56)
        self.assertEqual(r["records"][1]["dtc"], "123456")

    def test_zero_is_filtered_only(self):
        self.assertEqual(self.run_pair(bytes.fromhex("5907FF030000"), b"\x59\x08\xff")["state"], "FILTERED_ZERO_CANDIDATE")

    def test_wrong_format_and_filters(self):
        self.assertEqual(self.run_pair(bytes.fromhex("5907FF020002"))["state"], "OTHER_DTC_FORMAT")
        self.assertEqual(self.run_pair(lt=bytes.fromhex("1908FF01"))["state"], "FILTER_MISMATCH")
        self.assertEqual(self.run_pair(associated=False)["state"], "UNASSOCIATED")

    def test_length_count_and_availability(self):
        self.assertEqual(self.run_pair(l=L_RX[:-1])["state"], "INVALID_LIST")
        self.assertEqual(self.run_pair(l=L_RX[:9])["state"], "COUNT_MISMATCH")
        self.assertEqual(self.run_pair(l=L_RX[:2]+b"\x7f"+L_RX[3:])["state"], "AVAILABILITY_MISMATCH")
        self.assertEqual(self.run_pair(l=L_RX[:9]+L_RX[3:9])["state"], "DUPLICATE_RECORD")

    def test_negative_and_nonread_request(self):
        self.assertEqual(self.run_pair(c=b"\x7f\x19\x78")["state"], "COUNT_OR_LIST_NEGATIVE")
        self.assertEqual(self.run_pair(ct=b"\x14\xff\xff\xff")["state"], "UNSUPPORTED_REQUEST")

    def test_all_six_dids_and_privacy(self):
        for did in (0xF001, 0xF002, 0xF00F, 0xF18D, 0xF190, 0xF197):
            b = did.to_bytes(2, "big")
            r = inspect_did(b"\x22"+b, b"\x62"+b+b"PRIVATE", associated=True)
            self.assertEqual(r["state"], "DID_RECORD_CANDIDATE")
            self.assertNotIn("PRIVATE", json.dumps(r))
            self.assertFalse(r["record_format_established"])

    def test_did_echo_negative_and_unknown(self):
        tx = bytes.fromhex("22F001")
        for rx,state in [(bytes.fromhex("62F00201"), "DID_ECHO_OR_LENGTH"),
                         (bytes.fromhex("62F001"), "DID_ECHO_OR_LENGTH"),
                         (bytes.fromhex("7F2278"), "PENDING_CANDIDATE"),
                         (bytes.fromhex("7F1931"), "UNMATCHED_NEGATIVE")]:
            self.assertEqual(inspect_did(tx,rx,associated=True)["state"],state)
        self.assertEqual(inspect_did(bytes.fromhex("22F187"), bytes.fromhex("62F18701"), associated=True)["state"], "UNSUPPORTED_DID")


if __name__ == "__main__":
    unittest.main()
