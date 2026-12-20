import unittest
from autocom_clear_profile_matrix import build,read_csv

def scan(section,row,prot="hd_A",sysid="A4",sim="1",init="candidate"):
    return {"section":section,"row":row,"prot":prot,"systemId":sysid,"sim":sim,"init":init,"group":"HD"}
def cat(refs,prot="hd_A",sysid="A4",sim="1"):
    return {"Раздел и строка Scan":refs,"Протокол":prot,"ID каталога":sysid,"Sim":sim}


class ProfileMatrixTest(unittest.TestCase):
    def test_same_profile_shared_sections_counts_once(self):
        out,s=build([scan("001","1"),scan("002","2")],[cat("001 / 1 | 002 / 2")],{}, {})
        self.assertEqual(s["distinct_profiles"],1)
        self.assertEqual(s["source_rows"],2)
        self.assertEqual(s["section_counts"]["001"]["profiles"],1)
        self.assertEqual(s["section_counts"]["002"]["profiles"],1)
        self.assertEqual(out[0]["clear_rows_state"],"PROFILE_ROW_SOURCE_UNRESOLVED")

    def test_exact_name_match_is_only_candidate_not_verified(self):
        out,s=build([scan("001","1")],[cat("001 / 1")],{"hd_a":["hd_a.acb"]},{"hd_a":["hd_a.html"]})
        self.assertEqual(out[0]["exact_plug_name_matches"],1)
        self.assertEqual(out[0]["clear_rows_state"],"ARCHIVE_NAME_CANDIDATE_ONLY")
        self.assertFalse(out[0]["live_profile_verified"])
        self.assertEqual(s["clear_rows_verified"],0)

    def test_literal_target_is_collision_not_actros_mapping(self):
        out,s=build([scan("001","1")],[cat("001 / 1")],{}, {})
        self.assertTrue(out[0]["observed_actros_literal_collision"])
        self.assertEqual(s["actros_exact_profile_binding_verified"],0)

    def test_differing_init_preserved_as_distinct_keys_without_raw_command(self):
        out,s=build([scan("001","1",init="first"),scan("001","2",init="second")],
            [cat("001 / 1"),cat("001 / 2")],{}, {})
        self.assertEqual(s["distinct_profiles"],2)
        self.assertNotEqual(out[0]["profile_key"],out[1]["profile_key"])
        self.assertNotIn("init",out[0])
        self.assertNotIn("first",str(out[0]))

    def test_incomplete_or_wrong_provenance_rejected(self):
        rows=[scan("001","1"),scan("002","2")]
        for catalog in (
                [cat("001 / 1")],
                [cat("001 / 1 | 002 / 2",prot="wrong")],
                [cat("001 / 1 | 002 / 2"),cat("001 / 1 | 002 / 2")],
                [cat("001 / 1 | 001 / 1 | 002 / 2")]):
            with self.assertRaises(ValueError):build(rows,catalog,{},{})

    def test_mixed_profiles_in_one_catalog_row_rejected(self):
        with self.assertRaises(ValueError):
            build([scan("001","1"),scan("002","2",sim="2")],[cat("001 / 1 | 002 / 2")],{},{})

    def test_duplicate_source_row_rejected(self):
        with self.assertRaises(ValueError):
            build([scan("001","1"),scan("001","1")],[cat("001 / 1")],{},{})

    def test_unknown_or_missing_csv_fields_rejected(self):
        for text in ("different\n1","wanted;other\n1","wanted;wanted\n1;2"):
            with self.assertRaises(ValueError):read_csv(text,["wanted"])


if __name__=="__main__":
    unittest.main()
