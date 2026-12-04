import unittest
from kamaz_abit_m240_reference import PROFILE
from kamaz_m240_freeze_frame import FIELDS, decode_freeze_fields
from kamaz_m240_blink_broadcast import BLINK, BROADCAST, lookup_blink, broadcast_reference
from kamaz_j1939_observation import decode, enrich_m240


class FreezeFrameTests(unittest.TestCase):
    def ff(self, fields, **kw):
        opts = dict(profile=PROFILE, ff_type=1, byte_order="little", source_bound=True)
        opts.update(kw)
        return decode_freeze_fields(fields, **opts)

    def test_scaling(self):
        r = self.ff({0x0A:bytes.fromhex("6813"),0x11:b"\x78",0x16:bytes.fromhex("0023"),
                     0x18:b"\x46"})
        values = {x["id"]:x["value"] for x in r["fields"]}
        self.assertEqual(values,{"0A":621,"11":80,"16":35,"18":280})
        self.assertFalse(r["byte_order_verified"])
        self.assertEqual(r["kind"],"historical_freeze_frame")

    def test_voltage_ff2(self):
        r = self.ff({0x1B:bytes.fromhex("2802")},ff_type=2)
        self.assertAlmostEqual(r["fields"][0]["value"],27.6)

    def test_big_endian_declared(self):
        self.assertEqual(self.ff({0x0A:bytes.fromhex("1368")},byte_order="big")["fields"][0]["value"],621)

    def test_missing_and_unknown(self):
        r = self.ff({0x11:b"\x78",0xEF:b"\x01",0x1B:b"\x01\x00"})
        self.assertIn("0A",r["missing"])
        self.assertEqual([x["status"] for x in r["fields"]],
                         ["reference_candidate","unknown_field","unexpected_for_frame_type"])

    def test_invalid_length_reserved_mode(self):
        r = self.ff({0x0A:b"\x01",0x11:b"\xff",0x08:b"\x00"})
        self.assertEqual([x["status"] for x in r["fields"]],
                         ["invalid_length","possible_reserved_encoding","invalid_mode"])
        self.assertTrue(all(x["value"] is None for x in r["fields"]))

    def test_scope(self):
        for opts in ({"profile":"abit_m240"},{"source_bound":False},{"ff_type":5},{"byte_order":None}):
            with self.assertRaises(ValueError):
                self.ff({},**opts)

    def test_ff_types(self):
        self.assertEqual(len(FIELDS),12)
        self.assertEqual(len(self.ff({},ff_type=1)["missing"]),10)
        self.assertEqual(len(self.ff({},ff_type=2)["missing"]),10)
        self.assertEqual(len(self.ff({},ff_type=3)["missing"]),6)
        self.assertEqual(len(self.ff({},ff_type=4)["missing"]),6)


class BlinkBroadcastTests(unittest.TestCase):
    def test_blink(self):
        self.assertEqual(len(BLINK),32)
        r = lookup_blink("153",profile=PROFILE)
        self.assertIn("12",r["component"])
        self.assertIsNone(r["exact_dtc"])
        self.assertEqual(lookup_blink("999",profile=PROFILE)["status"],"unknown")
        self.assertEqual(lookup_blink("112",profile="other")["status"],"profile_not_bound")

    def test_broadcast(self):
        self.assertEqual(len(BROADCAST),22)
        def ref(pgn,spn):
            return broadcast_reference(pgn,spn,profile=PROFILE,source_bound=True)
        self.assertEqual(ref(61444,190)["period_ms"],[25,50])
        self.assertEqual(ref(65253,247)["mode"],"on_request")
        self.assertEqual(ref(65243,156)["period_ms"],[500,500])
        self.assertIsNone(ref(65243,157))

    def test_broadcast_source_scope(self):
        for bus,sa in (("can0",0),("can0",1),("can1",0)):
            r = decode(0x18FEEE00|sa,bytes.fromhex("78FFFFFFFFFFFFFF"),extended=True)
            enrich_m240(r,bus=bus,expected_bus="can0",expected_source=0)
            self.assertEqual("m240_broadcast_reference" in r["values"][0],bus=="can0" and sa==0)


if __name__ == "__main__":
    unittest.main()
