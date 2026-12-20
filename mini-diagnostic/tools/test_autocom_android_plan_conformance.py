"""Offline-only synthetic fixtures and checked-in declaration parsing."""
import shutil
import tempfile
import unittest
from pathlib import Path

from autocom_android_plan_conformance import audit, component_matches, extract_plans, SOURCE_NAMES

SRC=Path(__file__).resolve().parents[1]/"app/src/main/java/ru/traksos/minidiagnostic"
OPEN="*644_07_81_AA_F2_3E"
CLOSE="*607_81_AA_F2_82"
PROBE="*608_87_AA_F2_21_03_FF_FF_FF_FF_FF"
LIST="*608_84_AA_F2_18_02_FF_FF"
IDLE=("*203","*0 2300")
BUSY=("*203","*1 2300")
PROBE_OK=(PROBE,"*97 3 1 2 3 4 5")
OPENED=(OPEN,"*2")
CLOSED=(CLOSE,"*1")
READ=(LIST,"*88 1 1 2 3")


def plan(copies=1):
    return {"FIXTURE":{"opening":OPEN,"closing":CLOSE,"preopen":OPEN,"preclose":CLOSE,
                       "query":PROBE,"copies":copies,"f186":False,"request":LIST,
                       "format":{"profile":"FIXTURE","width":3,"observed_counts":(0,1,2)}}}


def sequence(copies=1):
    return [OPENED]+[PROBE_OK]*copies+[CLOSED,IDLE,IDLE,OPENED,BUSY,READ,CLOSED]


def observations(items):
    return [(1,2*i+1 if cmd is not None else None,2*i+2,cmd,reply)
            for i,(cmd,reply) in enumerate(items)]


class PlanConformanceTest(unittest.TestCase):
    def examine(self,items,copies=1):
        return audit(observations(items),plan(copies))

    def test_nine_source_bindings(self):
        actual=extract_plans(SRC)
        self.assertEqual(set(actual),{"MR","GS","BS","GM","FR","INS","EAPU","SUSPENSION","FM"})
        for name in ("SUSPENSION","FM"):
            self.assertTrue(actual[name]["f186"])
        self.assertTrue(actual["EAPU"]["f186"])
        self.assertEqual(actual["EAPU"]["request"],"*608_80_40_F2_04_18_02_FF_FF")
        self.assertEqual(actual["MR"]["copies"],2)
        self.assertNotEqual(actual["BS"]["preopen"],actual["BS"]["opening"])
        self.assertNotEqual(actual["FR"]["preopen"],actual["FR"]["opening"])
        self.assertTrue(actual["GM"]["f186"] and actual["INS"]["f186"])

    def test_source_drift_fails_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)
            for name in SOURCE_NAMES: shutil.copyfile(SRC/name,directory/name)
            p=directory/"AddressedPrecheck.kt"
            p.write_text(p.read_text().replace('val copies:Int=1','val copies:Int=3'))
            with self.assertRaises(ValueError): extract_plans(directory)

    def test_source_cross_profile_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            directory=Path(tmp)
            for name in SOURCE_NAMES: shutil.copyfile(SRC/name,directory/name)
            p=directory/"AddressedFaultRead.kt"
            p.write_text(p.read_text().replace("Mp3Snapshot.MR.init","Mp3Snapshot.BS.init"))
            with self.assertRaises(ValueError): extract_plans(directory)

    def test_components_never_grant_a_list_to_link_only_profiles(self):
        for name in ("SUSPENSION","FM"):
            plans={name:plan()["FIXTURE"]}
            items=observations(sequence())
            parts=component_matches(items,plans)
            self.assertEqual([x["part"] for x in parts],["probe_closed_two_idle"])
            self.assertNotIn(PROBE,str(parts))
            self.assertEqual(audit(items,plans),([],[]))
            for i in range(5):
                self.assertFalse(component_matches(items[:i]+items[i+1:],plans))

    def test_direct_is_not_a_complete_preliminary_session(self):
        partial=observations([OPENED,BUSY,READ])
        self.assertEqual(component_matches(partial,plan())[0]["part"],"direct_through_list")
        self.assertEqual(audit(partial,plan()),([],[]))
        for bad in ([OPENED,IDLE,READ],[OPENED,BUSY,(LIST,"*255")],[OPENED,BUSY,(None,"*!"),READ]):
            self.assertFalse(component_matches(observations(bad),plan()))

    def test_exact_immediate_and_no_payload(self):
        r,rejected=self.examine(sequence())
        self.assertEqual(len(r),1)
        self.assertFalse(rejected)
        self.assertEqual(r[0]["list_close"]["position"],"immediate")
        self.assertNotIn(PROBE,str(r))
        self.assertNotIn(READ[1],str(r))

    def test_exact_later(self):
        seq=sequence()
        seq.insert(-1,BUSY)
        r,_=self.examine(seq)
        self.assertEqual(r[0]["list_close"]["intervening_pairs"],1)
        self.assertEqual(r[0]["list_close"]["position"],"later")

    def test_close_cannot_cross_new_scope_or_orphan(self):
        for extra in (OPENED,(None,"*!"),("*201","*3201"),("*203","*0 2300")):
            seq=sequence()
            seq.insert(-1,extra)
            r,_=self.examine(seq)
            self.assertEqual(r[0]["list_close"]["position"],"unconfirmed")

    def test_close_rejected(self):
        seq=sequence()
        seq[-1]=(CLOSE,"*!")
        r,_=self.examine(seq)
        self.assertEqual(r[0]["list_close"]["position"],"unconfirmed")

    def test_idle_status_and_busy_required(self):
        for pos,bad in ((3,BUSY),(4,("*203","*0 0")),(6,IDLE),(6,("*203","*1 6001"))):
            seq=sequence()
            seq[pos]=bad
            self.assertFalse(self.examine(seq)[0])

    def test_missing_extra_or_orphan_in_precheck(self):
        for changes in (sequence()[:3]+sequence()[4:],sequence()[:4]+[IDLE]+sequence()[4:],
                        sequence()[:4]+[(None,"*!")]+sequence()[4:]):
            self.assertFalse(self.examine(changes)[0])

    def test_repeated_echo_must_match(self):
        seq=sequence(2)
        self.assertEqual(len(self.examine(seq,2)[0]),1)
        seq[2]=(PROBE,"*97 3 1 2 3 4 6")
        self.assertFalse(self.examine(seq,2)[0])

    def test_rejected_precheck_recorded_separately(self):
        seq=[OPENED,(PROBE,"*!"),(PROBE,"*!"),CLOSED]
        r,e=self.examine(seq,2)
        self.assertFalse(r)
        self.assertEqual(e[0]["rejected_copies"],2)
        self.assertTrue(e[0]["observed_close_confirmed"])

    def test_list_parser_additional_restrictions(self):
        for bad in ("*88 1 0 0 2","*88 2 1 2 3 1 2 4","*88 3 1 1 0 2 2 0 3 3 0",
                    "*88 1 01 2 3","*88 1 1 2","*255"):
            seq=sequence()
            seq[-2]=(LIST,bad)
            self.assertFalse(self.examine(seq)[0])

    def test_peer_device_cannot_bridge(self):
        obs=observations(sequence())
        obs[5:]=[(2,*r[1:]) for r in obs[5:]]
        self.assertFalse(audit(obs,plan())[0])


if __name__=="__main__":
    unittest.main()
