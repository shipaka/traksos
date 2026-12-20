import struct
import unittest
from autocom_scan_mdb_inventory import (PAGE,OWNER,Record,parse_record,parse_database,window,
                                        inventory,check_previous_queue,digest,match_start,id_runs)


def encoded(s,compressed=True):
    return b'\xff\xfe'+s.encode('ascii') if compressed else s.encode('utf-16le')


def rec(r):
    fields=[encoded(r.init,False),encoded(r.system),encoded(r.prot),encoded(r.section)]
    data=struct.pack('<HII',6,int(r.sim),r.row)
    offsets=[]
    for value in fields:
        offsets.append(len(data));data+=value
    return data+struct.pack('<6H',len(data),*reversed(offsets),4)+b'\x3f'


def db_page(records,owner=OWNER):
    p=bytearray(PAGE);p[0]=1;p[1]=1;struct.pack_into('<I',p,4,owner);struct.pack_into('<H',p,12,len(records))
    end=PAGE
    for slot,r in enumerate(records):
        data=rec(r);end-=len(data);p[end:end+len(data)]=data;struct.pack_into('<H',p,14+slot*2,end)
    return bytes(p)


def db(*pages):
    h=bytearray(PAGE);h[:20]=b'\x00\x01\x00\x00Standard Jet DB\x00';struct.pack_into('<I',h,20,1)
    return bytes(h)+b''.join(pages)


def record(row,prot='9hdtest',sim='1',init='*',system='A1',section='061'):
    return Record(row,sim,init,system,prot,section)


def anchor(r):return {'row':str(r.row),'sim':r.sim,'init':r.init,'systemId':r.system,'prot':r.prot,'section':r.section,'group':'HD'}


def sample():
    rs=[record(1,'9hdold'),record(10,'9other',section='001'),record(11),record(12,'9other_new',section='001'),record(13)]
    return {r.row:r for r in rs},[anchor(rs[-1])]


class ScanMdbInventoryTest(unittest.TestCase):
    def test_exact_record_variable_offsets_and_encodings(self):
        r=record(42,prot='9hdfixture',sim='2',init='6*_1_500_*',system='1F40F2EF')
        self.assertEqual(parse_record(rec(r)),r)
    def test_zero_sim_and_comma_in_name(self):
        r=record(42,prot='9fixture_2,0l',sim='0',init='*')
        self.assertEqual(parse_record(rec(r)),r)
    def test_record_bad_offset_or_mask_or_charset(self):
        a=bytearray(rec(record(1)));a[-1]=0
        with self.assertRaises(ValueError):parse_record(a)
        a=bytearray(rec(record(1)));a[-5:-3]=b'\x09\x00'
        with self.assertRaises(ValueError):parse_record(a)
        a=bytearray(rec(record(1)));a[10]=0xff
        with self.assertRaises(ValueError):parse_record(a)
    def test_only_known_table_pages(self):
        r=record(5);rs,count=parse_database(db(db_page([r]),db_page([record(6)],owner=1)))
        self.assertEqual(rs,{5:r});self.assertEqual(count,1)
    def test_invalid_page_geometry_and_flagged_slot(self):
        for value in (1,0x8fa0):
            b=bytearray(db_page([record(5)]));struct.pack_into('<H',b,14,value)
            with self.assertRaises(ValueError):parse_database(db(bytes(b)))
    def test_duplicate_row_id_rejected(self):
        with self.assertRaises(ValueError):parse_database(db(db_page([record(5)]),db_page([record(5)])))
    def test_unrecognized_header_or_table(self):
        with self.assertRaises(ValueError):parse_database(b'\0'*PAGE*2)
        with self.assertRaises(ValueError):parse_database(db(db_page([record(1)],owner=1)))
    def test_exact_anchor_two_windows_and_old_only(self):
        rs,a=sample();prior,current,bounds=window(rs,a);self.assertEqual(bounds,(10,12,13))
        out,s=inventory(rs,prior,current,bounds)
        self.assertEqual(s['selected_window']['profiles'],2);self.assertEqual(s['older_only_profiles'],2)
        self.assertEqual(s['selected_hd']['profiles'],1);self.assertEqual(s['selected_other']['profiles'],1)
        self.assertTrue(all(x['live_profile_verified'] is False for x in out));self.assertEqual(len(out),4)
        self.assertNotIn('init',out[0]);self.assertEqual(s['selected_clear_rows_extracted'],0)
    def test_anchor_wrong_init_or_outside_window_rejected(self):
        rs,a=sample();a[0]['init']='modified'
        with self.assertRaises(ValueError):window(rs,a)
        rs,a=sample();a=[anchor(rs[11])]
        with self.assertRaises(ValueError):window(rs,a)
    def test_differing_hd_copies_rejected(self):
        rs,a=sample();rs[11]=record(11,prot='9hdnot_equal')
        with self.assertRaises(ValueError):window(rs,a)
    def test_previous_queue_exact_full_digest_and_refs(self):
        rs,a=sample();_,sel,_=window(rs,a);q=[{'profile_key':digest(rs[13].key),'source_rows':'061 / 13'}]
        check_previous_queue(sel,q)
        q[0]['source_rows']='061 / 11'
        with self.assertRaises(ValueError):check_previous_queue(sel,q)
    def test_exact_start_is_not_oem_binding(self):
        rows=[record(1,init='4B_07_81_A1_F0_3E'),record(2,init='4B_03_81_A1_F0_3E',prot='9second'),
              record(3,init='4B_03_81_A1_F1_3E',prot='9third'),record(4,prot='9fourth')]
        r=match_start(rows,'*64B_07_81_A1_F0_3E',0xA1,0xF0)
        self.assertEqual(r['exact_init_literal_profiles'],1);self.assertEqual(r['ignoring_outer_selector_profiles'],2)
        self.assertEqual(r['serial_target_tester_profiles'],2);self.assertEqual(r['literal_system_id_collisions'],4)
        self.assertFalse(r['exact_oem_binding_verified'])
    def test_id_runs(self):self.assertEqual(id_runs([6,1,2,4,5]),[(1,2),(4,6)])

if __name__=='__main__':unittest.main()
