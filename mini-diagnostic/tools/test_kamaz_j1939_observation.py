import unittest
from kamaz_j1939_observation import decode, decode_record, parse_id, SIGNALS


def frame(identifier, payload):
    return decode(identifier, bytes.fromhex(payload), extended=True)


def value(result, spn):
    return next(v for v in result["values"] if v["spn"] == spn)


class KamazJ1939Tests(unittest.TestCase):
    def test_rpm(self):
        r = frame(0x0CF00400, "FFFFFF6813FFFFFF")
        self.assertEqual(value(r, 190)["value"], 621)
        self.assertEqual(r["source"], 0)

    def test_coolant(self):
        r = frame(0x18FEEE00, "78FFFFFFFFFFFFFF")
        self.assertEqual(value(r, 110)["value"], 80)
        self.assertIsNone(value(r, 174)["value"])

    def test_fluid(self):
        r = frame(0x18FEEF00, "32FFFF46FFFF7DFA")
        self.assertEqual(value(r, 100)["value"], 280)
        self.assertEqual(value(r, 109)["value"], 250)
        self.assertEqual(value(r, 111)["value"], 100)

    def test_voltage(self):
        r = frame(0x18FEF700, "FFFFFFFF2802FFFF")
        self.assertAlmostEqual(value(r, 168)["value"], 27.6)

    def test_speed(self):
        r = frame(0x18FEF100, "FF0050FFFFFFFFFF")
        self.assertEqual(value(r, 84)["value"], 80)

    def test_hours(self):
        r = frame(0x18FEE500, "D0070000FFFFFFFF")
        self.assertEqual(value(r, 247)["value"], 100)

    def test_invalid_values(self):
        for raw, status in [("FF", "unavailable"), ("FE", "error"), ("FB", "reserved")]:
            r = frame(0x18FEEE00, raw + "FF"*7)
            self.assertEqual(value(r, 110)["status"], status)
            self.assertIsNone(value(r, 110)["value"])
        r = frame(0x0CF00400, "FFFFFF00FEFFFFFF")
        self.assertEqual(value(r, 190)["status"], "error")

    def test_pdu1_and_source(self):
        self.assertEqual(parse_id(0x18EA23F9), (59904, 249, 35))
        self.assertEqual(parse_id(0x18FEEE23), (65262, 35, None))

    def test_dtc(self):
        r = frame(0x18FECA00, "00006E000503FFFF")
        self.assertEqual(r["dtc"]["spn"], 110)
        self.assertEqual(r["dtc"]["fmi"], 5)
        self.assertEqual(r["dtc"]["occurrence_count"], 3)
        self.assertTrue(r["complete"])

    def test_dtc_legacy_and_no_dtc(self):
        r = frame(0x18FECB00, "00006E000583FFFF")
        self.assertIsNone(r["dtc"]["spn"])
        self.assertEqual(r["dtc"]["cm"], 1)
        self.assertIsNone(frame(0x18FECA00, "000000000000FFFF")["dtc"])

    def test_unknown_and_validation(self):
        r = frame(0x18FF0000, "0102030405060708")
        self.assertEqual(r["values"], [])
        self.assertEqual(r["raw"], "0102030405060708")
        for record in [
            {"can_id":"18FEEE00", "data":"00", "extended":True},
            {"can_id":"18FEEE00", "data":"00"*8, "extended":False},
            {"can_id":"FFFFFFFF", "data":"00"*8, "extended":True}
        ]:
            with self.assertRaises(ValueError):
                decode_record(record)

    def test_catalog_bounds(self):
        self.assertEqual(len(SIGNALS), len({(s.pgn,s.spn) for s in SIGNALS}))
        for s in SIGNALS:
            self.assertGreaterEqual(s.byte, 1)
            self.assertLessEqual(s.byte+s.length-1, 8)


if __name__ == "__main__":
    unittest.main()
