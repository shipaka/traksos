import sqlite3
import unittest
from mini_oem_exact import compare, GEN1, GEN4, parsed

class ExactBridge(unittest.TestCase):
    def fixtures(self):
        index=sqlite3.connect(':memory:')
        index.execute('create table items(brand,article,number)')
        index.execute('create table comparison13(brand,article,number)')
        reserve=sqlite3.connect(':memory:')
        reserve.execute('create table makes(id,make)')
        reserve.execute('create table directory(make_id,number)')
        return index,reserve

    def test_numeric_collision_across_brand_and_duplicate_variant_hold(self):
        idx, res=self.fixtures()
        idx.execute("insert into items values('Other','810001101','810001101')")
        res.execute("insert into makes values(1,'OtherBrand')")
        res.execute("insert into directory values(1,'810001102')")
        rows={('HALDEX','810001101'):{('EB+ Gen1','ECU','',GEN1,'MiniPartCatalog.kt')},
              ('HALDEX','810001102'):{('EB+ Gen1','ECU','',GEN1,'MiniPartCatalog.kt')},
              ('HALDEX','810003101'):{('EB+ Gen1','ECU','',GEN1,'MiniPartCatalog.kt'),('EB+ Gen2','REFERENCE','',GEN1,'CatalogModuleParts.kt')},
              ('HALDEX','810004101'):{('EB+ Gen1','ASSEMBLY','',GEN1,'MiniPartCatalog.kt')},
              ('HALDEX','820007141'):{('EB+ Gen2','REFERENCE','',GEN1,'CatalogModuleParts.kt')}}
        result,stats=compare(rows,idx,res)
        self.assertEqual([x['article'] for x in result],['810004101'])
        self.assertEqual(stats['existing_number_hold'],2)
        self.assertEqual(stats['ambiguous_hold'],1)
        self.assertEqual(stats['unverified_or_rights_hold'],1)

    def test_no_truck_or_secondary_or_invalid_reference_import(self):
        data='\n'.join(f'row("Haldex",VehicleKind.{kind},"{n}","EB+ Gen1",PartRole.ECU,"","{GEN1}",PartEvidence.{e})'
          for kind,n,e in [('TRUCK','810001101','OEM'),('TRAILER','810001102','SECONDARY'),('TRAILER','810004101','OEM')])
        self.assertEqual(list(parsed(data,'CatalogModulePart("8","haldex-eb1","","'+GEN4+'")')), [('HALDEX','810004101')])
if __name__=='__main__':unittest.main()
