import unittest
from autocom_can_address_audit import audit, classify, compare


def row(n, system, pattern="*", status="source_catalog_only", live="not_verified", group="synthetic", protocol="synthetic"):
    return {"source_record_id": str(n), "system_id_text": system,
            "init_pattern_observed": pattern, "evidence_status": status, "live_use": live, "brand_code": group, "protocol_name": protocol}


class AddressAuditTest(unittest.TestCase):
    def test_width(self):
        for text, expected in {
            "A8": "byte_label", "7FF": "11bit_shape", "800": "3digit_outside_11bit",
            "18DA55AA": "18DA_shape", "1CDA55AA": "1CDA_shape",
            "1F4055AA": "other_29bit_shape", "20DA55AA": "8digit_outside_29bit",
            "18DA55AA1": "opaque_width", "18DA55AA01": "opaque_width",
            "18DA55AZ": "invalid_text", " 18DA55AA": "invalid_text",
        }.items():
            with self.subTest(text=text):
                self.assertEqual(classify(text), expected)

    def test_pairs(self):
        for a,b,expected in [
            ("18DA55AA","18DAAA55","swapped_pair"),
            ("1CDA55AA","1CDAAA55","swapped_pair"),
            ("18da55aa","18DAAA55","swapped_pair"),
            ("18DA55AA","1CDAAA55","different_prefix"),
            ("18DA55AA","18DA55AA","same_direction"),
            ("18DA55AA","18DABB55","different_addresses"),
            ("18DA5555","18DA5555","unrecognized_explicit_shape"),
            ("18DB55AA","18DAAA55","unresolved_system_id"),
            ("AA","18DAAA55","short_label_matches_target"),
            ("55","18DAAA55","unresolved_system_id"),
            ("18DA55AA1","18DAAA55","unresolved_system_id"),
            ("1F4055AA","1F40AA55","unrecognized_explicit_shape"),
        ]:
            with self.subTest(a=a,b=b):
                self.assertEqual(compare(a,b),expected)

    def test_aggregate_distinct_and_no_live(self):
        rows=[row(1,"18DA55AA","6A_1_500_18DAAA55_*"),
              row(2,"18DA55AA"), row(3,"AA","6A_1_250_18DAAA55_*"),
              row(4,"18DA55AA1"),row(5,"18DA55AA","6A_1_500_18DAAA55_*_EXTRA")]
        out=audit(rows)
        self.assertEqual(out["rows"],5)
        self.assertEqual(out["unique_by_class"]["18DA_shape"],1)
        self.assertEqual(out["explicit_pattern_rows"],2)
        self.assertEqual(out["relation_counts"],{"short_label_matches_target":1,"swapped_pair":1})
        self.assertEqual(out["explicit_rate_field_counts"],{"250":1,"500":1})
        self.assertNotIn("18DA55AA",str(out))
        self.assertFalse(out["live_use"])
        self.assertFalse(out["installed_route_verified"])

    def test_catalog_only(self):
        for rows in ([row(1,"AA",status="observed")], [row(1,"AA",live="verified")],
                     [row(1,"AA"),row(1,"BB")], [row("","AA")]):
            with self.assertRaises(ValueError):
                audit(rows)

    def test_reuse_not_global_identity(self):
        out=audit([row(1,"18DA55AA",group="g1",protocol="p1"),
                   row(2,"18DA55AA",group="g2",protocol="p2"),
                   row(3,"18DA66AA",group="g2",protocol="p3"),
                   row(4,"1F4055AA",group="g3",protocol="other")])
        self.assertEqual(out["physical_shape_reuse"],{
            "unique_full_ids":2,"full_ids_in_multiple_catalog_groups":1,
            "unique_source_byte_shapes":1,"source_bytes_in_multiple_catalog_groups":1,
            "source_bytes_with_multiple_destination_values":1,
            "source_bytes_with_multiple_protocol_labels":1})
        self.assertFalse(out["ecu_identity_verified"])

    def test_other_prefix_never_promoted(self):
        out=audit([row(1,"1F4055AA","6A_1_500_1F40AA55_*")])
        self.assertEqual(out["relation_counts"],{"unrecognized_explicit_shape":1})


if __name__ == "__main__":
    unittest.main()
