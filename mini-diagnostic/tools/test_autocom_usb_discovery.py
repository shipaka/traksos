import unittest
from autocom_usb_evidence_review import discover

def row(bus,address,vid="0x0403",pid="0xd6da",cap=64,length=64):
    return f"{bus}\t{address}\t{vid}\t{pid}\t{cap}\t{length}"

class AutocomUsbDiscoveryTest(unittest.TestCase):
    def test_actual_tsv_and_line_endings(self):
        for ending in ("", "\n", "\r\n"):
            self.assertEqual(discover([row(1,2)+ending]),(1,2))
        with self.assertRaises(ValueError):
            discover([row(1,2).replace("\t","\\t")])
    def test_exact_candidate_and_repeat(self):
        self.assertEqual(discover([row(1,2),row(1,2),row(1,3,pid="0x6001")]),(1,2))
    def test_ambiguous_multiple_and_reused(self):
        for rows in ([row(1,2),row(2,2)],[row(1,2),row(1,2,pid="0x6001")]):
            with self.assertRaises(ValueError):
                discover(rows)
    def test_absence_or_address_zero(self):
        for rows in ([],[row(1,0)],[row(1,2,pid="0x6001")]):
            with self.assertRaises(ValueError):
                discover(rows)
    def test_invalid_or_truncated(self):
        for rows in ([row(1,2,cap=40)],[row(1,2,vid="0x0403,0x0403")],[row(1,128)]):
            with self.assertRaises(ValueError):
                discover(rows)
