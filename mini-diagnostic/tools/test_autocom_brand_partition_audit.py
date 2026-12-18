import csv
import tempfile
import unittest
from pathlib import Path

from autocom_brand_partition_audit import audit, family, load_rows, namespace


FIELDS = ["source_record_id", "brand_code", "system_id_text", "sim_index",
          "protocol_name", "init_pattern_observed", "evidence_status", "live_use"]


def row(record, code, system, protocol, sim="1"):
    return {"source_record_id": str(record), "brand_code": code,
            "system_id_text": system, "sim_index": sim,
            "protocol_name": protocol, "init_pattern_observed": "*",
            "evidence_status": "source_catalog_only", "live_use": "not_verified"}


class BrandPartitionTest(unittest.TestCase):
    def test_namespace_and_family_are_textual(self):
        self.assertEqual(namespace("8hdmb_mcm_1"), "mb")
        self.assertEqual(family(namespace("9hdvolvobus_mid128_1")), "volvo_bus")
        self.assertEqual(family(namespace("9hdren_edc_1")), "renault")
        self.assertEqual(namespace("not-a-profile"), "unclassified")

    def test_cross_code_reuse_and_duplicate_family(self):
        result = audit([
            row(1, "049", "A8", "8hdmb_mr_1"),
            row(2, "049", "A4", "8hdmb_bs_1"),
            row(3, "120", "A8", "8hdmb_mr_1"),
            row(4, "120", "88", "8hdmbbus_abs_1"),
        ])
        self.assertEqual(result["brand_codes"], 2)
        self.assertEqual(result["protocol_names_in_multiple_codes"], 1)
        self.assertEqual(result["system_ids_in_multiple_codes"], 1)
        self.assertEqual(result["text_families_in_multiple_codes"], 1)
        overlap = result["same_family_partition_overlaps"][0]
        self.assertEqual(overlap["shared_signatures"], 1)
        self.assertFalse(overlap["exact_duplicate_partition"])
        self.assertFalse(result["brand_code_is_verified_oem_id"])
        self.assertFalse(result["route_verified"])
        self.assertFalse(result["live_use"])

    def test_dominance_preserves_outliers(self):
        result = audit([
            row(1, "050", "80", "8hdvolvo_ems_1"),
            row(2, "050", "88", "8hdvolvo_ebs_1"),
            row(3, "050", "01", "8hdallison_gen5_1"),
        ])
        partition = result["partitions"][0]
        self.assertEqual(partition["dominant_text_family"], "volvo")
        self.assertEqual(partition["dominant_rows"], 2)
        self.assertEqual(partition["other_family_rows"], 1)

    def test_exact_duplicate_partition_is_reported_not_collapsed(self):
        result = audit([
            row(1, "062", "10", "8hdmb_mcm_1"),
            row(2, "120", "10", "8hdmb_mcm_1"),
        ])
        overlap = result["same_family_partition_overlaps"][0]
        self.assertTrue(overlap["exact_duplicate_partition"])
        self.assertEqual(result["brand_codes"], 2)

    def test_bad_source_status_rejected(self):
        bad = row(1, "049", "A8", "8hdmb_mr_1")
        bad["live_use"] = "verified"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.csv"
            with path.open("w", newline="", encoding="utf-8") as stream:
                writer = csv.DictWriter(stream, fieldnames=FIELDS, delimiter=";")
                writer.writeheader(); writer.writerow(bad)
            with self.assertRaises(ValueError):
                load_rows(path)

    def test_unexpected_columns_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "input.csv"
            path.write_text("brand_code;protocol_name\n049;8hdmb_mr_1\n", encoding="utf-8")
            with self.assertRaises(ValueError):
                load_rows(path)


if __name__ == "__main__":
    unittest.main()
