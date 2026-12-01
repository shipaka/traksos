import unittest
from audit_autocom_usb_completion import audit

def row(n,irp,stage,status=0,request="",cap=64,length=64):
    return f"{n}\t{irp}\t{stage}\t{status}\t{request}\t{cap}\t{length}"

class CompletionAuditTest(unittest.TestCase):
    def test_interleaved_and_reused_irps(self):
        r=audit([row(1,"0xffff123456789abc",0,request=3),row(2,"2",0,request=4),
                 row(3,"2",3),row(4,"0xffff123456789abc",3),
                 row(5,"2",0,request=5),row(6,"2",3)])
        self.assertTrue(r["all_observed_setups_completed_successfully"])
        self.assertEqual(r["counts"]["paired_success"],3)
        self.assertNotIn("123456789abc",str(r))
        self.assertFalse(r["vci_initialization_proven"])
    def test_failed_completion(self):
        r=audit([row(1,"1",0,request=3),row(2,"1",3,"0xc0000001")])
        self.assertEqual(r["counts"]["paired_failure"],1)
        self.assertFalse(r["all_observed_setups_completed_successfully"])
    def test_missing_and_unmatched(self):
        r=audit([row(1,"1",0,request=3),row(2,"2",3)])
        self.assertEqual(r["issues"],{"unmatched_completion":1,"missing_completion":1})
    def test_truncation_and_legacy(self):
        for other in (row(2,"1",3,cap=20),row(2,"1",2),row(2,"1",3,status="0,1")):
            r=audit([row(1,"1",0,request=3),other])
            self.assertFalse(r["all_observed_setups_completed_successfully"])
    def test_empty(self):
        self.assertFalse(audit([])["all_observed_setups_completed_successfully"])
