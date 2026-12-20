import unittest

from autocom_precheck_read_bridge_audit import audit, preamble, summary

# Synthetic parser fixtures, not a send plan.
OPEN="*644_07_81_AA_F2_3E"
OPEN2="*644_07_87_AA_F2_3E_FF_FF_FF_FF_FF_FF"
CLOSE="*607_81_AA_F2_82"
CLOSE2="*607_87_AA_F2_82_FF_FF_FF_FF_FF_FF"
ID="*608_87_AA_F2_21_03_FF_FF_FF_FF_FF"
LIST="*608_84_AA_F2_18_02_FF_FF"
PROFILE={LIST:{"profile":"FIXTURE","width":3,"observed_counts":(0,1)}}
IDLE=("*203","*0 2300")
BUSY=("*203","*1 2300")
START=(OPEN,"*2")
IDENT=(ID,"*97 3 1 2 3 4 5")
END=(CLOSE,"*1")
READ=(LIST,"*88 0")


def observations(seq):
    return [(1,2*i+1,2*i+2,cmd,reply) for i,(cmd,reply) in enumerate(seq)]


def metadata():
    return [IDLE,("*20A","*CDP+"),("*200","*123456"),("*201","*3201"),
            ("*60b","*128"),("*60bc","*121"),IDLE,("*200","*123456"),
            ("*201","*3201"),("*60b","*128"),("*60bc","*121")]


def chain(open2=OPEN,close2=CLOSE):
    return metadata()+[START,IDENT,END,IDLE,IDLE,(open2,"*2"),BUSY,READ,(close2,"*1")]


class PrecheckBridgeTest(unittest.TestCase):
    def examine(self,seq):
        return summary(audit(observations(seq),PROFILE))

    def test_exact_chain(self):
        r=self.examine(chain())
        self.assertEqual(r["openings"],2)
        self.assertEqual(r["linked_prechecks"],1)
        self.assertEqual(r["linked_same_exact_opening"],1)
        self.assertEqual(r["linked_with_metadata_preamble"],1)
        self.assertFalse(r["ignition_verified"])
        self.assertFalse(r["live_authorization"])
        self.assertNotIn("*123456",str(r))
        self.assertNotIn(IDENT[1],str(r))

    def test_changed_open_envelope_separate(self):
        r=self.examine(chain(OPEN2,CLOSE2))
        self.assertEqual(r["linked_changed_opening"],1)
        self.assertEqual(r["linked_same_exact_opening"],0)

    def test_requires_exact_two_idle_pairs(self):
        for other in ([],[IDLE],[IDLE,IDLE,IDLE],[IDLE,BUSY],[IDLE,("*203","*0 0")],
                      [IDLE,("*203","*0 6001")],[IDLE,("*201","*3201"),IDLE]):
            seq=metadata()+[START,IDENT,END]+other+[START,BUSY,READ,END]
            with self.subTest(other=other):
                r=self.examine(seq)
                self.assertEqual(r["exact_first_lists"],1)
                self.assertEqual(r["linked_prechecks"],0)

    def test_wrong_device_or_target_not_reused(self):
        seq=chain()
        rows=observations(seq)
        for i in range(len(metadata())+3,len(rows)):
            dev,tx,rx,cmd,reply=rows[i]
            rows[i]=(2,tx,rx,cmd,reply)
        self.assertEqual(summary(audit(rows,PROFILE))["linked_prechecks"],0)
        changed=OPEN.replace("_AA_","_BB_")
        self.assertEqual(self.examine(metadata()+[START,IDENT,END,IDLE,IDLE,
                         (changed,"*2"),READ,END])["linked_prechecks"],0)

    def test_negative_identity_not_precheck(self):
        r=self.examine(metadata()+[START,(ID,"*!"),END,IDLE,IDLE,START,BUSY,READ,END])
        self.assertEqual(r["rejected_identity_windows"],1)
        self.assertEqual(r["rejected_identity_windows_with_close"],1)
        self.assertEqual(r["linked_prechecks"],0)

    def test_ack_not_identity(self):
        r=self.examine(metadata()+[START,END])
        self.assertEqual(r["opening_ack"],1)
        self.assertEqual(r["precheck_echo_and_close"],0)

    def test_wrong_echo_or_count_not_linked(self):
        for reply in ("*97 4 1 2 3 4 5","*97 3 1 2 3 4","*97 3 01 2 3 4 5","*255"):
            r=self.examine(metadata()+[START,(ID,reply),END,IDLE,IDLE,START,BUSY,READ,END])
            self.assertEqual(r["linked_prechecks"],0)

    def test_repeated_identity_must_agree(self):
        for ident,expected in ((IDENT,1),((ID,"*97 3 1 2 3 4 6"),0)):
            r=self.examine(metadata()+[START,IDENT,ident,END,IDLE,IDLE,START,BUSY,READ,END])
            self.assertEqual(r["linked_prechecks"],expected)

    def test_identity_plus_extra_operation_not_short_precheck(self):
        r=self.examine(metadata()+[START,IDENT,("*608_83_AA_F2_22_FF_FF","*1"),
                      END,IDLE,IDLE,START,BUSY,READ,END])
        self.assertEqual(r["linked_prechecks"],0)

    def test_close_header_wrong(self):
        r=self.examine(metadata()+[START,IDENT,(CLOSE2,"*1"),IDLE,IDLE,START,BUSY,READ,END])
        self.assertEqual(r["linked_prechecks"],0)

    def test_orphan_between_close_and_reopen(self):
        seq=observations(chain())
        i=len(metadata())+3
        # Preserve frame chronology while adding an unsolicited line.
        seq=seq[:i]+[(1,None,seq[i-1][2]+1,None,"*!")]+[
            (d,tx+1,rx+1,cmd,reply) for d,tx,rx,cmd,reply in seq[i:]]
        self.assertEqual(summary(audit(seq,PROFILE))["linked_prechecks"],0)

    def test_preamble_diff_is_not_necessary_condition(self):
        bad=metadata()
        bad[7]=("*200","*987654")
        r=self.examine(bad+chain()[len(metadata()):])
        self.assertEqual(r["linked_prechecks"],1)
        self.assertEqual(r["linked_with_metadata_preamble"],0)

    def test_list_without_precheck(self):
        r=self.examine(metadata()+[START,BUSY,READ,END])
        self.assertEqual(r["unlinked_first_list_profiles"],{"FIXTURE":1})

    def test_failed_open_does_not_confirm_list_or_close(self):
        r=self.examine([(OPEN,"*!"),READ,END])
        self.assertEqual(r["opening_ack"],0)
        self.assertEqual(r["exact_first_lists"],0)
        self.assertFalse(r["observations"][0]["close_confirmed"])

    def test_unknown_first_list_not_replaced(self):
        alt="*608_80_AA_F2_04_18_02_FF_FF"
        r=self.examine(metadata()+[START,IDENT,END,IDLE,IDLE,START,BUSY,
                                  (alt,"*88 0"),READ,END])
        self.assertEqual(r["linked_prechecks"],0)
        self.assertEqual(r["exact_first_lists"],0)

    def test_line_completion_gap(self):
        rows=observations(chain())
        stamps={i:i/1000 for i in range(1,2*len(rows)+1)}
        r=summary(audit(rows,PROFILE,stamps))
        p=r["observations"][-1]["linked_precheck"]
        self.assertEqual(p["first_idle_ack_to_second_idle_tx_ms"],1.)

    def test_f186_exact_shape(self):
        ident=("*608_83_AA_F2_22_F1_86","*98 241 134"+" 0"*16)
        r=self.examine(metadata()+[START,ident,END,IDLE,IDLE,START,BUSY,READ,END])
        self.assertEqual(r["linked_prechecks"],1)
        self.assertEqual(r["observations"][0]["first_identity_kind"],"F186")


if __name__=="__main__":
    unittest.main()
