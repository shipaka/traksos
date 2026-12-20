"""Synthetic fixtures only: recorded detail audit, never vehicle exchanges."""
import csv
from pathlib import Path
import tempfile
import unittest

from autocom_recorded_detail_evidence import detail_audit,summarize,private_csv
from test_autocom_clear_recorded_index import observations,PROFILES,OPEN,READ,CLEAR,CLOSE,BEFORE,AFTER,ACK

DETAIL="*608_83_AA_F2_17_01_02"
DETAIL_ACK="*87 1 1 2 3 0 0 0 0 0 0"
START=[(OPEN,"*2"),(READ,BEFORE)]


def audit(seq):
    return detail_audit(observations(seq),PROFILES)


def with_source(events):
    return [{"capture":"fixture","capture_sha256":"a"*64,**e} for e in events]


class DetailEvidenceTest(unittest.TestCase):
    def test_confirmed_detail_retains_exact_list_and_scope(self):
        e=audit(START+[(DETAIL,DETAIL_ACK)])[0]
        self.assertTrue(e["detail_confirmed"])
        self.assertEqual(e["list"],{"tx":3,"rx":4})
        self.assertEqual(e["opening"],{"tx":1,"rx":2})
        self.assertEqual(e["recorded_profile"],"FIXTURE")
        self.assertIsNone(e["oem_full_profile_key"])
        self.assertFalse(e["live_authorization"])

    def test_forms_and_repeated_pairs(self):
        seq=START+[(DETAIL,DETAIL_ACK),("*608_80_AA_F2_03_17_01_02",DETAIL_ACK),
             ("*608_08_80_AA_F2_03_17_01_02",DETAIL_ACK),(DETAIL,DETAIL_ACK)]
        r=summarize(with_source(audit(seq)))
        self.assertEqual(r["confirmed_detail_pairs"],4)
        self.assertEqual(r["distinct_confirmed_detail_requests"],3)
        self.assertEqual(r["request_forms"],{"short":2,"explicit-length":1,"prefixed-explicit-length":1})
        self.assertNotIn(DETAIL,str(r))

    def test_erase_links_only_for_independent_exact_parent_lists(self):
        seq=START+[(DETAIL,DETAIL_ACK),(CLEAR,ACK),(READ,BEFORE),(DETAIL,DETAIL_ACK),(CLOSE,"*1")]
        e=audit(seq)
        self.assertEqual([x["erase_list_relations"] for x in e],[
            [{"relation":"before","erase":{"tx":7,"rx":8}}],
            [{"relation":"after","erase":{"tx":7,"rx":8}}]])
        self.assertEqual(summarize(with_source(e))["confirmed_by_erase_list_relation"],{"before":1,"after":1})

    def test_clear_no_new_list_no_confirmation(self):
        e=audit(START+[(CLEAR,ACK),(DETAIL,DETAIL_ACK)])[0]
        self.assertEqual(e["response_state"],"NO_VERIFIED_LIST")
        self.assertFalse(e["detail_confirmed"])

    def test_bad_reply_does_not_promote_later_detail(self):
        for reply,reason in (("*255","INTERMEDIATE_UNCONFIRMED"),("*!","ADAPTER_REJECTION"),
            ("*87 1 1 2","UNCONFIRMED_REPLY_SHAPE"),("*87 1 1 3 3 0 0 0 0 0 0","ECHO_MISMATCH"),
            ("*87 1 1 2 4 0 0 0 0 0 0","LIST_STATUS_MISMATCH")):
            with self.subTest(reply=reply):
                e=audit(START+[(DETAIL,reply),(DETAIL,DETAIL_ACK)])
                self.assertEqual(e[0]["response_state"],reason)
                self.assertFalse(e[1]["detail_confirmed"])

    def test_other_code_not_in_list(self):
        e=audit(START+[("*608_83_AA_F2_17_01_03","*87 1 1 3 3 0 0 0 0 0 0")])[0]
        self.assertEqual(e["response_state"],"CODE_NOT_IN_LIST")

    def test_reset_idle_new_open_and_unknown_end_list(self):
        for mid in ((OPEN,"*2"),(CLOSE,"*1"),("*203","*0 2400"),("*ABC","*2"),(READ,"*!"),
                    ("*608_83_AB_F2_21_03_FF","*97 3 0")):
            with self.subTest(mid=mid):
                self.assertFalse(audit(START+[mid,(DETAIL,DETAIL_ACK)])[0]["detail_confirmed"])

    def test_matching_parameter_echo_preserves_list(self):
        e=audit(START+[("*608_83_AA_F2_21_03_FF","*97 3 0"),(DETAIL,DETAIL_ACK)])[0]
        self.assertTrue(e["detail_confirmed"])

    def test_bad_parameter_echo_invalidates_list(self):
        e=audit(START+[("*608_83_AA_F2_21_03_FF","*97 4 0"),(DETAIL,DETAIL_ACK)])[0]
        self.assertFalse(e["detail_confirmed"])

    def test_cross_device_and_orphan_do_not_borrow_scope(self):
        pairs=observations(START)+[(2,5,6,DETAIL,DETAIL_ACK),(1,None,7,None,"*!"),(1,8,9,DETAIL,DETAIL_ACK)]
        self.assertFalse(any(e["detail_confirmed"] for e in detail_audit(pairs,PROFILES)))

    def test_unsupported_request_form_never_confirmed(self):
        e=audit(START+[("*608_84_AA_F2_17_01_02_FF",DETAIL_ACK)])[0]
        self.assertEqual(e["response_state"],"UNRECOGNIZED_DETAIL_FORM")

    def test_duplicate_list_id_rejected(self):
        profiles={READ:{**PROFILES[READ],"observed_counts":(2,)}}
        e=detail_audit(observations([(OPEN,"*2"),(READ,"*88 2 1 2 3 1 2 3"),(DETAIL,DETAIL_ACK)]),profiles)[0]
        self.assertFalse(e["detail_confirmed"])

    def test_private_export_and_duplicate_source(self):
        events=with_source(audit(START+[(DETAIL,DETAIL_ACK)]))
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"details.csv"
            private_csv(p,events)
            with p.open(encoding="utf-8-sig",newline="") as f:
                row=next(csv.DictReader(f,delimiter=";"))
            self.assertEqual(row["request"],DETAIL)
            self.assertEqual(row["evidence_scope"],"OBSERVED_DETAIL_ONLY_NOT_REPLAY")
            self.assertEqual(row["live_authorization"],"False")
            with self.assertRaises(FileExistsError):private_csv(p,events)
        with self.assertRaises(ValueError):summarize(events+events)

if __name__=="__main__":
    unittest.main()
