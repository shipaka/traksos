import sqlite3
import unittest
from pack_batch21 import clean_index, hard_nontruck, explicit_truck, nontruck_reason, protected_groups, model_payload


def app(make, series, brand, article, group=''):
    return (make, series, series, '', '', group, brand, article)


class CommercialScope(unittest.TestCase):
    def test_explicit_bus_and_passenger_not_light_commercial(self):
        for make,series in [('Isuzu','Trooper UBS52'),('Mercedes-Benz','CITARO EURO 3'),
                ('Mercedes-Benz','Sprinter 311 CDI Passageiro'),('Volvo','B10M Mk2'),
                ('MAN','LION’S COACH'),('IVECO BUS','MIDYS'),('Setra','S315 UL'),
                ('Nissan','Civilian'),('Mitsubishi','Rosa')]:
            with self.subTest(make=make,series=series):self.assertTrue(hard_nontruck(make,series))
        for make,series in [('Isuzu','NPR'),('Mercedes-Benz','Sprinter 311 CDI Chassis'),
                ('Mercedes-Benz','AXOR-TRAVEGO-SETRA'),('Volvo','FH12'),('MAN','TGX'),
                ('Iveco','Daily'),('Fiat','Ducato Cargo Van'),('Kässbohrer','Trailer'),
                ('Ford','Transit'),('Mitsubishi','Canter VIII')]:
            with self.subTest(make=make,series=series):self.assertFalse(hard_nontruck(make,series))

    def test_mixed_groups_and_conflicting_source_protected(self):
        confirmed=app('Iveco','130R81','Baldwin','A','Trucks | Oil')
        conflict=app('Iveco','130R81','Baldwin','B','Buses | Oil')
        old_bus=app('Iveco','370.10.20','Baldwin','C','Buses | Oil')
        truck=app('Renault','Magnum 400','Baldwin','D','Buses | Oil')
        mixed=app('DAF','F 95','Baldwin','E','Trucks & Buses | Oil')
        p=protected_groups([confirmed,conflict,old_bus,truck,mixed])
        self.assertIsNone(nontruck_reason(conflict,p))
        self.assertEqual(nontruck_reason(old_bus,p),'source_bus_group_only')
        self.assertTrue(explicit_truck('Renault','Magnum 400'))
        self.assertIsNone(nontruck_reason(truck,p))
        self.assertIsNone(nontruck_reason(mixed,p))

    def test_remove_exact_rows_keep_shared_item_and_unrelated_brands(self):
        db=sqlite3.connect(':memory:');src=sqlite3.connect(':memory:')
        db.executescript('''
        create table applications(make text,series text,model text,engine text,dates text,limits text,brand text,article text);
        create table items(category text,brand text,article text,name text,number text,words text,primary key(category,brand,article)) without rowid;
        create table model(make text,series text,category text,number text,primary key(make,series,category,number)) without rowid;
        create table comparison13(number text,make text,brand text,article text,primary key(number,make,brand,article)) without rowid;
        ''')
        src.executescript('''create table fit(make text,series text,model text,engine text,dates text,limits text,brand text,article text);
        create table oe_models(make text,model text,catalog integer);''')
        bad_only=app('Isuzu','Trooper UBS13','Valeo','101')
        shared_bad=app('Isuzu','Trooper UBS16','Valeo','102')
        shared_good=app('Isuzu','NPR','Valeo','102')
        source_only_good=app('Isuzu','NPR','Valeo','103')
        runtime_only_bad=app('Isuzu','Trooper UBS17','Valeo','103')
        independent=app('Scania','BUS 3 SERIES','OtherManufacturer','104')
        bsource=app('Iveco','370.10.20','Baldwin','105','Buses | Oil')
        bconflict=app('Renault','Magnum 400','Baldwin','106','Buses | Oil')
        rows=[bad_only,shared_bad,shared_good,runtime_only_bad,independent,bsource,bconflict]
        db.executemany('insert into applications values (?,?,?,?,?,?,?,?)',rows)
        src.executemany('insert into fit values (?,?,?,?,?,?,?,?)',rows+[source_only_good])
        src.execute("insert into oe_models values ('Iveco','370.10.20',17)")
        db.executemany('insert into items values (?,?,?,?,?,?)', [('engine',r[6],r[7],'part',r[7],'part') for r in [bad_only,shared_bad,runtime_only_bad,independent,bsource,bconflict]])
        db.executemany('insert into model values (?,?,?,?)',[(r[0],r[1],'engine',r[7]) for r in rows])
        db.executemany('insert into comparison13 values (?,?,?,?)',[('1011','Isuzu','Valeo','101'),('1012','Isuzu','Valeo','102'),('1013','SETRA','Valeo','102')])
        review=[['Isuzu','Trooper UBS13'],['Isuzu','NPR'],['Iveco','370.10.20']]
        review, stats=clean_index(db,src,review)
        self.assertEqual(stats['removed_application_rows'],5)
        self.assertEqual(stats['removed_item_brand_article_pairs'],2)
        self.assertEqual(stats['removed_comparison_rows'],2)
        self.assertEqual(stats['new_article_pairs'],0)
        self.assertEqual(db.execute('select brand,article from items order by 1,2').fetchall(), [('Baldwin','106'),('OtherManufacturer','104'),('Valeo','102'),('Valeo','103')])
        self.assertEqual(review,[['Isuzu','NPR'],['Iveco','370.10.20']])
        self.assertIn(('Iveco','370.10.20'),db.execute('select make,series from model').fetchall())
        self.assertEqual(db.execute('select number,make,brand,article from comparison13').fetchall(),[('1012','Isuzu','Valeo','102')])
        payload=model_payload(db,'test')
        self.assertEqual(payload['index'],'test')
        self.assertIn('NPR',[r[1] for r in payload['groups']])
        self.assertNotIn('Trooper UBS13',[r[1] for r in payload['groups']])
        self.assertEqual(db.execute('pragma integrity_check').fetchall(),[('ok',)])


if __name__=='__main__':unittest.main()
