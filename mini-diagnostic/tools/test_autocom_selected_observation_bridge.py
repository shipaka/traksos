"""Synthetic selection evidence; never a source of vehicle commands."""
import copy
import unittest

from autocom_selected_observation_bridge import correlate
from test_autocom_hd_er_intake import anchor_and_queue, KEY, OTHER, TRAILERS, VARIANT

R={"capture_sha256":"a"*64,"device":1,"tx":2,"rx":3,"operation":"read",
   "request_sha256":"b"*64,"reply_sha256":"c"*64}
E={**R,"tx":4,"rx":5,"operation":"erase"}
P={**R,"tx":6,"rx":7}
REPORT={"hd_full_keys":2,"trailer_reference_count":1,"live_authorization":False,
        "observations":[{**r,"status":s,"response_valid":v,"oem_full_profile_key":None,
                         "live_authorization":False}
                        for r,s,v in ((R,"RECORDED_CONTEXT",True),
                                      (E,"RECORDED_CONTEXT",True),(P,"PAIR_ONLY",False))]}
H={"scope":"HD","protocol":"9hdfixture","sim":"1","system_id":"AA","source_row":"001 / 1"}
H2={**H,"sim":"2","source_row":"001 / 3"}
T={"scope":"TRAILER","module_id":"fixture-trailer","variant":VARIANT,"source_ref":"fixture/1"}
SH="d"*64
CAT="e"*64


def selection(r,target):
    return {"observation":dict(r),"selected":copy.deepcopy(target)}


def manifest(*rows,source="f"*64):
    return ({"schema":1,"observation_report_sha256":SH,"catalog_sha256":CAT,
             "selections":list(rows)},source)


class SelectedObservationBridgeTest(unittest.TestCase):
    def examine(self,*manifests,report=REPORT,anchor=None):
        a,q=anchor or anchor_and_queue()
        return correlate(a,q,TRAILERS,report,manifests,SH,CAT)

    def test_baseline(self):
        r=self.examine()
        self.assertEqual(r["observation_states"],{"NO_SELECTION":3})
        self.assertEqual(r["hd_profiles"],2)
        self.assertEqual(r["hd_source_rows"],3)
        self.assertEqual(len(r["trailer_details"]),1)

    def test_exact_selection_and_operation_separate(self):
        r=self.examine(manifest(selection(R,H),selection(E,H2),selection(P,H)))
        d={x["profile_key"]:x for x in r["hd_details"]}
        self.assertEqual(d[KEY]["read"],{"DECLARED_CONTEXT_ONLY":1,"DECLARED_PAIR_ONLY":1})
        self.assertEqual(d[KEY]["erase"],{})
        self.assertEqual(d[OTHER]["erase"],{"DECLARED_CONTEXT_ONLY":1})
        self.assertFalse(r["live_authorization"])
        self.assertEqual(r["exact_oem_read_profiles_added"],0)
        self.assertEqual(r["exact_oem_erase_profiles_added"],0)

    def test_trailer_variant_never_promoted(self):
        r=self.examine(manifest(selection(E,T)))
        v=r["trailer_details"][0]["declared_variants"][0]
        self.assertEqual(v["erase"],{"DECLARED_CONTEXT_ONLY":1})
        self.assertEqual(v["read"],{})
        self.assertEqual(r["verified_trailer_variants_added"],0)

    def test_wrong_triple_or_row(self):
        for fields in ({"sim":"01"},{"source_row":"001 / 3"},{"protocol":"9HDFIXTURE"},
                       {"system_id":"aa"},{"protocol":"passenger"}):
            with self.subTest(fields=fields),self.assertRaises(ValueError):
                self.examine(manifest(selection(R,{**H,**fields})))

    def test_bad_observation_fingerprint_or_operation(self):
        for fields in ({"reply_sha256":"0"*64},{"capture_sha256":"0"*64},
                       {"operation":"erase"},{"tx":True},{"rx":99}):
            with self.subTest(fields=fields),self.assertRaises(ValueError):
                self.examine(manifest(selection({**R,**fields},H)))

    def test_conflict_retained_not_counted_as_context(self):
        r=self.examine(manifest(selection(R,H)),
                       manifest(selection(R,H2),source="0"*64))
        self.assertEqual(r["observation_states"]["CONFLICT"],1)
        for d in r["hd_details"]:
            self.assertEqual(d["read"],{"CONFLICT":1})

    def test_repeat_same_selection_counts_once(self):
        r=self.examine(manifest(selection(R,H)),manifest(selection(R,H),source="0"*64))
        self.assertEqual(r["observation_states"]["DECLARED_CONTEXT_ONLY"],1)
        self.assertEqual(r["declaration_count"],2)

    def test_duplicate_manifest_or_selection_rejected(self):
        m=manifest(selection(R,H))
        for args in ((m,m),(manifest(selection(R,H),selection(R,H)),)):
            with self.assertRaises(ValueError):
                self.examine(*args)

    def test_incomplete_trailer_variant_rejected(self):
        with self.assertRaises(ValueError):
            self.examine(manifest(selection(R,{**T,"variant":{**VARIANT,"software_revision":"unknown"}})))

    def test_stale_report_or_catalog_rejected(self):
        for k in ("observation_report_sha256","catalog_sha256"):
            m,s=manifest(selection(R,H));m[k]="0"*64
            with self.subTest(k=k),self.assertRaises(ValueError):
                self.examine((m,s))

    def test_duplicate_wire_location_and_authorized_report_rejected(self):
        for field,value in (("live_authorization",True),("oem_full_profile_key",KEY),("response_valid",False)):
            report=copy.deepcopy(REPORT);report["observations"][0][field]=value
            with self.subTest(field=field),self.assertRaises(ValueError):
                self.examine(report=report)
        report=copy.deepcopy(REPORT)
        report["observations"].append({**report["observations"][0],"request_sha256":"0"*64})
        with self.assertRaises(ValueError):
            self.examine(report=report)

    def test_report_count_mismatch(self):
        with self.assertRaises(ValueError):
            self.examine(report={**REPORT,"hd_full_keys":3})


if __name__=="__main__":
    unittest.main()
