import json
import tempfile
import unittest
from pathlib import Path

from autocom_mp3_route_target_audit import audit, load


def row(device, target, route, init):
    return {"device": device, "target": target, "route": route,
            "init_opcode": init, "records": [1], "services": {}}


class RouteTargetAuditTest(unittest.TestCase):
    def test_shared_route_does_not_identify_ecu(self):
        result = audit([
            row(9, 0xA8, "07", "*64B"), row(9, 0xA4, "07", "*644"),
            row(9, 0x02, "07", "*64B"), row(14, 0xBA, "07", "*644"),
        ])
        self.assertFalse(result["route_is_unique_ecu_identifier"])
        self.assertEqual(result["routes"][0]["targets"], ["02", "A4", "A8", "BA"])
        modules = {item["target_hex"]: item for item in result["targets"]}
        self.assertEqual(modules["02"]["module"], "FR")
        self.assertEqual(modules["A4"]["module"], "BS")
        self.assertEqual(modules["BA"]["module"], "GM")
        self.assertEqual(modules["A8"]["module_evidence"], "operator_context_only")

    def test_init_group_reuse_is_reported_without_semantics(self):
        result = audit([row(9, 0xA8, "07", "*64B"), row(14, 0x02, "07", "*64B")])
        self.assertEqual(result["init_groups"][0]["targets"], ["02", "A8"])
        self.assertFalse(result["init_group_meaning_verified"])
        self.assertFalse(result["target_is_unique_physical_line"])
        self.assertFalse(result["transport_verified"])
        self.assertFalse(result["live_use"])

    def test_target_repeat_across_devices_is_preserved(self):
        result = audit([row(9, 0xA4, "07", "*644"), row(14, 0xA4, "07", "*644")])
        target = result["targets"][0]
        self.assertEqual(target["devices"], [9, 14])
        self.assertEqual(target["session_count"], 2)

    def test_bad_schema_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.json"
            path.write_text(json.dumps([{"target": 0xA4}]), encoding="utf-8")
            with self.assertRaises(ValueError):
                load(path)

    def test_bad_route_and_init_rejected(self):
        bad = row(9, 0xA4, "7", "644")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.json"
            path.write_text(json.dumps([bad]), encoding="utf-8")
            with self.assertRaises(ValueError):
                load(path)


if __name__ == "__main__":
    unittest.main()
