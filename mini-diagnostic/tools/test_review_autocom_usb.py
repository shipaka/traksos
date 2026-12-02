import unittest

from review_autocom_usb import bounded_int, fields_command, summarize

class AutocomUsbReviewTests(unittest.TestCase):
    def test_device_selector_numeric_only(self):
        self.assertEqual(bounded_int("25", 1, 127), 25)
        for value in ("0", "128", "1 || usb", "-1"):
            with self.assertRaises(ValueError):
                bounded_int(value, 1, 127)

    def test_counts_and_truncation_not_readiness(self):
        data = ["1\t0x02\t0x03\t64\t64\n",
                "2\t0x82\t0x03\t48\t64\n",
                "3\t0x81\t0x03\t12\t12\n",
                "4\t\t\t20\t20\n"]
        result = summarize(data)
        self.assertEqual(result["packets"], 4)
        self.assertEqual(result["truncated_frames"], 1)
        self.assertEqual(result["unclassified_rows"], 1)
        self.assertEqual(result["endpoints"], {"0x02": 1, "0x81": 1, "0x82": 1})
        self.assertFalse(result["complete_session_proven"])

    def test_empty_is_not_success(self):
        self.assertEqual(summarize([])["packets"], 0)
        self.assertFalse(summarize([])["complete_session_proven"])

    def test_invalid_lengths_rejected(self):
        self.assertEqual(summarize(["1\t2\t3\t65\t64\n"])["unclassified_rows"], 1)

    def test_fields_never_export_payload(self):
        argv = fields_command("tshark", "local.pcapng", "usb.bus_id == 1")
        self.assertNotIn("usb.capdata", argv)
        self.assertNotIn("usb.frame.data", argv)

if __name__ == "__main__":
    unittest.main()
