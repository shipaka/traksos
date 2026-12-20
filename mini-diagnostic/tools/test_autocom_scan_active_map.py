import struct
import unittest

from autocom_scan_active_map import active_table, migrate, queue_refs, PAGE, OWNER
from autocom_scan_mdb_inventory import inventory, window
from test_autocom_scan_mdb_inventory import db, db_page, record, anchor


def raw_page(rows,owner=0):
    p=bytearray(PAGE);p[0]=1;p[1]=1
    struct.pack_into("<I",p,4,owner)
    struct.pack_into("<H",p,12,len(rows))
    end=PAGE
    for i,r in enumerate(rows):
        end-=len(r);p[end:end+len(r)]=r
        struct.pack_into("<H",p,14+2*i,end)
    return bytes(p)


def fixture(*,declared=3,map_flag=0,map_owner=0,map_idx=326,active_owner=OWNER):
    # Historical physical row 10, logical active rows 11..13. Row 11
    # duplicates the full anchored key of 13 but retains distinct provenance.
    rows=[record(10,"9other_old",section="001"),record(11),
          record(12,"9other_new",section="001"),record(13)]
    pages=[bytes(PAGE)]*326
    table=bytearray(PAGE);table[0]=2
    struct.pack_into("<I",table,16,declared)
    struct.pack_into("<H",table,45,6)
    table[55:59]=bytes([0])+int(324).to_bytes(3,"little")
    pages[322]=bytes(table)
    start=320
    bitmap=bytearray(6)
    bitmap[0]=map_flag
    struct.pack_into("<I",bitmap,1,start)
    bitmap[5]=1<<(map_idx-start)
    pages[323]=raw_page([bytes(bitmap)],map_owner)
    pages[324]=db_page(rows[:1])
    pages[325]=db_page(rows[1:],active_owner)
    byid={r.row:r for r in rows}
    previous,selected,bounds=window(byid,[anchor(rows[-1])])
    q,_=inventory(byid,previous,selected,bounds)
    return db(*pages),[anchor(rows[-1])],[{k:str(v) for k,v in x.items()} for x in q]


class ActiveMapTest(unittest.TestCase):
    def test_map_only_active_and_migration_same_keys(self):
        data,a,q=fixture()
        active,s=active_table(data)
        self.assertEqual(set(active),{11,12,13})
        self.assertEqual(s["mapped_pages"],1)
        out,report=migrate(data,a,q)
        self.assertEqual(len(out),2)
        self.assertEqual(report["outside_map_records"],1)
        self.assertEqual(report["additional_active_row_ids"],[11])
        self.assertEqual(report["updated_profile_source_refs"],1)
        self.assertEqual(report["excluded_older_only_profiles"],1)
        self.assertTrue(all(x["source_membership"]=="ACTIVE_TABLE_MAP" for x in out))
        self.assertEqual(next(x for x in out if x["protocol"]=="9hdtest")["source_rows"],"061 / 11 | 061 / 13")
        self.assertTrue(all(x["live_profile_verified"]=="False" for x in out))

    def test_mapped_row_count_mismatch(self):
        data,_,_=fixture(declared=4)
        with self.assertRaises(ValueError):active_table(data)

    def test_bad_map_owner_type_or_page(self):
        for kwargs in ({"map_flag":1},{"map_owner":1},{"map_idx":327},{"active_owner":1}):
            with self.subTest(kwargs=kwargs), self.assertRaises(ValueError):
                active_table(fixture(**kwargs)[0])

    def test_invalid_prior_ref_or_key(self):
        data,a,q=fixture()
        item=next(x for x in q if x["catalog_state"]=="ANCHOR_WINDOW")
        item["source_rows"]="001 / 10"
        with self.assertRaises(ValueError):migrate(data,a,q)
        data,a,q=fixture()
        item=next(x for x in q if x["catalog_state"]=="ANCHOR_WINDOW")
        item["sim"]="99"
        with self.assertRaises(ValueError):migrate(data,a,q)

    def test_no_silent_downgrade_of_export_evidence(self):
        data,a,q=fixture()
        next(x for x in q if x["catalog_state"]=="ANCHOR_WINDOW")["clear_rows_state"]="EXPORTED_ROWS_ONLY"
        with self.assertRaises(ValueError):migrate(data,a,q)

    def test_duplicate_refs_across_keys(self):
        with self.assertRaises(ValueError):
            queue_refs([{"profile_key":"a","source_rows":"001 / 1"},
                        {"profile_key":"b","source_rows":"001 / 1"}])


if __name__=="__main__":
    unittest.main()
