"""Synthetic source fixtures only, no CAN interface or replay."""
import io
import unittest

from audit_j1939_recorded_operations import audit, parse

REQ = "(1.000) can0 18EA0027#CCFE00\n"
ACK = "(1.050) can0 18E8FF00#00FFFFFF27CCFE00\n"


def review(*lines, **kwargs):
    return audit(io.BytesIO("".join(lines).encode("ascii")), "candump", **kwargs)


class OperationAuditTests(unittest.TestCase):
    def assert_no_authorization(self, data):
        for key in ("controller_identity_verified", "read_response_verified", "clear_verified",
                    "profile_binding_allowed", "live_read_allowed", "live_clear_allowed"):
            self.assertIs(data[key], False)

    def test_international_width(self):
        stamp, bus, ident, ext, data = parse(b"1580842613.402866,t0CF00203CC0000FFF00219FF\r\n", "international")
        self.assertEqual(stamp, 1580842613402866000)
        self.assertEqual(ident, 0x0CF00203)
        self.assertEqual(bus, "undeclared-single-source")
        self.assertTrue(ext)
        self.assertEqual(len(data), 8)

    def test_positive_candidate(self):
        data = review(REQ, ACK)
        op = data["clear_request_candidates"][0]
        self.assertEqual((op["request_ref"], op["ack_ref"]), (1, 2))
        self.assertEqual(op["state"], "POSITIVE_ACK_CANDIDATE")
        self.assert_no_authorization(data)

    def test_nonpositive_ack(self):
        for status in ("01", "02", "03"):
            with self.subTest(status=status):
                data = review(REQ, ACK.replace("#00", "#"+status))
                self.assertEqual(data["clear_request_candidates"][0]["state"], "NONPOSITIVE_ACK_CANDIDATE")
                self.assert_no_authorization(data)

    def test_no_association_wrong_tester_pgn_source_bus(self):
        for ack in (ACK.replace("27CC", "28CC"), ACK.replace("CCFE", "D3FE"),
                    ACK.replace("FF00#", "FF01#"), ACK.replace("can0", "can1"),
                    ACK.replace("E8FF", "E827"), ACK.replace("00FFFFFF", "0000FFFF")):
            with self.subTest(ack=ack):
                self.assertEqual(review(REQ, ack)["clear_request_candidates"][0]["state"], "NO_MATCHED_ACK")

    def test_global_clear(self):
        data = review(REQ.replace("EA00", "EAFF"), ACK)
        self.assertEqual(data["clear_request_candidates"][0]["state"], "GLOBAL_REQUEST_NO_ASSOCIATION")

    def test_global_overlap(self):
        data = review(REQ, REQ.replace("1.000", "1.020").replace("EA00", "EAFF"), ACK)
        self.assertEqual([x["state"] for x in data["clear_request_candidates"]],
                         ["OVERLAPPING_GLOBAL_REQUEST", "GLOBAL_REQUEST_NO_ASSOCIATION"])

    def test_duplicate_requests(self):
        data = review(REQ, REQ.replace("1.000", "1.010"), ACK)
        self.assertEqual([x["state"] for x in data["clear_request_candidates"]], ["OVERLAPPING_REQUESTS"]*2)

    def test_other_tester_independent(self):
        data = review(REQ, REQ.replace("1.000", "1.010").replace("0027#", "0028#"), ACK)
        self.assertEqual([x["state"] for x in data["clear_request_candidates"]],
                         ["POSITIVE_ACK_CANDIDATE", "NO_MATCHED_ACK"])

    def test_late_and_unmatched(self):
        data = review(REQ, ACK.replace("1.050", "3.000"))
        self.assertEqual(data["clear_request_candidates"][0]["state"], "NO_MATCHED_ACK")
        data = review(ACK)
        self.assertEqual(data["clear_request_candidates"], [])
        self.assertEqual(data["clear_ack_frames"][0]["count"], 1)

    def test_address_claim_interruption(self):
        data = review(REQ, "(1.010) can0 18EEFF00#0000000000000000\n", ACK)
        self.assertEqual(data["clear_request_candidates"][0]["state"], "ADDRESS_CLAIM_INTERRUPTION")

    def test_read_and_tp_remain_observations(self):
        data = review("(1.000) can0 18EA0027#CBFE00\n",
                      "(1.010) can0 18FECB00#000000000000FFFF\n",
                      "(1.020) can0 18ECFF00#200C0002FFCAFE00\n")
        self.assertEqual(data["diagnostic_requests"][0]["operation"], "DM2")
        self.assertEqual(data["diagnostic_messages"][0]["shape"], "direct_frame")
        self.assertEqual(data["tp_announcements"][0]["operation"], "DM1")
        self.assert_no_authorization(data)

    def test_width_and_pgn_excluded(self):
        data = review("(1.000) can0 7E8#035902FF\n",
                      "(1.001) can0 19FECA00#000000000000FFFF\n")
        self.assertEqual(data["diagnostic_messages"], [])
        self.assertEqual(data["pgn_counts"][0]["pgn"], "1FECA")

    def test_malformed_and_order(self):
        for lines in (("(1.000) can0 800#00\n",), ("(1.000) can0 18FECA00#0\n",),
                      ("(2.000) can0 18FECA00#00\n", REQ), ("x"*130,), ()):
            with self.subTest(lines=lines):
                with self.assertRaises(ValueError):
                    review(*lines)

    def test_direct_clear_pgn_is_not_request(self):
        data = review("(1.000) can0 18FECC00#\n")
        self.assertEqual(data["clear_request_candidates"], [])
        self.assertEqual(data["diagnostic_messages"][0]["shape"], "direct_pgn_not_request")

    def test_identity_change_and_missing_source_are_never_validated(self):
        self.assert_no_authorization(review(REQ, ACK))
        self.assertEqual(review(REQ.replace("0027#", "0000#"))["clear_request_candidates"][0]["state"], "INVALID_PEER")


if __name__ == "__main__":
    unittest.main()
