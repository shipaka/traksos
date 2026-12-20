"""Synthetic catalog/name fixtures, no vendor command data."""
import hashlib
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import zipfile

from autocom_commercial_nonhd_audit import profile_clue, resource_clue, validate_active, names, mapping, report
from autocom_scan_mdb_inventory import Record, groups, digest


def fixture():
    records = [
        Record(1, "1", "*", "A", "8ford_pcm_transit_sel", "006"),
        Record(2, "1", "*", "A", "8ford_pcm_transit_sel", "007"),
        Record(3, "2", "*", "A", "8ford_pcm_transit_sel", "006"),
        Record(4, "1", "*", "B", "9ford_pcm_transit_tourneo_connect", "006"),
        Record(5, "1", "*", "C", "8mb_trailer_x_sel", "009"),
        Record(6, "1", "*", "A", "9hdmb_example", "049"),
        Record(7, "1", "*", "A", "9toy_masterswitch_1", "018"),
    ]
    queue = []
    for k, rr in groups(records).items():
        queue.append({"profile_key": digest(k), "protocol": k[0], "sim": k[1],
                      "catalog_system_id": k[2], "init_sha256": hashlib.sha256(k[3].encode()).hexdigest(),
                      "init_family": "*", "catalog_scope": "HD_PREFIX" if rr[0].hd else "OTHER_CATALOG",
                      "sections": " | ".join(sorted({r.section for r in rr})),
                      "source_rows": " | ".join(f"{r.section} / {r.row}" for r in rr),
                      "source_membership": "ACTIVE_TABLE_MAP", "clear_rows_state": "NO_EXPORT",
                      "live_profile_verified": "False"})
    return {r.row: r for r in records}, queue


class NonHdAuditTest(unittest.TestCase):
    def test_explicit_model_and_mixed_scope(self):
        for proto, model in (("9ford_pcm_transit_connect_xvga", ("Ford", "Transit")),
                             ("9ren_trafic3_udcm_01", ("Renault", "Trafic")),
                             ("9mb_cbc447_vito", ("Mercedes-Benz", "Vito")),
                             ("9vag_15_crafter2_1", ("Volkswagen", "Crafter"))):
            self.assertEqual(profile_clue(proto), ("MODEL_NAME_ONLY_MIXED_USE_POSSIBLE", model))

    def test_exclude_tourneo_tow_and_fuzzy_name(self):
        self.assertEqual(profile_clue("9ford_pcm_transit_tourneo_connect_xuga")[0], "EXCLUDED_TOURNEO")
        self.assertEqual(profile_clue("8mb_trailer_x_sel")[0], "EXCLUDED_TOW_MODULE_AMBIGUITY")
        for p in ("9toy_masterswitch_1", "9ford_transition_x", "9hdmb_truck", "9vag_noncrafter_1"):
            self.assertIsNone(profile_clue(p)[1])

    def test_resource_names_no_generic_or_passenger_inference(self):
        self.assertEqual(resource_clue("fal_ducato_ecm_unit"), ("Fiat", "Ducato"))
        self.assertEqual(resource_clue("ren_servicereset_traficii_2"), ("Renault", "Trafic"))
        self.assertEqual(resource_clue("vag_ad_blue_crafter_4039"), ("Volkswagen", "Crafter"))
        for n in ("mercedes_vito_viano_f1", "ford_transit_tourneo", "bmw_dynamic_drive", "toy_masterswitch",
                  "psa_passenger", "hd_daf_model"):
            self.assertIsNone(resource_clue(n))

    def test_active_full_keys_preserved(self):
        active, q = fixture()
        r = report(active, q, [], [])
        self.assertEqual(r["active_keys"], 6)
        self.assertEqual(r["active_source_rows"], 7)
        self.assertEqual(r["candidate_keys"], 2)
        self.assertEqual(r["candidate_protocol_names"], 1)
        self.assertEqual(r["candidate_source_rows"], 3)
        self.assertEqual(r["classification"]["HD_PREFIX_EXCLUDED_FROM_THIS_PASS"], 1)
        self.assertTrue(all(not x["live_authorization"] and x["read_state"] == "NO_EXPORT" for x in r["profile_candidates"]))

    def test_reject_incomplete_duplicate_or_changed_queue(self):
        active, q = fixture()
        for bad in (q[:-1], q + [q[0]], [{**q[0], "source_rows": "006 / 1"}] + q[1:],
                    [{**q[0], "sim": "2"}] + q[1:], [{**q[0], "catalog_scope": "HD_PREFIX"}] + q[1:],
                    [{**q[0], "clear_rows_state": "EXPORTED_ROWS_ONLY"}] + q[1:],
                    [{**q[0], "live_profile_verified": "True"}] + q[1:],
                    [{**q[0], "source_membership": "PHYSICAL"}] + q[1:]):
            with self.subTest(bad=bad[0]), self.assertRaises(ValueError):
                validate_active(active, bad)

    def test_directory_only_and_no_unmapped_claim(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            p = root / "map.txt"
            p.write_text("ford_transit_x=91\nford_transit_y=92=7\nother=33\n")
            z = root / "help.zip"
            with zipfile.ZipFile(z, "w") as a:
                a.writestr("ford_transit_x.html", b"\xff")
                a.writestr("ford_transit_unmapped.html", b"\xff")
                a.writestr("unrelated_passenger.html", b"\xff")
            with patch.object(zipfile.ZipFile, "open", side_effect=AssertionError("Payload opened")):
                h = names(z, False, mapping(p))
            self.assertEqual(len(h), 2)
            self.assertEqual([x["resource_id"] for x in h], ["", "91"])
            self.assertTrue(all(not x["exact_ecu_binding"] for x in h))

    def test_duplicate_selected_help_and_map_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            root = Path(d)
            z = root / "h.zip"
            with zipfile.ZipFile(z, "w") as a:
                a.writestr("ford_transit_x.html", "test")
                a.writestr("Ford_Transit_X.html", "test")
            with self.assertRaises(ValueError):
                names(z, False, {})
            p = root / "map.txt"
            p.write_text("ford_transit_x=1\nFord_Transit_X=2\n")
            with self.assertRaises(ValueError):
                mapping(p)

    def test_plug_size_copies_and_model_only_links(self):
        with tempfile.TemporaryDirectory() as d:
            z = Path(d) / "p.zip"
            with zipfile.ZipFile(z, "w") as a:
                for n in ("Plugs/ford_transit_2000_f1.acb", "Large_Plugs/ford_transit_2000_f1.acb",
                          "Plugs/mercedes_vito_viano_f1.acb", "Plugs/peugeot_boxer_f1.acb"):
                    a.writestr(n, b"opaque")
            with patch.object(zipfile.ZipFile, "open", side_effect=AssertionError("Payload opened")):
                p = names(z, True, {})
            self.assertEqual(len(p), 2)
            active, q = fixture()
            r = report(active, q, [], p)
            by_model = {x["model_clue"]: x for x in r["model_rows"]}
            self.assertEqual(by_model["Transit"]["full_keys"], 2)
            self.assertEqual(by_model["Boxer"]["full_keys"], 0)
            self.assertEqual(by_model["Transit"]["exact_read_bindings"], 0)
            self.assertEqual(by_model["Transit"]["exact_erase_bindings"], 0)


if __name__ == "__main__":
    unittest.main()
