import unittest
from analyze_autocom_usb import analyze, tshark_args

def hx(text):
    return text.encode("ascii").hex()

class AnalyzeAutocomTest(unittest.TestCase):
    def test_fragmented_and_multiple_frames(self):
        rows = ["0\t"+hx("*200")+"\t",
                "0.001\t"+hx("\r")+"\t",
                "0.010\t\t"+hx("*1 123"),
                "0.011\t\t"+hx("456\r"),
                "0.020\t"+hx("*201\r*203\r")+"\t",
                "0.025\t\t"+hx("*1 1111\r")]
        report = analyze(rows)
        self.assertEqual(report["frames"], {"TX": 3, "RX": 2})
        self.assertEqual(report["tx_command_counts"], {"200": 1, "201": 1, "203": 1})
        self.assertEqual(report["issues"]["tx_without_intervening_rx"], 1)
        self.assertNotIn("123456", str(report))
        self.assertFalse(report["evidence_complete"])
    def test_truncated(self):
        self.assertEqual(analyze(["0\t"+hx("*200")+"\t"])["issues"]["incomplete_final_frame"], 1)
    def test_invalid_rows(self):
        for row in ["0\t12\t34", "0\tzz\t", "NaN\t12\t"]:
            with self.assertRaises(ValueError):
                analyze([row])
    def test_device_filter(self):
        cmd = tshark_args("tshark", "x.pcapng", 1, 25)
        self.assertIn("usb.bus_id == 1 && usb.device_address == 25", cmd[cmd.index("-Y")+1])
        with self.assertRaises(ValueError):
            tshark_args("tshark", "x", 1, 0)
