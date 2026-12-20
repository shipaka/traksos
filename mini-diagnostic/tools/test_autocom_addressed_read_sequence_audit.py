import unittest

from autocom_addressed_read_sequence_audit import audit, adapter_status, summary

# Synthetic parser fixtures, never sent to any device.
OPEN="*644_07_81_AA_F2_3E"
READ="*608_84_AA_F2_18_02_FF_FF"
CLOSE="*607_81_AA_F2_82"
STATUS="*203"
OTHER="*608_83_AA_F2_22_FF_FF"
CLEAR="*608_83_AA_F2_14_FF_FF"
PROFILE={READ:{"profile":"FIXTURE","width":3,"observed_counts":(0,1)}}
BEFORE=(STATUS,"*0 2300")
BUSY=(STATUS,"*1 2300")
START=(OPEN,"*2")
LIST=(READ,"*88 1 1 2 3")
END=(CLOSE,"*1")


def obs(seq):
    return [(1,2*i+1,2*i+2,cmd,reply) for i,(cmd,reply) in enumerate(seq)]


def full():
    return [BEFORE,START,BUSY,LIST,END]


class FirstReadAuditTest(unittest.TestCase):
    def one(self, seq):
        return audit(obs(seq),PROFILE)[0]

    def test_confirmed_shape_and_immediate_close(self):
        e=self.one(full())
        self.assertTrue(e["matches_open_busy_first_list_shape"])
        self.assertTrue(e["immediate_idle_before_open"])
        self.assertTrue(e["same_scope_immediate_close"])
        self.assertEqual(e["first_read_count"],1)
        self.assertFalse(e["ignition_verified"])
        self.assertFalse(e["live_authorization"])
        self.assertNotIn(READ,str(e))

    def test_busy_without_read_not_ecu_evidence(self):
        self.assertEqual(audit(obs([BEFORE,START,BUSY,END]),PROFILE),[])

    def test_pre_addressed_blocks_simple_shape(self):
        e=self.one([BEFORE,START,(OTHER,"*1"),BUSY,LIST,END])
        self.assertEqual(e["pre_read_other_addressed_requests"],1)
        self.assertFalse(e["matches_open_busy_first_list_shape"])
        self.assertTrue(e["exact_read_profile"])

    def test_observed_clear_not_simple_shape(self):
        e=self.one([BEFORE,START,(CLEAR,"*84 255 255"),LIST,END])
        self.assertTrue(e["pre_read_has_clear"])
        self.assertFalse(e["matches_open_busy_first_list_shape"])

    def test_idle_status_not_busy(self):
        e=self.one([BEFORE,START,BEFORE,LIST,END])
        self.assertEqual(e["status_before_first_read"],"idle")
        self.assertFalse(e["matches_open_busy_first_list_shape"])

    def test_close_after_other_not_immediate(self):
        e=self.one([BEFORE,START,BUSY,LIST,(OTHER,"*1"),END])
        self.assertTrue(e["close_confirmed"])
        self.assertFalse(e["same_scope_immediate_close"])
        self.assertEqual(e["after_read_intervening_pairs"],1)

    def test_orphan_after_read_invalidates_close(self):
        rows=obs(full()[:-1])+[(1,None,9,None,"*!"),(1,10,11,CLOSE,"*1")]
        e=audit(rows,PROFILE)[0]
        self.assertTrue(e["exact_read_profile"])
        self.assertFalse(e["close_confirmed"])
        self.assertEqual(e["end_reason"],"unassociated_response")

    def test_invalid_status_breaks_scope(self):
        for reply in ("*3 2300","*1 0","*1 6001","*!","*1 2300 trailing"):
            self.assertIsNone(adapter_status(STATUS,reply))
            self.assertEqual(audit(obs([BEFORE,START,(STATUS,reply),LIST,END]),PROFILE),[])

    def test_unknown_first_list_not_promoted_by_later_match(self):
        alt="*608_80_AA_F2_04_18_02_FF_FF"
        e=self.one([BEFORE,START,BUSY,(alt,"*88 0"),LIST,END])
        self.assertFalse(e["exact_read_profile"])
        self.assertIsNone(e["profile"])
        self.assertEqual(summary([e],PROFILE)["unknown_first_lists"],1)

    def test_zero_count_valid_and_not_vehicle_wide(self):
        e=self.one([BEFORE,START,BUSY,(READ,"*88 0"),END])
        self.assertEqual(e["first_read_count"],0)
        self.assertTrue(e["exact_read_profile"])
        self.assertFalse(e["live_authorization"])

    def test_close_wrong_shape(self):
        for close in ("*607_80_AA_F2_01_82","*607_81_BB_F2_82"):
            e=self.one(full()[:-1]+[(close,"*1")])
            self.assertFalse(e["close_confirmed"])

    def test_extra_open_argument_and_status_gap(self):
        e=self.one([BEFORE,("*644_07_80_AA_F2_02_3E_01","*2"),BUSY,LIST,
                    ("*607_80_AA_F2_01_82","*1")])
        self.assertEqual(e["opening_nonpadding_arguments"],1)
        self.assertTrue(e["close_confirmed"])

    def test_line_completion_measurements(self):
        ms={i:i/1000 for i in range(1,11)}
        e=audit(obs(full()),PROFILE,ms)[0]
        self.assertEqual(e["open_ack_to_read_tx_ms"],3.)
        self.assertEqual(e["open_ack_to_status_tx_ms"],1.)
        self.assertEqual(e["status_ack_to_read_tx_ms"],1.)
        self.assertEqual(e["read_tx_to_response_completion_ms"],1.)
        ms[7]=0
        with self.assertRaises(ValueError):
            audit(obs(full()),PROFILE,ms)

    def test_profile_inventory_includes_unobserved(self):
        self.assertEqual(summary([],PROFILE)["by_profile"]["FIXTURE"]["exact_first_reads"],0)

    def test_target_change_breaks_context(self):
        self.assertEqual(audit(obs([BEFORE,START,BUSY,
            (OTHER.replace("_AA_","_BB_"),"*1"),LIST,END]),PROFILE),[])


if __name__=="__main__":
    unittest.main()
