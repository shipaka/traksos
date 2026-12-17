import unittest
from autocom_init_group_audit import (physical_header, classify_init, compare_label,
    summarize, candidate_count, capture_summary)


def row(n, system="A9", init="*", sim="1", protocol="synthetic", scope="001", **kw):
    d=dict(source_record_id=str(n), brand_code=scope, system_id_text=system,
           sim_index=sim, protocol_name=protocol, init_pattern_observed=init,
           evidence_status="source_catalog_only", live_use="not_verified")
    d.update(kw)
    return d


def frame(n=1, raw="*64B_07_81_22_55_99", prefix="*64B_07"):
    return {"Кадр OUT":str(n), "Префикс CDP+":prefix, "Формат":"0x81",
            "Цель":"0x22", "Источник":"0x55", "Сервис":"0x99",
            "Длина с сервисом":"1", "Исходный запрос без CR":raw}


class InitAuditTests(unittest.TestCase):
    def test_header_embedded_separate(self):
        for text, mode in [("81_22_55_99","embedded"),("80_22_55_01_99","separate")]:
            h=physical_header(text.split("_"))
            self.assertEqual(h["length_field"],mode)
            self.assertEqual(h["target"],"22")
            self.assertEqual(h["tester"],"55")
            self.assertEqual(h["length"],1)
    def test_reject_wrong_structure(self):
        for text in ["81_22_55", "82_22_55_99", "81_22_55_99_00", "C1_22_55_99",
                     "01_22_55_99", "80_22_55_00", "81_22_22_99", "81_22_55_GG"]:
            with self.subTest(text=text):
                self.assertIsNone(physical_header(text.split("_")))
    def test_init_classes(self):
        cases={"*":"missing_placeholder","6*_1_500_*":"can_shape_wildcard",
               "68_1_250_*":"can_shape_wildcard","6A_1_250_18DA5522_*":"can_shape_explicit_id_wildcard",
               "6A_1_250_18DA5522":"unresolved_can_shape",
               "4B_03_81_22_55_99":"serial_shape","4B_03_82_22_55_99":"invalid_serial_shape",
               "unknown":"unresolved_other"}
        for k,v in cases.items():
            self.assertEqual(classify_init(k),v)
    def test_label_not_truncated(self):
        h=physical_header("81_22_55_99".split("_"))
        self.assertEqual(compare_label("22",h),"exact_byte_label")
        self.assertEqual(compare_label("22A",h),"longer_label_prefix_matches")
        self.assertEqual(compare_label("22AA",h),"unresolved_label")
        self.assertEqual(compare_label("A22",h),"unresolved_label")
    def test_ambiguity_after_more_fields(self):
        rows=[row(1,protocol="p1"),row(2,protocol="p2"),row(3,init="4B_03_81_22_55_99",sim="2",protocol="p3"),
              row(4,init="4B_03_81_22_55_99",sim="3",protocol="p4")]
        a=summarize(rows)
        g=a["grouping_all"]
        self.assertEqual(g["scope_system"]["ambiguous_rows"],4)
        self.assertEqual(g["scope_system_init"]["ambiguous_rows"],4)
        self.assertEqual(g["scope_system_init_sim"]["ambiguous_rows"],2)
        self.assertEqual(a["grouping_placeholders"]["scope_system"]["ambiguous_rows"],2)
        self.assertFalse(a["live_use"])
    def test_sim_is_not_unique_protocol_identity(self):
        a=summarize([row(1,sim="1"),row(2,sim="2"),row(3,sim="3",protocol="p2")])
        self.assertEqual(a["same_literal_profile_sim"]["groups"],2)
        self.assertEqual(a["same_literal_profile_sim"]["groups_with_multiple_sim_values"],1)
        self.assertEqual(a["same_literal_profile_sim"]["group_counts_by_distinct_sim_values"],{1:1,2:1})
        self.assertFalse(a["live_use"])
    def test_literal_candidate_filter(self):
        rows=[row(1,protocol="p1"),row(2,protocol="p2",init="6*_1_500_*"),
              row(3,protocol="p3",system="0A9"),row(4,protocol="p4",scope="002")]
        self.assertEqual(candidate_count(rows,"001","A9")["distinct_protocol_labels"],2)
        a=candidate_count(rows,"001","A9",init="*")
        self.assertEqual(a["state"],"one_catalog_label")
        self.assertEqual(a["placeholder_rows"],1)
        self.assertFalse(a["route_verified"])
        self.assertFalse(a["identity_verified"])
        self.assertEqual(candidate_count(rows,"001","A9",sim="01")["state"],"no_catalog_match")
        self.assertEqual(candidate_count(rows,"001","*")["state"],"no_catalog_match")
    def test_duplicate_bad_status_rejected(self):
        for r in [[row(1),row(1)], [row(1,live_use="verified")], [row(1,scope="1")],
                  [row(1,protocol="a\nb")], []]:
            with self.assertRaises(ValueError):
                summarize(r)
    def test_capture_is_structural_only(self):
        out=capture_summary([frame(),frame(2,raw="*644_07_81_22_55_99",prefix="*644_07")])
        self.assertEqual(out["selected_starts"],2)
        self.assertEqual(out["tester_field_counts"],{"55":2})
        self.assertFalse(out["physical_route_verified"])
    def test_capture_derived_columns_must_agree(self):
        bad=frame();bad["Цель"]="0x21"
        for rows in ([bad],[frame(),frame()], [frame(raw="*64B_07_83_22_55_99")],
                     [frame(raw="*644_07_81_22_55_99")]):
            with self.assertRaises(ValueError):
                capture_summary(rows)
    def test_aggregate_never_exports_protocol_or_raw_template(self):
        a=summarize([row(1,protocol="PRIVATE_LABEL",init="4B_03_81_22_55_99")])
        self.assertNotIn("PRIVATE_LABEL",str(a))
        self.assertNotIn("4B_03_81_22_55_99",str(a))


if __name__ == "__main__":
    unittest.main()
