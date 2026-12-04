import json
import unittest

from audit_autocom_ftdi_channels import audit, STREAMS, FIELDS

def row(n=1, captured=100, original=100, payloads=None, flags=None):
    payloads = payloads or {}
    flags = flags or {}
    return "\t".join([str(n), str(captured), str(original)] +
                     [payloads.get(s, "") for s in STREAMS] +
                     [flags.get(i, "") for i in range(1, 5)]) + "\n"

class FtdiChannelAuditTest(unittest.TestCase):
    def test_channels_stay_separate(self):
        r = audit([row(payloads={"A_TX":"2a3230410d"}),
                   row(2,payloads={"B_RX":"2a4344502b0d"})])
        self.assertEqual(r["streams"]["A_TX"]["bytes"],5)
        self.assertEqual(r["streams"]["B_RX"]["bytes"],6)
        self.assertTrue(r["channel_a_only_extraction_excludes_observed_payload"])
        self.assertFalse(r["ecu_read_verified"])

    def test_binary_bytes_and_multi_field(self):
        r = audit([row(payloads={"A_RX":"2a:00:ff:0d","D_RX":"01,02"})])
        self.assertEqual(r["streams"]["A_RX"]["non_ascii_or_control_bytes"],2)
        self.assertEqual(r["streams"]["A_RX"]["cr_bytes"],1)
        self.assertEqual(r["counts"]["multiple_payload_fields"],1)
        self.assertTrue(r["ascii_only_extraction_may_exclude_bytes"])

    def test_truncation_and_status_without_payload(self):
        r = audit([row(captured=60,original=100,payloads={"A_RX":"2a"},flags={1:"0,1",2:"1"}),
                   row(2,flags={3:"1",4:"0"})])
        self.assertEqual(r["counts"]["truncated_packets"],1)
        self.assertEqual(r["streams"]["A_RX"]["truncated_packets"],1)
        self.assertEqual(r["counts"]["without_payload_fields"],1)
        self.assertEqual(r["line_status"],{"receive_overflow_packets":1,"parity_error_packets":1,"framing_error_packets":1})

    def test_counts_only_no_private_payload(self):
        r = audit([row(payloads={"A_RX":b"*PRIVATE123\r".hex()})])
        serialized = json.dumps(r)
        self.assertNotIn("PRIVATE",serialized)
        self.assertFalse(r["raw_payload_exported"])
        self.assertFalse(r["complete_session_proven"])
        self.assertFalse(r["ascii_only_extraction_may_exclude_bytes"])
        self.assertFalse(r["channel_a_only_extraction_excludes_observed_payload"])

    def test_bad_rows(self):
        for rows in ([],["1\t2"],[row(2),row(1)],[row(captured=101)],
                     [row(payloads={"A_RX":"zz"})],[row(flags={1:"yes"})]):
            with self.assertRaises(ValueError):
                audit(rows)

if __name__ == "__main__":
    unittest.main()
