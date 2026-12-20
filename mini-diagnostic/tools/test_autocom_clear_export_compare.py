import copy
import unittest
from autocom_clear_export_compare import compare,catalog_index,reject_duplicate_keys

A='a'*64; B='b'*64; SRC='c'*64; SRC2='d'*64
INDEX={A:{('049','10'),('050','11')},B:{('051','20')}}

def row(k=A,ref='049 / 10'):
    return {'profile_key':k,'source_row':ref,'status':'present',
            'context':{'transport':'fixture','route':'route A','scope':'memory A',
                       'conditions':['condition A'],'response_rules':['rule A']},
            'groups':{'pre':['before'],'erase':['operation'],'post':['after'],'read':['read']}}

def pack(*records,src=SRC):return {'schema':1,'source_sha256':src,'records':list(records)}

class ExportCompareTest(unittest.TestCase):
    def test_no_export(self):self.assertEqual(compare(INDEX,[])['states'],{'NO_EXPORT':2})
    def test_equal_erase_not_equal_context(self):
        a,b=row(),row(B,'051 / 20');b['context']['route']='route B'
        r=compare(INDEX,[pack(a,b)])
        self.assertEqual(r['equal_erase_row_groups'],[2]);self.assertEqual(r['equal_complete_context_groups'],[])
        self.assertFalse(r['live_authorization']);self.assertNotIn('operation',str(r))
    def test_identical_full_context_still_offline(self):
        r=compare(INDEX,[pack(row(),row(B,'051 / 20'))]);self.assertEqual(r['equal_complete_context_groups'],[2]);self.assertTrue(r['same_rows_are_not_interchangeability'])
    def test_conflicting_context_not_grouped(self):
        a=row();b=copy.deepcopy(a);b['groups']['post']=['other']
        r=compare(INDEX,[pack(a),pack(b,src=SRC2)]);self.assertEqual(r['states'],{'CONFLICT':1,'NO_EXPORT':1})
        self.assertIsNone(r['profiles_detail'][0]['full_context_fingerprint'])
    def test_shared_refs_with_conflict(self):
        a=row();b=row(A,'050 / 11');b['groups']['erase']=['different']
        self.assertEqual(compare(INDEX,[pack(a,b)])['states']['CONFLICT'],1)
    def test_unsupported_is_not_unknown_or_missing(self):
        a={'profile_key':A,'source_row':'049/10','status':'explicitly_unsupported'}
        b={'profile_key':B,'source_row':'051/20','status':'unknown'}
        self.assertEqual(compare(INDEX,[pack(a,b)])['states'],{'EXPLICIT_UNSUPPORTED_IN_EXPORT':1,'UNKNOWN_IN_EXPORT':1})
    def test_unknown_does_not_override_present(self):
        a={'profile_key':A,'source_row':'049/10','status':'unknown'}
        self.assertEqual(compare(INDEX,[pack(a),pack(row(),src=SRC2)])['states']['EXPORTED_ROWS_ONLY'],1)
    def test_wrong_profile_ref_rejected(self):
        with self.assertRaises(ValueError):compare(INDEX,[pack(row(A,'051 / 20'))])
    def test_missing_groups_conditions_or_read_rejected(self):
        for field in ('groups','context'):
            a=row();del a[field]
            with self.assertRaises(ValueError):compare(INDEX,[pack(a)])
        a=row();a['groups']['read']=[]
        with self.assertRaises(ValueError):compare(INDEX,[pack(a)])
    def test_duplicate_source_or_exact_row_rejected(self):
        for exports in ([pack(row()),pack(row())],[pack(row(),row())]):
            with self.assertRaises(ValueError):compare(INDEX,exports)
    def test_order_and_whitespace_distinguish_rows(self):
        a,b=row(),row(B,'051 / 20');a['groups']['erase']=['a','b'];b['groups']['erase']=['b','a']
        self.assertEqual(compare(INDEX,[pack(a,b)])['equal_erase_row_groups'],[])
        b['groups']['erase']=['a','b ']
        self.assertEqual(compare(INDEX,[pack(a,b)])['equal_erase_row_groups'],[])
    def test_catalog_duplicate_provenance(self):
        with self.assertRaises(ValueError):catalog_index([{'profile_key':A,'source_rows':'049 / 10'},{'profile_key':B,'source_rows':'049 / 10'}])
    def test_duplicate_json_keys(self):
        with self.assertRaises(ValueError):reject_duplicate_keys([('a',1),('a',2)])

if __name__=='__main__':unittest.main()
