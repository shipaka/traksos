"""Synthetic offline fixtures, not a recording or a supported ECU profile."""
import copy
import unittest

from autocom_iso11992_session_evidence import review

ROUTE = dict(bus="capture-lane", request_can_id=0x1CCE1122,
             response_can_id=0x1CCE2211, request_ae=17, response_ae=93)
COUNT = ("19074008", "5907FF030001")
LIST = ("19084008", "5908FF400312345608")
ZERO = [("19074008", "5907FF030000"), ("19084008", "5908FF")]
CLEAR = ("14FFFFFF", "54")
DETAIL = ("1909123456", "5909FF400312345608")


def segment(*pairs):
    events = []
    for tx, rx in pairs:
        for direction, pdu in (("request", tx), ("response", rx)):
            if pdu is None:
                continue
            n = len(events)+1
            events.append(dict(ref=n, ms=n*20, bus=ROUTE["bus"],
                               extended=True, complete=True, pdu=pdu,
                               can_id=ROUTE[direction+"_can_id"], ae=ROUTE[direction+"_ae"]))
    return dict(schema=1, session_id="synthetic", route=copy.deepcopy(ROUTE), events=events)


class SessionTests(unittest.TestCase):
    def assert_rejected(self, doc, reason):
        data = review(doc)
        self.assertEqual(data["state"], "REJECTED_SEGMENT")
        self.assertEqual(data["reason"], reason)
        for key in ("reads", "clears", "details", "exchanges"):
            self.assertEqual(data[key], [])

    def assert_no_authorization(self, data):
        for key in ("route_verified", "transport_verified", "ecu_read_verified",
                    "no_faults_verified", "ecu_clear_verified", "live_read_allowed",
                    "live_clear_allowed", "profile_binding_allowed"):
            self.assertIs(data[key], False)

    def test_matched_read_and_detail(self):
        data = review(segment(COUNT, LIST, DETAIL, DETAIL))
        self.assertEqual(data["reads"][0]["count"], 1)
        self.assertEqual(data["reads"][0]["exchange_refs"], [1, 2, 3, 4])
        self.assertEqual([d["state"] for d in data["details"]], ["DETAIL_MATCHES_LIST_CANDIDATE"]*2)
        self.assert_no_authorization(data)

    def test_empty_filter_is_not_no_faults(self):
        data = review(segment(*ZERO))
        self.assertEqual(data["reads"][0]["state"], "FILTERED_ZERO_CANDIDATE")
        self.assert_no_authorization(data)

    def test_ack_and_filtered_before_after(self):
        data = review(segment(COUNT, LIST, CLEAR, *ZERO))
        clear = data["clears"][0]
        self.assertEqual(clear["state"], "FILTERED_BEFORE_AFTER_CANDIDATE")
        self.assertEqual((clear["before_count"], clear["after_count"]), (1, 0))
        self.assertTrue(clear["after_filter_empty"])
        self.assertTrue(clear["count_decreased"])
        self.assert_no_authorization(data)

    def test_remaining_fault_candidate(self):
        clear = review(segment(COUNT, LIST, CLEAR, COUNT, LIST))["clears"][0]
        self.assertEqual(clear["state"], "FILTERED_BEFORE_AFTER_CANDIDATE")
        self.assertFalse(clear["after_filter_empty"])
        self.assertFalse(clear["count_decreased"])

    def test_ack_only(self):
        for pairs in ([CLEAR], [CLEAR, *ZERO], [COUNT, LIST, CLEAR],
                      [COUNT, LIST, ("14000001", "54"), *ZERO],
                      [COUNT, LIST, CLEAR, ("19072008", "5907FF030000"),
                       ("19082008", "5908FF")],
                      [COUNT, LIST, CLEAR, ("19074008", "59070F030000"),
                       ("19084008", "59080F")]):
            with self.subTest(pairs=pairs):
                data = review(segment(*pairs))
                self.assertEqual(data["clears"][0]["state"], "CLEAR_ACK_ONLY")
                self.assert_no_authorization(data)

    def test_rejected_clear_and_incomplete(self):
        data = review(segment(COUNT, LIST, ("14FFFFFF", "7F1431")))
        self.assertEqual(data["clears"][0]["state"], "NEGATIVE")
        data = review(segment(COUNT, LIST, ("14FFFFFF", None)))
        self.assertEqual(data["clears"][0]["state"], "INCOMPLETE")
        self.assertFalse(data["session_complete"])

    def test_pending_matches_only_final(self):
        doc = segment(COUNT, LIST)
        response = copy.deepcopy(doc["events"][1])
        response["pdu"] = "7F1978"
        doc["events"].insert(1, response)
        for n, event in enumerate(doc["events"], 1):
            event.update(ref=n, ms=20*n)
        data = review(doc)
        self.assertEqual(data["exchanges"][0]["pending_refs"], [2])
        self.assertEqual(data["reads"][0]["exchange_refs"], [1, 3, 4, 5])
        self.assert_no_authorization(data)

    def test_pending_only(self):
        data = review(segment(("19074008", "7F1978")))
        self.assertFalse(data["session_complete"])
        self.assertEqual(data["exchanges"][0]["state"], "INCOMPLETE")

    def test_route_ambiguity_fails_closed(self):
        for key, value, reason in [
            ("ae", 12, "PEER_OR_AE_MISMATCH"), ("can_id", 0x1CCE2233, "PEER_OR_AE_MISMATCH"),
            ("bus", "other", "BUS_OR_COMPLETENESS"), ("extended", False, "BUS_OR_COMPLETENESS"),
            ("complete", False, "BUS_OR_COMPLETENESS"), ("pdu", "59 08", "INVALID_PDU_OR_ADDRESS"),
            ("ref", 1, "ORDER_OR_TIME"), ("ms", 0, "ORDER_OR_TIME"),
            ("ms", 6000, "GAP_OUTSIDE_REVIEW_WINDOW")]:
            with self.subTest(key=key):
                doc = segment(COUNT, LIST, CLEAR)
                doc["events"][1][key] = value
                self.assert_rejected(doc, reason)

    def test_nonreciprocal_route(self):
        doc = segment(COUNT, LIST)
        doc["route"]["response_can_id"] = 0x1CCE2212
        self.assert_rejected(doc, "NONRECIPROCAL_ADDRESS")

    def test_unknown_or_interleaved_exchange(self):
        self.assert_rejected(segment(("1902FF", "5902FF")), "UNSUPPORTED_REQUEST")
        self.assert_rejected(segment((COUNT[0], None), LIST), "INTERLEAVED_OR_UNANSWERED_REQUEST")
        doc = segment(COUNT, LIST)
        doc["events"].pop(0)
        self.assert_rejected(doc, "ORPHAN_REPLY")
        self.assert_rejected(segment((COUNT[0], "7F1478")), "UNMATCHED_REPLY")
        self.assert_rejected(segment(("14FFFFFF", "5400")), "UNMATCHED_REPLY")

    def test_bound_applies_to_total_pending(self):
        doc = segment(COUNT)
        pending = copy.deepcopy(doc["events"][1])
        pending.update(pdu="7F1978", ms=4000)
        doc["events"].insert(1, pending)
        doc["events"][2].update(ms=8000, ref=3)
        self.assert_rejected(doc, "REPLY_OUTSIDE_REVIEW_WINDOW")

    def test_bad_count_list(self):
        for a, b, state in [
            (COUNT, ("19082008", LIST[1]), "FILTER_MISMATCH"),
            (("19074008", "5907FF010001"), LIST, "OTHER_DTC_FORMAT"),
            (("19074008", "5907FF030002"), LIST, "COUNT_MISMATCH"),
            (COUNT, ("19084008", "59080F400312345608"), "AVAILABILITY_MISMATCH"),
            (COUNT, ("19084008", "5908FF200312345608"), "RECORD_FILTER_MISMATCH"),
            (COUNT, ("19084008", "5908FF400312345601"), "RECORD_FILTER_MISMATCH"),
            (("19074008", "590700030000"), ("19084008", "590800"), "NO_EFFECTIVE_FILTER"),
            (("19074008", "7F1931"), LIST, "COUNT_OR_LIST_NOT_POSITIVE"),
        ]:
            with self.subTest(state=state):
                self.assertEqual(review(segment(a, b))["reads"][0]["state"], state)

    def test_detail_without_anchor_or_mismatch(self):
        self.assertEqual(review(segment(DETAIL))["details"][0]["state"], "DETAIL_WITHOUT_MATCHED_LIST")
        data = review(segment(COUNT, LIST, ("1909123456", "5909FF400412345608"), DETAIL))
        self.assertEqual([x["state"] for x in data["details"]],
                         ["DETAIL_DIFFERS_FROM_LIST", "DETAIL_WITHOUT_MATCHED_LIST"])
        data = review(segment(COUNT, LIST, ("1909123456", "5909FF")))
        self.assertEqual(data["details"][0]["state"], "DETAIL_NO_RECORD")

    def test_no_raw_pdu_or_profile_in_output(self):
        data = review(segment(COUNT, LIST, CLEAR, *ZERO))
        self.assertNotIn("14FFFFFF", str(data))
        self.assertNotIn("session_id", data)
        self.assert_no_authorization(data)


if __name__ == "__main__":
    unittest.main()
