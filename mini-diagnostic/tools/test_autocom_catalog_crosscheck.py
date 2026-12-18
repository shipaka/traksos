import csv
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
import zipfile

from autocom_catalog_crosscheck import (HEADER, catalog_summary, resource_summary,
                                         archive_inventory, protocol_resource_summary)


class CrosscheckTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.catalog = self.root / "catalog.csv"
        self.mapping = self.root / "index.txt"
        self.archive = self.root / "archive.zip"

    def write_catalog(self, rows, header=HEADER):
        with self.catalog.open("w", encoding="utf-8-sig", newline="") as out:
            writer = csv.writer(out, delimiter=";")
            writer.writerow(header)
            writer.writerows(rows)

    def row(self, rec="1", brand="001", system="A8", sim="1",
            name="profile", init="pattern", evidence="source_catalog_only",
            live="not_verified"):
        return (rec, brand, system, sim, name, init, evidence, live)

    def write_zip(self, names):
        with zipfile.ZipFile(self.archive, "w") as archive:
            for name in names:
                archive.writestr(name, "synthetic")

    def test_exact_sets_and_partial_overlap(self):
        self.write_catalog([self.row(), self.row("2", "001", "A4"),
                            self.row("3", "002"), self.row("4", "002", "A4"),
                            self.row("5", "003"), self.row("6", "003", "BA")])
        r = catalog_summary(self.catalog, ["A8", "02"])
        equal, partial, _ = r["profile_overlap"]
        self.assertTrue(equal["equal_sets"])
        self.assertEqual(equal["shared_unique"], 2)
        self.assertFalse(partial["equal_sets"])
        self.assertEqual(partial["shared_unique"], 1)
        self.assertEqual(r["system_id_text_exact_matches"]["A8"]["records"], 3)
        self.assertEqual(r["system_id_text_exact_matches"]["02"]["records"], 0)

    def test_literal_namespace_not_numeric_or_casefolded(self):
        self.write_catalog([self.row(system="080"), self.row("2", "002", "80"),
                            self.row("3", "003", "080", sim="01"),
                            self.row("4", "004", "a8"), self.row("5", "005", "A8")])
        r = catalog_summary(self.catalog, ["080", "80", "A8"])
        self.assertEqual(r["profile_overlap"], [])
        self.assertEqual(r["distinct_system_id_text"], 4)
        self.assertEqual(r["system_id_text_exact_matches"]["080"]["records"], 2)

    def test_deduplicate_profiles_not_records(self):
        self.write_catalog([self.row(), self.row("2"), self.row("3", "002")])
        r = catalog_summary(self.catalog)
        self.assertEqual(r["brand_counts"]["001"], {"records": 2, "unique_profiles": 1})
        self.assertTrue(r["profile_overlap"][0]["equal_sets"])

    def test_no_match_if_name_or_init_differs(self):
        self.write_catalog([self.row(), self.row("2", "002", init="other"),
                            self.row("3", "003", name="other")])
        self.assertEqual(catalog_summary(self.catalog)["profile_overlap"], [])

    def test_reject_duplicate_record(self):
        self.write_catalog([self.row(), self.row(brand="002")])
        with self.assertRaises(ValueError):
            catalog_summary(self.catalog)

    def test_reject_unverified_status_escalation(self):
        self.write_catalog([self.row(live="verified")])
        with self.assertRaises(ValueError):
            catalog_summary(self.catalog)
        self.write_catalog([self.row(evidence="field_confirmed")])
        with self.assertRaises(ValueError):
            catalog_summary(self.catalog)

    def test_reject_wrong_header_or_empty_input(self):
        self.write_catalog([], HEADER[:-1])
        with self.assertRaises(ValueError):
            catalog_summary(self.catalog)
        self.write_catalog([])
        with self.assertRaises(ValueError):
            catalog_summary(self.catalog)

    def test_reject_blank_whitespace_and_bad_brand(self):
        for row in [self.row(system=""), self.row(system=" A8"),
                    self.row(brand="1"), self.row()[:-1]]:
            self.write_catalog([row])
            with self.assertRaises(ValueError):
                catalog_summary(self.catalog)

    def test_mapping_exact_casefold_and_conflict(self):
        self.mapping.write_text("test=7\nTEST=8=3\nmissing=9\nx+y=10\n")
        self.write_zip(["TeSt.HTML", "x+y.html", "extra.html", "note.pdf"])
        r = resource_summary(self.mapping, self.archive)
        self.assertEqual(r["rows_with_unique_archive_member"], 3)
        self.assertEqual(r["matched_unique_names"], 2)
        self.assertEqual(r["conflicting_mapping_names"], 1)
        self.assertEqual(r["rows_with_no_archive_member"], 1)
        self.assertEqual(r["unmapped_html_files"], 1)

    def test_duplicate_archive_stem_not_a_unique_match(self):
        self.mapping.write_text("test=7\n")
        self.write_zip(["a/test.html", "b/TEST.HTM"])
        r = resource_summary(self.mapping, self.archive)
        self.assertEqual(r["rows_with_unique_archive_member"], 0)
        self.assertEqual(r["rows_with_ambiguous_archive_member"], 1)
        self.assertEqual(r["duplicate_archive_stems"], 1)

    def test_identical_mapping_duplicate_not_conflict(self):
        self.mapping.write_text("test=7\nTEST=7\n")
        self.write_zip(["test.html"])
        r = resource_summary(self.mapping, self.archive)
        self.assertEqual(r["duplicate_mapping_names"], 1)
        self.assertEqual(r["conflicting_mapping_names"], 0)

    def test_reject_malformed_mapping(self):
        self.write_zip(["test.html"])
        for bad in ["test=abc\n", "test=1=2=3\n", "../test=1\n", "test=1\n\n"]:
            self.mapping.write_text(bad)
            with self.assertRaises(ValueError):
                resource_summary(self.mapping, self.archive)

    def test_reject_traversal_without_extracting(self):
        self.write_zip(["../test.html"])
        with self.assertRaises(ValueError):
            archive_inventory(self.archive)

    def test_plugs_inventory_does_not_decode_members(self):
        self.write_zip(["large/test.acb", "plugs.acx"])
        r, names = archive_inventory(self.archive)
        self.assertEqual(r["file_extensions"], {".acb": 1, ".acx": 1})
        self.assertEqual(names, {})

    def test_protocol_resource_equal_name_is_not_identity_join(self):
        self.write_catalog([self.row(name="Name"), self.row("2", name="Other")])
        self.mapping.write_text("NAME=7\nother_extra=8\n")
        r = protocol_resource_summary(self.catalog, self.mapping)
        self.assertEqual(r["exact_name_matches"], 1)
        self.assertEqual(r["unique_protocol_names_casefolded"], 2)
        self.assertFalse(r["identity_join_verified"])

    def test_cli_guards_and_no_raw_records(self):
        self.write_catalog([self.row(name="DO_NOT_EXPORT_PROFILE")])
        cmd = [sys.executable, str(Path(__file__).with_name("autocom_catalog_crosscheck.py")),
               "--catalog", str(self.catalog)]
        good = subprocess.run(cmd, check=True, capture_output=True, text=True)
        self.assertNotIn("DO_NOT_EXPORT_PROFILE", good.stdout)
        r = json.loads(good.stdout)
        self.assertFalse(r["route_authorized"])
        self.assertFalse(r["replay_allowed"])
        self.assertFalse(r["verified_ecu"])
        bad = subprocess.run(cmd + ["--help-zip", str(self.archive)], capture_output=True)
        self.assertNotEqual(bad.returncode, 0)
        self.assertEqual(bad.stdout, b"")


if __name__ == "__main__":
    unittest.main()
