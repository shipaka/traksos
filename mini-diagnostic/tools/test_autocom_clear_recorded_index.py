import tempfile
import unittest
from pathlib import Path
from autocom_clear_recorded_index import (
    index, summary, read_profiles, trace_pairs, private_csv, envelope_hash,
)

# Synthetic nonvehicle fixture, only for an offline parser.
OPEN="*644_07_81_AA_F2_3E"
READ="*608_84_AA_F2_18_02_FF_FF"
CLEAR="*608_83_AA_F2_14_FF_FF"
CLOSE="*607_81_AA_F2_82"
PROFILES={READ:{"profile":"FIXTURE","observed_counts":(0,1),"width":3}}
BEFORE="*88 1 1 2 3"
AFTER="*88 0"
ACK="*84 255 255"


def observations(items):
    return [(1,2*i+1,2*i+2,cmd,reply) for i,(cmd,reply) in enumerate(items)]


def full():
    return [(OPEN,"*2"),("*203","*1 2400"),(READ,BEFORE),(CLEAR,ACK),(READ,AFTER),(CLOSE,"*1")]


class RecordedIndexTest(unittest.TestCase):
    def test_exact_profile_and_continuity(self):
        r=index(observations(full()),PROFILES)
        e=r[0]
        self.assertEqual(e["recorded_read_profile"],"FIXTURE")
        self.assertTrue(e["comparable"])
        self.assertEqual((e["before_count"],e["after_count"]),(1,0))
        self.assertTrue(e["close_confirmed"])
        self.assertIsNone(e["oem_full_profile_key"])
        self.assertFalse(e["live_authorization"])
        self.assertEqual(summary(r)["unique_exact_tx"],1)
        self.assertNotIn(CLEAR,str(summary(r)))

    def test_no_before_never_counts_as_zero(self):
        e=index(observations([(OPEN,"*2"),(CLEAR,ACK),(READ,AFTER),(CLOSE,"*1")]),PROFILES)[0]
        self.assertEqual(e["recorded_read_profile"],"FIXTURE")
        self.assertFalse(e["comparable"])
        self.assertIsNone(e["before_count"])

    def test_unqualified_pre_post_never_promoted(self):
        r=index(observations([(OPEN,"*2"),(READ,BEFORE),(CLEAR,ACK),
                              (READ,"*!"),(READ,AFTER),(CLOSE,"*1")]),PROFILES)[0]
        self.assertIsNone(r["recorded_read_profile"])
        self.assertFalse(r["comparable"])

    def test_mismatch_and_new_open_break_context(self):
        for interrupt in ((OPEN,"*2"),("*200","*5"),("*203","*0 2400"),
                          ("*ABC","*2"),("*608_84_BB_F2_18_02_FF_FF",AFTER)):
            seq=full()[:4]+[interrupt]+full()[4:]
            with self.subTest(interrupt=interrupt):
                r=index(observations(seq),PROFILES)[0]
                self.assertIsNone(r["recorded_read_profile"])
                self.assertFalse(r["comparable"])

    def test_orphan_after_read_keeps_comparison_not_close(self):
        seq=observations(full()[:-1])
        seq += [(1,None,11,None,"*!"),(1,12,13,CLOSE,"*1")]
        r=index(seq,PROFILES)[0]
        self.assertTrue(r["comparable"])
        self.assertFalse(r["close_confirmed"])
        self.assertEqual(r["end_reason"],"unassociated_response")

    def test_same_target_different_full_read_no_profile(self):
        altered="*608_80_AA_F2_04_18_02_FF_FF"
        seq=full()[:4]+[(altered,AFTER),(CLOSE,"*1")]
        r=index(observations(seq),PROFILES)[0]
        self.assertIsNone(r["recorded_read_profile"])
        self.assertFalse(r["comparable"])

    def test_other_addressed_request_between_clear_and_read(self):
        seq=full()[:4]+[("*608_83_AA_F2_22_FF_FF","*1")]+full()[4:]
        r=index(observations(seq),PROFILES)[0]
        self.assertEqual(r["other_addressed_requests_before_followup"],1)
        self.assertIsNone(r["recorded_read_profile"])

    def test_width_mismatch(self):
        wrong={READ:{**PROFILES[READ],"width":4}}
        self.assertIsNone(index(observations(full()),wrong)[0]["recorded_read_profile"])

    def test_close_header_mismatch(self):
        seq=full()[:-1]+[("*607_80_AA_F2_01_82","*1")]
        r=index(observations(seq),PROFILES)[0]
        self.assertTrue(r["comparable"])
        self.assertFalse(r["close_confirmed"])

    def test_group_only_masks_target_not_other_bytes(self):
        self.assertEqual(envelope_hash(CLEAR),envelope_hash(CLEAR.replace("_AA_","_BB_")))
        self.assertNotEqual(envelope_hash(CLEAR),envelope_hash("*608_80_AA_F2_03_14_FF_FF"))

    def test_trace_orphan_is_exposed(self):
        rows=[(1,2,1,1.0,OPEN),(1,129,2,1.1,"*2"),(1,129,3,1.2,"*!")]
        self.assertEqual(list(trace_pairs(rows))[-1],(1,None,3,None,"*!"))

    def test_source_profiles_match_actual_repository(self):
        path=Path(__file__).resolve().parents[1]/"app/src/main/java/ru/traksos/minidiagnostic/CdpActrosMp3RecordedReply.java"
        profiles=read_profiles(path)
        self.assertEqual(len(profiles),9)
        self.assertEqual({v["profile"] for v in profiles.values()},
                         {"MR","BS","GS","FR","INS","SUSPENSION","FM","GM","EAPU"})

    def test_private_export_not_overwrite_existing(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"out.csv"
            p.write_text("existing")
            with self.assertRaises(FileExistsError):private_csv(p,[])
            self.assertEqual(p.read_text(),"existing")


if __name__=="__main__":
    unittest.main()
