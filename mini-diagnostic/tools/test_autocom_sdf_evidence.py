"""Private acquisition contract tests. No SQL CE/Windows execution here."""
import copy
from pathlib import Path
import tempfile
import unittest

from autocom_sdf_evidence import (SOURCE_NAMES, source_manifest, source_name, checked_manifest, validate,
                                  name_column, sha, build_manifest)
from test_autocom_hd_er_intake import anchor_and_queue

MANIFEST_SHA = "1" * 64


def manifest():
    return {"schema": 1, "sources": [{"name": n, "bytes": 12, "sha256": "a" * 64} for n in SOURCE_NAMES],
            "protocols": [{"name": "9hdtest", "profile_keys": ["b" * 64, "c" * 64]}],
            "hd_full_keys": 5, "excluded_explicit_bus_keys": 3, "trailer_reference_count": 38}


def result():
    m = manifest()
    files = [{"name": x["name"], "sha256": x["sha256"], "bytes": x["bytes"], "state": "PROVIDER_UNAVAILABLE",
              "columns": [], "probes": [], "cells": []} for x in m["sources"]]
    files[0].update(state="OPENED",
                    columns=[{"table":"ProtocolData","column":"prot","type":"nvarchar"},
                             {"table":"ProtocolData","column":"r_cmds","type":"ntext"},
                             {"table":"ProtocolData","column":"e_cmds","type":"nvarchar"}],
                    probes=[{"table":"ProtocolData","name_column":"prot","state":"COMPLETE","matched_names":["9hdtest"]}],
                    cells=[{"table":"ProtocolData","name_column":"prot","protocol":"9hdtest","field":"r_cmds",
                            "kind":"read","rows":["R s1 data","R p1 sample","R e1 data"]}])
    return {"schema":1,"manifest_sha256":MANIFEST_SHA,"files":files}


class SdfEvidenceTest(unittest.TestCase):
    def test_exact_name_not_full_key(self):
        r = validate(manifest(), MANIFEST_SHA, result())
        self.assertEqual(r["file_states"], {"OPENED":1,"PROVIDER_UNAVAILABLE":6})
        self.assertEqual(r["exact_protocol_name_leads"], 1)
        self.assertEqual(r["full_keys_with_name_lead_not_binding"], 2)
        self.assertEqual(r["readable_candidate_cells"][0]["roles"], {"R_PRE":1,"R_BODY":1,"R_POST":1})
        self.assertEqual(r["readable_candidate_cells"][0]["state"], "NOT_FULL_KEY_BOUND")
        self.assertEqual(r["new_exact_read_bindings"], 0)
        self.assertEqual(r["new_exact_erase_bindings"], 0)
        self.assertFalse(r["live_authorization"])
        self.assertNotIn("sample", str(r))

    def test_source_file_hash_and_duplicate(self):
        with tempfile.TemporaryDirectory() as d:
            paths = [Path(d) / n.replace(".sdf", "(2).sdf") for n in SOURCE_NAMES]
            for p in paths:
                p.write_bytes(b"synthetic")
            rows = source_manifest(paths)
            self.assertEqual([x["name"] for x in rows], list(SOURCE_NAMES))
            self.assertEqual(rows[0]["sha256"], sha(paths[0]))
            with self.assertRaises(ValueError):
                source_manifest(paths[:-1] + paths[:1])
            self.assertIsNone(source_name(Path("other.sdf")))

    def test_manifest_built_from_exact_anchor(self):
        anchor, q = anchor_and_queue()
        with tempfile.TemporaryDirectory() as d:
            paths = [Path(d) / n for n in SOURCE_NAMES]
            for p in paths:
                p.write_bytes(b"fixture")
            m = build_manifest(anchor, q, {"trailer":{}}, paths)
            self.assertEqual(m["hd_full_keys"], len(q))
            self.assertEqual(m["trailer_reference_count"], 1)
            checked_manifest(m)
            q[0]["sim"] = "999"
            with self.assertRaises(ValueError):
                build_manifest(anchor, q, {}, paths)

    def test_bus_and_wrong_source_rejected(self):
        for name in ("9hdvolvobus123","8hdmbbus_x","9ford_transit","9HDtest"):
            m = manifest()
            m["protocols"][0]["name"] = name
            with self.subTest(name=name), self.assertRaises(ValueError):
                checked_manifest(m)
        m = manifest()
        m["sources"][0]["sha256"] = "invalid"
        with self.assertRaises(ValueError):
            checked_manifest(m)

    def test_manifest_and_result_hash_mismatch(self):
        for r in (result(), result()):
            r["manifest_sha256"] = "2" * 64
            with self.assertRaises(ValueError):
                validate(manifest(), MANIFEST_SHA, r)
        r = result()
        r["files"][0]["sha256"] = "d" * 64
        with self.assertRaises(ValueError):
            validate(manifest(), MANIFEST_SHA, r)

    def test_failed_or_missing_sources_no_data(self):
        r = result()
        r["files"][0]["state"] = "OPEN_FAILED"
        with self.assertRaises(ValueError):
            validate(manifest(), MANIFEST_SHA, r)
        r = result()
        r["files"] = r["files"][:-1]
        with self.assertRaises(ValueError):
            validate(manifest(), MANIFEST_SHA, r)

    def test_only_exact_manifest_name(self):
        for n in ("9hdtestExtra","9HDtest","9hdvolvobus1","9ford_passenger"):
            r = result()
            r["files"][0]["probes"][0]["matched_names"] = [n]
            with self.subTest(n=n), self.assertRaises(ValueError):
                validate(manifest(), MANIFEST_SHA, r)

    def test_cell_role_and_declared_field_and_query(self):
        good = result()
        for change in ({"rows":["E p1 example"]}, {"field":"arbitrary"}, {"protocol":"9hdother"},
                       {"name_column":"other"}, {"rows":["secret password value"]}):
            r = copy.deepcopy(good)
            r["files"][0]["cells"][0].update(change)
            with self.subTest(change=change), self.assertRaises(ValueError):
                validate(manifest(), MANIFEST_SHA, r)

    def test_boundary_only_not_operation_binding(self):
        r = result()
        r["files"][0]["cells"][0]["rows"] = ["R s1 sample"]
        v = validate(manifest(), MANIFEST_SHA, r)
        self.assertEqual(v["readable_candidate_cells"][0]["roles"], {"R_PRE":1})
        self.assertEqual(v["new_exact_read_bindings"], 0)

    def test_column_selection_avoids_generic_and_sensitive(self):
        self.assertTrue(name_column("ProtocolData","Name"))
        self.assertTrue(name_column("OtherOrdinaryData","Prot"))
        self.assertFalse(name_column("OtherOrdinaryData","Name"))
        self.assertFalse(name_column("LicenseProtocol","Prot"))
        self.assertFalse(name_column("ProtocolData","Key"))

    def test_windows_contract_is_read_only_not_execution(self):
        p = Path(__file__).parent / "windows-autocom-capture" / "Inspect-AutocomSdf.ps1"
        s = p.read_text()
        self.assertIn("$b['Mode'] = 'Read Only'", s)
        self.assertIn("SELECT TABLE_NAME, COLUMN_NAME, DATA_TYPE FROM INFORMATION_SCHEMA.COLUMNS", s)
        self.assertIn("SELECT TOP 257", s)
        self.assertIn("Parameters.Add(", s)
        self.assertIn("$protocols.Contains($n)", s)
        self.assertIn("Copy-Item -LiteralPath", s)
        self.assertNotIn("Password']", s)
        self.assertNotIn("ExecuteNonQuery", s)
        self.assertNotIn("Invoke-Expression", s)


if __name__ == "__main__":
    unittest.main()
