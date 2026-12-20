"""Synthetic cohort/evidence fixtures. No vehicle requests."""
import unittest

from itertools import combinations
from unittest.mock import patch

from autocom_hd_operation_family_compare import minimum_representatives, report
from autocom_scan_mdb_inventory import digest
from test_autocom_hd_er_intake import op, export, VARIANT, TRAILERS

FIXTURES=(
    ("9hda","1","AA","fixture-init"),
    ("9hdb","1","AA","fixture-init"),
    ("9hda","2","BB","different"),
    ("9hdd","1","AA","*"),
    ("9hde","1","AA","*"),
)
KEYS=tuple(digest(k) for k in FIXTURES)


def inputs():
    a=[];q=[]
    for i,k in enumerate(FIXTURES,1):
        sec=f"{i:03d}";row=str(i)
        a.append(dict(group="HD",section=sec,row=row,prot=k[0],sim=k[1],
                      systemId=k[2],init=k[3]))
        q.append(dict(profile_key=digest(k),protocol=k[0],sim=k[1],catalog_system_id=k[2],
                      sections=sec,source_rows=f"{sec} / {row}",
                      clear_rows_state="PROFILE_ROW_SOURCE_UNRESOLVED",live_profile_verified="False"))
    return a,q


def hd(i,**ops):
    return {"scope":"HD","profile_key":KEYS[i],"source_row":f"{i+1:03d} / {i+1}",**ops}


def trailer(i,**ops):
    return {"scope":"TRAILER","module_id":"fixture-trailer",
            "variant":{**VARIANT,"software_revision":f"S{i}"},"source_ref":f"fixture/{i}",**ops}


class FamilyCompareTest(unittest.TestCase):
    def examine(self,*exports,details=False):
        a,q=inputs()
        return report(a,q,TRAILERS,exports,details)

    def test_exact_cohorts_and_missing_init_not_pooled(self):
        r=self.examine(details=True)
        a,b=r["same_name_distinct_full_key"],r["same_signature_distinct_name"]
        self.assertEqual(r["hd_profiles"],5)
        self.assertEqual(r["hd_missing_init"],2)
        self.assertEqual(a["multi_profile_groups"],1)
        self.assertEqual(b["multi_profile_groups"],1)
        self.assertEqual(a["all_distinct_pairs"],1)
        self.assertEqual(b["all_distinct_pairs"],1)
        self.assertEqual(r["representative_unique_pairs"],2)
        self.assertEqual(r["representative_unique_profiles"],3)
        self.assertEqual(set(r["remaining_full_keys"]),{KEYS[3],KEYS[4]})
        self.assertEqual(b["groups"][0]["profile_keys"],sorted([KEYS[0],KEYS[1]]))
        self.assertFalse(r["live_authorization"])

    def test_two_axis_context_and_body_equality_independent(self):
        diff=op()
        diff["context"]["route"]="fixture-different"
        r=self.examine(export(hd(0,read=op(),erase=op("erase")),
                              hd(1,read=op(),erase=op("erase","another-body")),
                              hd(2,read=diff)))
        a,b=r["same_name_distinct_full_key"],r["same_signature_distinct_name"]
        self.assertEqual(a["operation_pair_states"]["read"],{"EQUAL_BODY_DIFFERENT_CONTEXT":1})
        self.assertEqual(a["operation_pair_states"]["erase"],{"INSUFFICIENT_EVIDENCE":1})
        self.assertEqual(b["operation_pair_states"]["read"],{"EQUAL_EXPORTED_FULL_CONTEXT":1})
        self.assertEqual(b["operation_pair_states"]["erase"],{"DIFFERENT_EXPORTED_BODY":1})
        self.assertEqual(r["exact_live_profiles_added"],0)
        self.assertTrue(r["same_rows_are_not_interchangeability"])

    def test_conflicts_not_hidden(self):
        r=self.examine(export(hd(0,read=op()),hd(1,read=op())),
                       export(hd(0,read=op(selector="different")),src="1"*64))
        self.assertEqual(r["same_signature_distinct_name"]["operation_pair_states"]["read"],
                         {"CONFLICT":1})

    def test_unsupported_is_not_equal_command(self):
        r=self.examine(export(hd(0,erase={"status":"explicitly_unsupported"}),
                              hd(1,erase={"status":"explicitly_unsupported"}),
                              hd(2,erase=op("erase"))))
        self.assertEqual(r["same_signature_distinct_name"]["operation_pair_states"]["erase"],
                         {"BOTH_EXPLICIT_UNSUPPORTED":1})
        self.assertEqual(r["same_name_distinct_full_key"]["operation_pair_states"]["erase"],
                         {"DIFFERENT_EXPORTED_AVAILABILITY":1})
        self.assertEqual(r["hd_operation_states"]["read"],{"NO_EXPORT":5})

    def test_trailer_independent_exact_variant_comparison(self):
        r=self.examine(export(trailer(1,read=op()),trailer(2,read=op(selector="different"))))
        self.assertEqual(r["trailer_variants"]["within_module_pairs"],1)
        self.assertEqual(r["trailer_variants"]["operation_pair_states"]["read"],
                         {"DIFFERENT_EXPORTED_BODY":1})
        self.assertEqual(r["trailer_variants"]["operation_pair_states"]["erase"],
                         {"INSUFFICIENT_EVIDENCE":1})
        self.assertEqual(r["hd_operation_states"]["read"],{"NO_EXPORT":5})

    def test_ambiguous_source_rows_rejected(self):
        a,q=inputs();q[0]["source_rows"]=q[1]["source_rows"]
        with self.assertRaises(ValueError):
            report(a,q,TRAILERS,[])

    def test_exact_case_and_sim_keys_not_normalized(self):
        a,q=inputs();q[0]["sim"]="01"
        with self.assertRaises(ValueError):
            report(a,q,TRAILERS,[])

    def test_default_no_private_keys(self):
        r=self.examine()
        self.assertNotIn("representative_worklist",r)
        self.assertNotIn(KEYS[0],str(r))
        self.assertNotIn("fixture-init",str(r))

    def test_minimum_batch_matches_bruteforce(self):
        # Each synthetic profile belongs to at most one group on each axis.
        left={("A",):{"1","2","3"},("B",):{"4","5","6"},("C",):{"7","8","9"}}
        right={("X",):{"1","4","7"},("Y",):{"2","5","8"},("Z",):{"3","6","9"}}
        rows={k:{"sections":{k},"signature":("s","i","x")} for k in "123456789"}
        a,b,shared,minimum=minimum_representatives(left,right,rows)
        unique={p for pair in list(a.values())+list(b.values()) for p in pair}
        best=min(len(c) for n in range(len(rows)+1) for c in combinations(rows,n)
                 if all(len(set(c)&ps)>=2 for ps in list(left.values())+list(right.values())))
        self.assertEqual(len(unique),best)
        self.assertEqual(minimum,best)
        self.assertEqual(shared,6)
        self.assertEqual(minimum,6)

    def test_pair_limit_before_enumeration(self):
        with patch("autocom_hd_operation_family_compare.MAX_PAIRS",0),self.assertRaises(ValueError):
            self.examine()

    def test_all_unresolved_baseline(self):
        r=self.examine()
        for k in ("same_name_distinct_full_key","same_signature_distinct_name"):
            for o in ("read","erase"):
                self.assertEqual(r[k]["operation_pair_states"][o],{"INSUFFICIENT_EVIDENCE":1})
        self.assertEqual(r["trailer_exact_variants_in_exports"],0)
        self.assertEqual(r["declared_export_sources"],0)


if __name__=="__main__":
    unittest.main()
