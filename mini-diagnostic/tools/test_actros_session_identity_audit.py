import json
import unittest

from actros_session_identity_audit import audit


# Synthetic peers and data only; never transmitted.
def row(request, reply, index, epoch=1):
    return {"usb": [1, 2, epoch], "tx_end": index*3+1, "rx_end": index*3+2,
            "time_us": index*100, "duration_us": 10, "request": request, "reply": reply}


def run(*pairs):
    return audit({"exchanges": [row(*pair[:2], index, *pair[2:])
                                 for index, pair in enumerate(pairs)]})


START = ("*644_07_81_11_22_3E", "*2")
IDENT = ("*608_82_11_22_21_03", "*97 3 19 29")
DTC = ("*608_82_11_22_18_00", "*88 0")
CLEAR = ("*608_81_11_22_14", "*84")
CLOSE = ("*607_81_11_22_82", "*1")
OTHER = ("*608_83_11_22_22_AB_CD", "*98 171 205 20")


class SessionTest(unittest.TestCase):
    def test_candidate_before_dtc(self):
        r = run(START, IDENT, DTC, CLOSE)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 1)
        self.assertFalse(r["identity_verified"])
        self.assertFalse(r["candidate_reusable_after_audit"])
        self.assertFalse(r["live_use"])

    def test_late_candidate_does_not_rewrite_history(self):
        r = run(START, DTC, CLEAR, IDENT, DTC, CLOSE)
        self.assertEqual(r["identity_pattern_echoes"], 1)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)
        self.assertEqual(r["clear_first_preceded_by_candidate"], 0)

    def test_new_start_same_peer_resets(self):
        r = run(START, IDENT, START, DTC, CLOSE)
        self.assertEqual(r["end_reasons"], {"new_start": 1, "close_marker": 1})
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_close_then_reopen_same_peer_resets(self):
        r = run(START, IDENT, CLOSE, START, DTC, CLOSE)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_usb_epoch_boundary_requires_new_start(self):
        r = run(START, IDENT, (*DTC, 2), (*START, 2), (*DTC, 2))
        self.assertEqual(r["usb_epoch_changes"], 1)
        self.assertEqual(r["unassociated_addressed_pairs"], 1)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_failed_or_wrong_echo_invalidates(self):
        for reply in ("*!", "*97 4 19", "*97 3", "*127 33 49", "*97 3 256"):
            with self.subTest(reply=reply):
                r = run(START, IDENT, (IDENT[0], reply), DTC)
                self.assertEqual(r["identity_unconfirmed"], 1)
                self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_unconfirmed_start_does_not_count_echo(self):
        r = run((START[0], "*!"), IDENT, DTC)
        self.assertEqual(r["start_markers"], 0)
        self.assertEqual(r["identity_pattern_echoes"], 0)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_conflict_blocks_candidate_even_if_repeat_returns_original(self):
        r = run(START, IDENT, (IDENT[0], "*97 3 21"), IDENT, DTC)
        self.assertEqual(r["sessions_with_conflicts"], 1)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_parameter_not_candidate(self):
        r = run(START, OTHER, DTC)
        self.assertEqual(r["other_data_echoes"], 1)
        self.assertEqual(r["dtc_first_preceded_by_candidate"], 0)

    def test_peer_mismatch_invalidates(self):
        r = run(START, IDENT, ("*608_82_12_22_18_00", "*88 0"), DTC)
        self.assertEqual(r["peer_mismatches"], 1)
        self.assertEqual(r["unassociated_addressed_pairs"], 1)
        self.assertEqual(r["dtc_sessions"], 0)

    def test_bad_addressed_length_invalidates(self):
        r = run(START, IDENT, ("*608_83_11_22_21_03", "*97 3 19"), DTC)
        self.assertEqual(r["invalid_addressed_pairs"], 1)
        self.assertEqual(r["unassociated_addressed_pairs"], 1)

    def test_unknown_operation_invalidates(self):
        r = run(START, IDENT, ("*ABC", "*1"), DTC)
        self.assertEqual(r["end_reasons"], {"unknown_operation": 1})
        self.assertEqual(r["unassociated_addressed_pairs"], 1)

    def test_unconfirmed_close_does_not_preserve_scope(self):
        r = run(START, IDENT, (CLOSE[0], "*!"), DTC)
        self.assertEqual(r["end_reasons"], {"unconfirmed_close": 1})
        self.assertEqual(r["unassociated_addressed_pairs"], 1)

    def test_agreement_is_not_global_identifier(self):
        r = run(START, IDENT, CLOSE, START, IDENT, CLOSE)
        self.assertEqual(r["repeated_scope_agreement"], 1)
        self.assertFalse(r["identity_verified"])
        self.assertFalse(r["route_verified"])
        self.assertNotIn(IDENT[1], json.dumps(r))

    def test_cross_peer_disagreement_does_not_identify_either(self):
        r = run(START, IDENT, CLOSE,
                ("*644_07_81_12_22_3E", "*2"),
                ("*608_82_12_22_21_03", "*97 3 55"),
                ("*607_81_12_22_82", "*1"))
        self.assertEqual(r["selectors_with_multiple_requested_peers"], 1)
        self.assertEqual(r["selectors_with_disjoint_peer_values"], 1)
        self.assertFalse(r["identity_verified"])

    def test_epoch_excluded_from_comparison(self):
        r = run(START, IDENT, CLOSE, (*START, 2), (*IDENT, 2), (*CLOSE, 2))
        self.assertEqual(r["same_scope_groups"], 2)
        self.assertEqual(r["repeated_scope_groups"], 0)

    def test_reject_overlaps_and_bad_epoch(self):
        a,b = row(*START, 0), row(*IDENT, 1)
        for changes in ({"tx_end": 2}, {"time_us": -1}, {"usb": [1,2,"1"]},
                        {"rx_end": 3}, {"request": "*a\r"}):
            with self.subTest(changes=changes):
                with self.assertRaises(ValueError):
                    audit({"exchanges": [a, dict(b, **changes)]})


if __name__ == "__main__":
    unittest.main()
