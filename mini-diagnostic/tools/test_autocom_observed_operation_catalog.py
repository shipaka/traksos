import copy
import csv
import tempfile
import unittest
from pathlib import Path

from autocom_observed_operation_catalog import (
    catalog_crosscheck,catalog_pairs,summarize,private_csv,
)
from test_autocom_hd_er_intake import anchor_and_queue
from test_autocom_clear_recorded_index import (
    observations,full,PROFILES,OPEN,READ,CLEAR,CLOSE,BEFORE,AFTER,ACK,
)


def fresh_fixture():
    a,q=anchor_and_queue()
    keys={}
    for x in a:
        k=(x["prot"],x["sim"],x["systemId"],x["init"])
        keys.setdefault(k,set()).add(x["section"])
    fresh=[]
    for k,s in keys.items():
        fresh.append(dict(zip(("Protocol","Sim","SystemId","Init","Разделы","Из 205",
                               "По имени","Имя + Sim","Имя + ID","Имя + Sim + ID"),
                               (*k,",".join(sorted(s)),"0","2","1","2","1"))))
    return a,q,fresh


def export_pairs(seq):
    return [{"capture":"fixture.pcap","capture_sha256":"a"*64,**e,
             "oem_full_profile_key":None,"live_authorization":False}
            for e in catalog_pairs(observations(seq),PROFILES)]


class CatalogCrosscheckTest(unittest.TestCase):
    def test_exact_fresh_index(self):
        r=catalog_crosscheck(*fresh_fixture())
        self.assertEqual(r["hd_full_keys"],2)
        self.assertEqual(r["hd_source_rows"],3)
        self.assertEqual(r["unique_full_triple"],2)
        self.assertEqual(r["unique_name"],0)
        self.assertFalse(r["catalog_selection_is_ecu_identity"])

    def test_missing_and_duplicate(self):
        a,q,f=fresh_fixture()
        for subset in (f[:1],f+[f[0]]):
            with self.assertRaises(ValueError):
                catalog_crosscheck(a,q,subset)

    def test_sections_and_init_and_counts(self):
        a,q,f=fresh_fixture()
        for k,bad in (("Разделы","009"),("Init","different"),("Имя + Sim + ID","2")):
            v=copy.deepcopy(f);v[0][k]=bad
            with self.subTest(field=k),self.assertRaises(ValueError):
                catalog_crosscheck(a,q,v)


class ObservedCatalogTest(unittest.TestCase):
    def test_independent_read_and_erase(self):
        rows=export_pairs(full())
        r=summarize(rows)
        self.assertEqual(r["operations"]["read"]["observed_pairs"],2)
        self.assertEqual(r["operations"]["read"]["context_pairs"],2)
        self.assertEqual(r["operations"]["erase"]["context_pairs"],1)
        self.assertNotIn(READ,str(r))
        self.assertNotIn(CLEAR,str(r))
        self.assertEqual(r["exact_oem_read_profiles_added"],0)
        self.assertFalse(r["live_authorization"])

    def test_all_repeat_reads_counted_even_without_context_reference(self):
        seq=full()[:3]+[(READ,BEFORE)]+full()[3:]
        r=summarize(export_pairs(seq))
        self.assertEqual(r["operations"]["read"]["observed_pairs"],3)
        self.assertEqual(r["operations"]["read"]["context_pairs"],2)
        self.assertEqual(sum(x["status"]=="PAIR_ONLY" for x in r["observations"]),1)

    def test_first_and_post_same_pair_not_double_counted(self):
        rows=export_pairs([(OPEN,"*2"),(CLEAR,ACK),(READ,AFTER),(CLOSE,"*1")])
        r=summarize(rows)
        self.assertEqual(r["operations"]["read"]["observed_pairs"],1)
        self.assertEqual(next(x for x in rows if x["operation"]=="read")["observed_context"],
                         ["FIRST_LIST","POST_ERASE_LIST"])

    def test_bad_reply_not_valid(self):
        rows=export_pairs([(OPEN,"*2"),(READ,"*!"),(CLOSE,"*1")])
        self.assertFalse(rows[0]["response_valid"])
        self.assertEqual(rows[0]["status"],"PAIR_ONLY")

    def test_duplicate_source_ref_rejected(self):
        rows=export_pairs(full())
        with self.assertRaises(ValueError):
            summarize(rows+rows)

    def test_private_export_is_observation_not_live(self):
        rows=export_pairs(full())
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"private.csv"
            private_csv(p,rows)
            with p.open(encoding="utf-8-sig",newline="") as f:
                out=list(csv.DictReader(f,delimiter=";"))
            self.assertEqual(len(out),3)
            self.assertTrue(all(x["evidence_scope"]=="RECORDED_PAIR_ONLY_NOT_REPLAY" and
                                x["live_authorization"]=="False" and not x["oem_full_profile_key"] for x in out))
            with self.assertRaises(FileExistsError):
                private_csv(p,rows)


if __name__=="__main__":
    unittest.main()
