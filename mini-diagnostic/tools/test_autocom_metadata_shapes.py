import json
import unittest
from autocom_metadata_shapes import audit


class MetadataShapesTest(unittest.TestCase):
    def review(self, pairs):
        r = audit(pairs, associated=True)
        for k in ("identity_verified", "firmware_verified", "hardware_capability_verified",
                  "self_test_verified", "live_read_allowed", "raw_payload_exported"):
            self.assertFalse(r[k])
        return r

    def test_two_firmware_forms(self):
        r = self.review([("*201", "*1622"), ("*201", "*1 1622")])
        self.assertEqual(r["fields"]["FIRMWARE"], {"distinct_values": 1,
                         "forms": {"PREFIX_1": 1, "UNPREFIXED_VALUE": 1}, "conflict": False})

    def test_conflict_and_no_value_export(self):
        r = self.review([("*200", "*123456789"), ("*200", "*0 987654321")])
        self.assertTrue(r["fields"]["SERIAL"]["conflict"])
        self.assertNotIn("123456789", json.dumps(r))
        self.assertNotIn("987654321", json.dumps(r))

    def test_supply_changes_are_not_identity_conflicts(self):
        r = self.review([("*203", "*0 1200"), ("*203", "*1 1350"), ("*203", "*1 6001")])
        self.assertFalse(r["fields"]["SUPPLY"]["conflict"])
        self.assertEqual(r["issues"], {"SUPPLY_RANGE": 1})

    def test_numeric_prefix_ambiguity_and_missing_star(self):
        r = self.review([("*201", "*121"), ("*201", "1622"), ("*201", "*97 01")])
        self.assertEqual(r["fields"], {})
        self.assertEqual(r["issues"], {"AMBIGUOUS_NUMERIC_PREFIX": 1,
                         "INVALID_FRAME": 1, "UNEXPECTED_METADATA": 1})

    def test_self_test_strings_only(self):
        r = self.review([("*918A", "*918A_OK"), ("*918B", "*918B_FAIL"),
                         ("*918C", "*918A_OK"), ("*918D", "*918D_FAIL")])
        self.assertEqual(r["self_test_strings"], {"A_OK_STRING": 1, "B_FAIL_STRING": 1})
        self.assertEqual(r["issues"], {"UNEXPECTED_SELF_TEST_STRING": 2})

    def test_scope_and_exact_frame(self):
        r = self.review([("*20A", "*CDP+"), ("*2010", "*1622"), ("*201", "*1622\r")])
        self.assertEqual(r["missing_identity_fields"], ["SERIAL", "FIRMWARE"])
        self.assertEqual(r["issues"], {"INVALID_FRAME": 1, "OUTSIDE_SCOPE": 1})

    def test_association_and_limits(self):
        self.assertEqual(audit([("*201", "*1622")])["state"], "UNASSOCIATED")
        for bad in ([], [None], [("*201", "*1622")] * 513):
            self.assertEqual(self.review(bad)["state"], "INVALID_INPUT")


if __name__ == "__main__":
    unittest.main()
