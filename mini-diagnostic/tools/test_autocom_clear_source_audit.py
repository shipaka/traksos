import unittest
from autocom_clear_source_audit import audit, decimal_reply, pairs, symbols

# Synthetic envelopes only. The tool has no transport or command writer.
class ClearSourceAuditTest(unittest.TestCase):
    def row(self, n, command, reply, dev=1):
        return dev, n, n+1, command, reply

    def open(self, n=1, adr="A4", dev=1, reply="*2"):
        return self.row(n, "*644_07_83_"+adr+"_F2_3E_FF_FF", reply, dev)

    def read(self, n, adr="A4", count=0, dev=1, reply=None):
        data = "*88 "+str(count)+(" 1 2 3"*count)
        return self.row(n, "*608_84_"+adr+"_F2_18_02_FF_FF", reply if reply is not None else data, dev)

    def clear(self, n, adr="A4", dev=1, mode="short", reply=None):
        form={"short":"83_"+adr+"_F2_14_FF_FF",
              "long":"87_"+adr+"_F2_14_FF_FF_FF_FF_FF_FF",
              "explicit-length":"80_"+adr+"_F2_03_14_FF_FF"}[mode]
        expected="*84"+(" 255"* (6 if mode=="long" else 2))
        return self.row(n, "*608_"+form, reply if reply is not None else expected, dev)

    def test_all_three_forms_share_service_but_keep_shape(self):
        for mode in ("short","long","explicit-length"):
            r=audit([self.open(),self.read(3,count=2),self.clear(5,mode=mode),self.read(7,count=1)])[0]
            self.assertEqual(r["form"],mode)
            self.assertTrue(r["positive_reply"])
            self.assertEqual(r["count_change"],-1)

    def test_positive_reply_does_not_imply_count_reduction(self):
        r=audit([self.open(),self.read(3,count=1),self.clear(5),self.read(7,count=1)])[0]
        self.assertTrue(r["positive_reply"])
        self.assertEqual(r["count_change"],0)

    def test_reopened_route_does_not_reuse_prior_list(self):
        r=audit([self.open(),self.read(3,count=2),self.open(5),self.clear(7),self.read(9,count=1)])[0]
        self.assertIsNone(r["before"])
        self.assertEqual(r["after"],("18",1))
        self.assertFalse(r["comparable"])

    def test_after_list_not_reused_across_reset(self):
        r=audit([self.open(),self.read(3,count=2),self.clear(5),self.open(7),self.read(9,count=0)])[0]
        self.assertIsNone(r["after"])
        self.assertFalse(r["comparable"])

    def test_other_device_and_target_do_not_supply_evidence(self):
        r=audit([self.open(),self.read(3,count=2),self.open(5,dev=2),self.read(7,dev=2,count=2),
                 self.clear(9,adr="B4"),self.read(11,adr="B4",count=0)])[0]
        self.assertFalse(r["setup_observed"])
        self.assertIsNone(r["before"])
        self.assertIsNone(r["after"])

    def test_bad_ack_or_first_list_never_claim_success(self):
        for ack, after in (("*84 255","*88 0"),("*84 255 255","*!"),("*84 255 255","*88 0 1")):
            r=audit([self.open(),self.read(3,count=2),self.clear(5,reply=ack),self.read(7,reply=after),self.read(9)])[0]
            self.assertFalse(r["comparable"])

    def test_incompatible_list_layout_does_not_compare(self):
        r=audit([self.open(),self.read(3,count=2),self.clear(5),
                 self.row(7,"*609_114_3_87_A4_F2_A1_FF_FF_FF_FF_FF_FF","*2 225")])[0]
        self.assertEqual(r["after"],("A1-114",0))
        self.assertFalse(r["comparable"])

    def test_symbol_names_are_exact_and_do_not_confuse_firmware_erase(self):
        r=symbols(b"MZ\x00Read\x00ErasePages\x00NoClearDTC\x00ConfigSerialPort")
        self.assertEqual(r["transport_names"],["Read","ConfigSerialPort"])
        self.assertEqual(r["flash_names"],["ErasePages"])
        self.assertEqual(r["dtc_names"],[])
        self.assertEqual(symbols(b"MZ\x00ClearDTC\x00")["dtc_names"],["ClearDTC"])

    def test_pairing_rejects_overlap_missing_and_late_reply(self):
        for rows in ([(1,2,1,1,"a"),(1,2,2,2,"b")],
                     [(1,2,1,1,"a")],
                     [(1,2,1,1,"a"),(1,129,2,12,"b")]):
            with self.assertRaises(ValueError):
                list(pairs(rows))

    def test_decimal_reply_does_not_accept_hex_or_out_of_range(self):
        for bad in ("*54 FF FF","*84 256","*84 -1","*84  255"):
            self.assertIsNone(decimal_reply(bad))

if __name__ == "__main__":
    unittest.main()
