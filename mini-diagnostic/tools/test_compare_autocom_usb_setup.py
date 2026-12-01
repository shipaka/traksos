import unittest
from compare_autocom_usb_setup import compare

def row(n,value="12345",index="1"):
    return f"{n}\t0x40\t3\t{value}\t{index}\t0\t64\t64"

class SetupComparisonTest(unittest.TestCase):
    def test_exact_values_and_order(self):
        r=compare([row(1),row(2,"6")],[row(10),row(11,"6")])
        self.assertEqual(r["outcome"],"MATCHING_SETUP_OBSERVATIONS")
        self.assertEqual(r["matching_prefix_length"],2)
        self.assertNotIn("12345",str(r))
        self.assertFalse(r["replay_authorized"])
    def test_value_difference(self):
        r=compare([row(1),row(2,"6")],[row(10),row(11,"7")])
        self.assertEqual(r["outcome"],"DIFFERENT_SETUP_OBSERVATIONS")
        self.assertEqual(r["matching_prefix_length"],1)
    def test_index_and_order_difference(self):
        self.assertEqual(compare([row(1)],[row(1,index="2")])["matching_prefix_length"],0)
        self.assertEqual(compare([row(1),row(2,"6")],[row(1,"6"),row(2)])["matching_prefix_length"],0)
    def test_missing_or_malformed(self):
        for other in ([],["1\tbad"],[row(1),row(1)]):
            r=compare([row(1)],other)
            self.assertEqual(r["outcome"],"INCOMPLETE")
            self.assertIsNone(r["matching_prefix_length"])
