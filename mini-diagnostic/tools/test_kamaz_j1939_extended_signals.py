import unittest
from kamaz_j1939_observation import decode, decode_record, SIGNALS
from kamaz_parameter_guidance import GUIDANCE
from kamaz_j1939_dtc import describe_dtc


def frame(pgn, raw):
    return decode(0x18000000 | pgn << 8, bytes.fromhex(raw), extended=True)


def values(result):
    return {v["spn"]: v for v in result["values"]}


class ExtendedSignalsTests(unittest.TestCase):
    def test_def(self):
        v = values(frame(65110, "7D3CFFFFFFFFFFFF"))
        self.assertAlmostEqual(v[1761]["value"], 50)
        self.assertEqual(v[3031]["value"], 20)

    def test_nox(self):
        for pgn, spn in ((61454, 3216), (61455, 3226)):
            self.assertAlmostEqual(values(frame(pgn, "7017FFFFFFFFFFFF"))[spn]["value"], 100)
            self.assertIsNone(values(frame(pgn, "FFFFFFFFFFFFFFFF"))[spn]["value"])

    def test_dpf(self):
        v = values(frame(64946, "FF46FF466400FFFF"))
        self.assertAlmostEqual(v[3251]["value"], 10)
        self.assertEqual(values(frame(64891, "4BFFFFFFFFFFFFFF"))[3719]["value"], 75)

    def test_transmission(self):
        v = values(frame(65272, "197D0A32E02BFFFF"))
        self.assertEqual(v[123]["value"], 400)
        self.assertEqual(v[124]["value"], 50)
        self.assertEqual(v[126]["value"], 20)
        self.assertEqual(v[127]["value"], 800)
        self.assertEqual(v[177]["value"], 78)

    def test_pneumatic(self):
        v = values(frame(65198, "FFFF646EFFFFFFFF"))
        self.assertEqual(v[1087]["value"], 800)
        self.assertEqual(v[1088]["value"], 880)

    def test_wheel_speed(self):
        r = frame(65215, "00147D8D6DFFFFFF")
        self.assertEqual(values(r)[904]["value"], 20)
        speeds = r["derived_wheel_speeds"]
        self.assertEqual([x["value"] for x in speeds], [20, 21, 19, None, None, None])

    def test_wheel_unavailable_and_negative(self):
        r = frame(65215, "FFFF7D7D7D7D7D7D")
        self.assertTrue(all(x["value"] is None for x in r["derived_wheel_speeds"]))
        r = frame(65215, "0000007DFFFFFFFF")
        self.assertIsNone(r["derived_wheel_speeds"][0]["value"])
        self.assertEqual(r["derived_wheel_speeds"][1]["value"], 0)

    def test_guidance_not_universal_norm(self):
        r = decode_record({"can_id":"18FEAE00","data":"FFFF646EFFFFFFFF","extended":True},
                          profile="kamaz_740.10", regime="warm_low_idle")
        v = values(r)[1087]["interpretation"]
        self.assertEqual(v["status"], "no_applicable_spec")
        self.assertIn("остановиться", v["safety"])

    def test_dtc_component(self):
        v = describe_dtc({"spn": 3251, "fmi": 2})
        self.assertIn("DPF", v["component"])
        self.assertFalse(v["oem_confirmed"])

    def test_egr_air_flow(self):
        v = values(frame(61450, "E803D007FFFFFFFF"))
        self.assertAlmostEqual(v[2659]["value"], 50)
        self.assertAlmostEqual(v[132]["value"], 100)
        self.assertIsNone(v[5257]["value"])

    def test_fan(self):
        v = values(frame(65213, "7DFF803EFFFFFFFF"))
        self.assertEqual(v[975]["value"], 50)
        self.assertEqual(v[1639]["value"], 2000)

    def test_park_not_numeric_gear(self):
        v = values(frame(61445, "FBE803FBFFFFFFFF"))
        self.assertEqual(v[524]["label"], "P")
        self.assertEqual(v[523]["status"], "enumerated")
        self.assertIsNone(v[523]["value"])
        self.assertEqual(v[526]["value"], 1)

    def test_catalog(self):
        self.assertEqual(len(SIGNALS), 95)
        self.assertEqual(len({s.spn for s in SIGNALS}), len(SIGNALS))
        self.assertEqual(set(GUIDANCE), {s.spn for s in SIGNALS})


if __name__ == "__main__":
    unittest.main()
