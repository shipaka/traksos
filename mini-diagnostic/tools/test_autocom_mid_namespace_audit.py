import csv
from pathlib import Path
import tempfile
import unittest

from autocom_mid_namespace_audit import audit, classify, COLUMNS


class MidAuditTests(unittest.TestCase):
    def test_explicit_legacy_name_token(self):
        for name,val,mid in [("8hdvolvomId128_engine","80",128),
                             ("9hdren_mid136_brakes","88",136),
                             ("9hdvolvobus_aux_mid164_1","a4",164),
                             ("9hdrenaultmid233_example","E9",233)]:
            self.assertEqual(classify(name,val),("equal",mid))

    def test_same_id_is_not_universal(self):
        for name in ("9hdman_example","9hdmb_example","test_mid164",
                     "9hdvolvobusother_mid164"):
            self.assertEqual(classify(name,"A4"),("outside_name_family",None))

    def test_no_explicit_token(self):
        for name in ("9hdvolvo_engine","9hdvolvo_xmid128","9hdren_mid128suffix"):
            self.assertEqual(classify(name,"80"),("no_explicit_mid",None))

    def test_differing_id_and_number_shape(self):
        self.assertEqual(classify("8hdvolvomID128_x","128"),("not_hex_byte",128))
        self.assertEqual(classify("8hdvolvomID128_x","81"),("different",128))
        self.assertEqual(classify("8hdvolvomID128_x","18DAF180"),("not_hex_byte",128))

    def test_conflict_and_invalid_mid(self):
        self.assertEqual(classify("9hdren_mid128_mid136","80"),("ambiguous_mid",None))
        for value in ("127","256","0128","999999999999"):
            self.assertEqual(classify("9hdren_mid"+value,"80"),("invalid_mid",None))

    def fixture(self, path, rows):
        with path.open("w",encoding="utf-8-sig",newline="") as f:
            writer=csv.DictWriter(f,fieldnames=sorted(COLUMNS),delimiter=";")
            writer.writeheader()
            for n,name,system,live in rows:
                writer.writerow(dict(source_record_id=n,brand_code="001",
                    system_id_text=system,sim_index="1",protocol_name=name,
                    init_pattern_observed="*",evidence_status="source_catalog_only",
                    live_use=live))

    def test_aggregate_retains_no_raw_names_and_no_authorization(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"test.csv"
            self.fixture(p,[("1","9hdren_mid128_private","80","not_verified"),
                            ("2","9hdvolvo_mid136","88","not_verified"),
                            ("3","9hdmb_test","A4","not_verified")])
            r=audit(p)
            self.assertEqual(r["states"],{"equal":2,"outside_name_family":1})
            self.assertEqual(r["distinct_valid_explicit_mid_count"],2)
            self.assertNotIn("private",str(r))
            self.assertFalse(r["route_authorized"])
            self.assertFalse(r["verified_wire_protocol"])

    def test_reject_duplicate_and_promoted_evidence(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"test.csv"
            row=("1","9hdren_mid128","80","not_verified")
            self.fixture(p,[row,row])
            with self.assertRaises(ValueError):audit(p)
            self.fixture(p,[("1","9hdren_mid128","80","verified")])
            with self.assertRaises(ValueError):audit(p)


if __name__=="__main__":
    unittest.main()
