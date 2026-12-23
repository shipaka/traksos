import unittest
from mini_demo_crosscheck import compare


class Crosscheck(unittest.TestCase):
    def test_strict_name_and_full_pair(self):
        manifest = {"protocols": [{"name": "abc", "profile_keys": ["k"]}]}
        row = ["Scania", "ABC", "1", "18DAFA27", "6A_1_250_*", "", "Да"]
        good = "*66A_1_250_18DA27FA_18DAFA27_000_0"
        wrong = good.replace("27FA", "20FA")
        out = compare("OBD Prot : abc\n| OUT: *203\n", manifest, [row],
                      {"usb": [good, wrong, "*2030", "*203"]})
        self.assertEqual(out["exact_names"], [row[:5]])
        self.assertEqual(out["recordings"]["usb"]["exact_demo_tx"], {"*203": 1})
        self.assertEqual(out["recordings"]["usb"]["scania250_candidates"], {"18DAFA27": ["ABC"]})
        out = compare("OBD Prot : abc2", manifest, [row],
                      {"usb": [wrong, good.replace("250", "500")]})
        self.assertFalse(out["exact_names"])
        self.assertFalse(out["recordings"]["usb"]["scania250_candidates"])
        with self.assertRaises(ValueError):
            compare("", manifest, [], {})
