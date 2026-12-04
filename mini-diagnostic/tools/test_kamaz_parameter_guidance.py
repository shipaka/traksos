import unittest
from kamaz_j1939_observation import SIGNALS, decode
from kamaz_parameter_guidance import GUIDANCE, interpret, profile_signal_note


class GuidanceTests(unittest.TestCase):
    def check(self, spn, value, base_profile, base_regime, **overrides):
        args = dict(quality="valid", profile=base_profile, profile_verified=True,
                    regime=base_regime, regime_verified=True)
        args.update(overrides)
        return interpret(spn, value, **args)

    def test_all_signals_have_guidance(self):
        self.assertEqual({s.spn for s in SIGNALS}, set(GUIDANCE))

    def test_classic_oil(self):
        r = self.check(100, 80, "kamaz_740.10", "warm_low_idle")
        self.assertEqual(r["status"], "below_reference")
        self.assertEqual(r["reference"]["lower"], 98.1)
        self.assertEqual(self.check(100, 450, "kamaz_7403.10",
                                    "warm_rated_speed")["status"], "within_reference")

    def test_cummins_not_classic(self):
        self.assertEqual(self.check(100, 80, "cummins_b6.7_cm2350_epa2017",
                                    "warm_low_idle")["status"], "within_reference")
        self.assertEqual(self.check(100, 80, "kamaz_740", "warm_low_idle")["status"],
                         "no_applicable_spec")

    def test_unknown_profile_and_regime(self):
        for opts in ({"profile_verified":False}, {"regime_verified":False},
                     {"regime":"cold_start"}, {"profile":"kamaz_740.30"}):
            self.assertIsNone(self.check(100, 80, "kamaz_740.10",
                                         "warm_low_idle", **opts)["reference"])

    def test_invalid(self):
        for value in (None, float("nan"), float("inf"), True, "100"):
            self.assertEqual(self.check(100, value, "kamaz_740.10",
                                        "warm_low_idle")["status"], "invalid_observation")
        self.assertEqual(self.check(100, 0, "kamaz_740.10", "warm_low_idle",
                                    quality="unavailable")["status"], "invalid_observation")

    def test_temperature_limits_distinct(self):
        p = "cummins_b6.7_cm2350_epa2017"
        self.assertEqual(self.check(110, 100, p, "stable_operating")["status"], "above_reference")
        self.assertEqual(self.check(110, 100, p, "running")["status"], "within_reference")
        self.assertEqual(self.check(110, 108, p, "running")["status"], "above_reference")

    def test_rail_mapping_and_decode(self):
        r = decode(0x18FEDB00, bytes.fromhex("FFFF00230046FFFF"), extended=True)
        v = {p["spn"]:p["value"] for p in r["values"]}
        self.assertEqual(v[157], 35)
        self.assertEqual(v[156], 70)
        self.assertIsNone(profile_signal_note(156, "abit_m240"))
        self.assertIsNone(profile_signal_note(157, "abit_m240", True))
        self.assertEqual(profile_signal_note(156, "abit_m240", True)["broadcast_ms"], 500)

    def test_gears(self):
        r = decode(0x18F00503, bytes.fromhex("82FFFF81FFFFFFFF"), extended=True)
        v = {p["spn"]:p["value"] for p in r["values"]}
        self.assertEqual(v[524], 5)
        self.assertEqual(v[523], 4)

    def test_no_invented_sync_spec(self):
        self.assertIsNone(self.check(999999, 2, "kamaz_740.10",
                                     "warm_low_idle")["reference"])


if __name__ == "__main__":
    unittest.main()
