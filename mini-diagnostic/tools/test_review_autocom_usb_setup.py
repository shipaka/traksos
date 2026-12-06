import unittest
from review_autocom_usb_setup import summarize
class SetupReviewTest(unittest.TestCase):
    def test_counts_only(self):
        r=summarize(["1\t0x40\t3\t12345\t1\t0\t64\t64","2\t0xc0\t5\t0\t1\t2\t64\t64"])
        self.assertEqual(r["request_counts"],{"vendor/OUT/0x03":1,"vendor/IN/0x05":1})
        self.assertNotIn("12345",str(r))
        self.assertFalse(r["cold_start_proven"])
    def test_missing_and_truncated(self):
        r=summarize(["1\t0x40\t3\t\t1\t0\t64\t64","2\t0xc0\t5\t0\t1\t2\t32\t64"])
        self.assertEqual(r["issues"],{"invalid_or_ambiguous_setup":1,"truncated_frame":1})
        self.assertEqual(r["request_counts"],{})
    def test_multi_occurrence_refused(self):
        r=summarize(["1\t0x40\t3,4\t0\t1\t0\t64\t64"])
        self.assertEqual(r["issues"]["invalid_or_ambiguous_setup"],1)
