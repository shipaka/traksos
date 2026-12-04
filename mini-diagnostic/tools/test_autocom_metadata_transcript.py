import json
from decimal import Decimal
import unittest
from autocom_metadata_transcript import review_frames


def f(direction, raw, start, end=None):
    return direction, raw, Decimal(start), Decimal(end or start)


class MetadataTranscriptTest(unittest.TestCase):
    def check(self, frames, gap=2200):
        r = review_frames(frames, gap)
        self.assertFalse(r["association_verified"])
        self.assertFalse(r["hardware_capability_verified"])
        self.assertFalse(r["live_read_allowed"])
        return r

    def test_metadata_and_selftest(self):
        r = self.check([f("TX", "*201", "0"), f("RX", "*1 1622", ".1"),
                        f("TX", "*918A", ".2"), f("RX", "*918A_OK", ".3")])
        self.assertEqual(r["state"], "ORDERED_PAIR_CANDIDATES")
        self.assertEqual(r["pair_count"], 2)
        self.assertEqual(r["observations"]["self_test_strings"], {"A_OK_STRING": 1})
        self.assertNotIn("1622", json.dumps(r))

    def test_missing_and_extra_replies(self):
        for frames in ([f("TX", "*201", "0")],
                       [f("RX", "*1622", "0")],
                       [f("TX", "*201", "0"), f("RX", "*1622", ".1"),
                        f("RX", "*1622", ".2")],
                       [f("TX", "*200", "0"), f("TX", "*201", ".1"),
                        f("RX", "*1622", ".2")]):
            r = self.check(frames)
            self.assertEqual(r["state"], "AMBIGUOUS_EXCERPT")
            self.assertNotIn("observations", r)

    def test_unsupported_request_rejects_entire_excerpt(self):
        r = self.check([f("TX", "*201", "0"), f("RX", "*1622", ".1"),
                        f("TX", "*unknown", ".2"), f("RX", "*0", ".3")])
        self.assertEqual(r["issues"], {"OUTSIDE_METADATA_SCOPE": 1})
        self.assertNotIn("observations", r)

    def test_overlap_and_timeout(self):
        tx = f("TX", "*201", "0", ".1")
        for rx in (f("RX", "*1622", ".05", ".2"),
                   f("RX", "*1622", ".2", "2.3")):
            self.assertIn("REPLY_TIME_WINDOW", self.check([tx, rx])["issues"])

    def test_invalid_gap_and_limits(self):
        self.assertEqual(self.check([], 0)["state"], "INVALID_GAP_POLICY")
        self.assertEqual(self.check([])["state"], "FRAME_COUNT")
        self.assertEqual(self.check([f("TX", "*201", "0")]*1025)["state"], "FRAME_COUNT")


if __name__ == "__main__":
    unittest.main()
