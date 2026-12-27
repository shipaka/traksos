"""Synthetic regression fixtures; these identifiers are not catalogued products."""
import copy
import gzip
import hashlib
import json
from pathlib import Path
import sqlite3
import tempfile
import unittest
from unittest.mock import patch

from supplied_catalogues import BATCH, PROTECTED, SOURCE_SHA256, pack, validate_record, open_snapshot


def record(brand='Synthetic Maker',article='00-123+04'):
    return {'batch_id':BATCH,'product_id':'synthetic-'+brand+'-'+article,
        'brand':brand,'article':article,'name':'Synthetic truck mirror',
        'category':'cabin','runtime_include':True,'source_id':'tangde',
        'source_pages':[1],'source_sha256':SOURCE_SHA256['tangde'],'search_aliases':'зеркало',
        'vin_verified':False,'references_verified_as_analogs':False,
        'applications':[{'make':'Scania','series':'R','model':'R','engine':'',
                         'dates':'','limits':'Synthetic test only'}]}


def write_source(path,rows):
    path.write_bytes(gzip.compress(b'\n'.join(json.dumps(r,ensure_ascii=False).encode() for r in rows)+b'\n',mtime=0))


def fixture(root):
    root.mkdir()
    db=sqlite3.connect(':memory:')
    db.executescript('''
      create table items(category text,brand text,article text,name text,number text,words text,
        primary key(category,brand,article)) without rowid;
      create table applications(make text,series text,model text,engine text,dates text,limits text,brand text,article text);
      insert into items values('cabin','Existing Maker','S1000','Existing mirror','S1000','existing mirror');
      insert into applications values('Scania','R','R','','','Existing rule','Existing Maker','S1000');
    ''')
    for name in PROTECTED:
        db.execute(f'create table {name}(value text)')
        db.execute(f'insert into {name} values (?)',('preserve '+name,))
    db.commit()
    reserve=sqlite3.connect(':memory:')
    reserve.executescript('''create table makes(id integer,make text,scope text);
      create table directory(make_id integer,number text);
      insert into makes values(1,'Reserve Maker','commercial_directory');
      insert into directory values(1,'R2000');''')
    manifest={}
    for key,source in [('index',db),('reserve',reserve)]:
        data=source.serialize()
        manifest[key]={'count':1,'sha':hashlib.sha256(data).hexdigest(),'size':len(data)}
        (root/(key+'.0.gzpart')).write_bytes(gzip.compress(data,mtime=0))
    (root/'manifest.json').write_text(json.dumps(manifest))
    (root/'models.json.gz').write_bytes(gzip.compress(json.dumps({'index':manifest['index']['sha'],
        'groups':[['Scania','R',[['cabin','Existing Maker','S1000']]]]}).encode(),mtime=0))
    (root/'review.json.gz').write_bytes(gzip.compress(b'[]',mtime=0))
    db.close();reserve.close()


class SuppliedCatalogueTests(unittest.TestCase):
    def test_append_preserves_old_rows_formats_and_is_idempotent(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp); old=base/'old';source=base/'input.jsonl.gz';out=base/'out'
            fixture(old)
            existing=record('Existing Maker','S 1000')
            reserved=record('Reserve Maker','R2000')
            other_manufacturer=record('Other Maker','S1000')
            write_source(source,[record(),existing,reserved,other_manufacturer])
            report=pack(old,source,out)
            self.assertEqual(report['outcomes'],{'added':2,'existing_archive':1,'existing_reserve':1})
            self.assertEqual(report['added_applications'],2)
            self.assertEqual(report['new_analog_links'],0)
            manifest=json.loads((out/'manifest.json').read_text())
            db,_=open_snapshot(out,'index',manifest['index'])
            self.assertEqual(db.execute('select article,number from items where brand=?',('Synthetic Maker',)).fetchone(),('00-123+04','00123+04'))
            self.assertEqual(db.execute('select article,name from items where brand=?',('Existing Maker',)).fetchone(),('S1000','Existing mirror'))
            self.assertEqual(db.execute('select count(*) from supplied_catalogue_evidence').fetchone()[0],4)
            db.close()
            repeated=pack(out,source,base/'repeated')
            self.assertEqual(repeated['outcomes'],{'already_applied':4})
            self.assertEqual(repeated['items_after'],3)
            self.assertEqual(repeated['added_applications'],0)
            self.assertEqual(report['protected_table_sha256'],repeated['protected_table_sha256'])
            self.assertEqual((old/'reserve.0.gzpart').read_bytes(),(out/'reserve.0.gzpart').read_bytes())
            self.assertEqual((old/'review.json.gz').read_bytes(),(out/'review.json.gz').read_bytes())

    def test_existing_category_is_not_overwritten(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);fixture(base/'old')
            row=record('Existing Maker','S1000');row['category']='brakes'
            write_source(base/'input.gz',[row])
            report=pack(base/'old',base/'input.gz',base/'out')
            self.assertEqual(report['outcomes'],{'existing_category_conflict':1})
            self.assertEqual(report['added_applications'],0)
            self.assertEqual(report['items_after'],1)

    def test_existing_diagnostic_number_is_counted_separately(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);fixture(base/'old')
            row=record('Diagnostic Maker','D3000')
            (base/'old/diagnostic-references.json').write_text(json.dumps({
                'version':1,'scope':'civilian-trailer-diagnostic-exact-reference-only',
                'entries':[{'brand':'Diagnostic Maker','article':'D3000'}]}))
            write_source(base/'input.gz',[row])
            report=pack(base/'old',base/'input.gz',base/'out')
            self.assertEqual(report['outcomes'],{'existing_diagnostic_reference':1})
            self.assertEqual(report['items_after'],1)
            self.assertEqual((base/'old/diagnostic-references.json').read_bytes(),
                             (base/'out/diagnostic-references.json').read_bytes())

    def test_changed_repeated_batch_is_rejected(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);fixture(base/'old');row=record();write_source(base/'input.gz',[row])
            pack(base/'old',base/'input.gz',base/'out')
            row['name']='Changed synthetic description';write_source(base/'changed.gz',[row])
            with self.assertRaisesRegex(ValueError,'different records'):
                pack(base/'out',base/'changed.gz',base/'bad')
            self.assertFalse((base/'bad').exists())

    def test_duplicates_and_corrupt_snapshot_fail_before_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);fixture(base/'old');row=record();other=copy.deepcopy(row)
            other['product_id']='second';other['article']='00123+04'
            write_source(base/'input.gz',[row,other])
            with self.assertRaisesRegex(ValueError,'duplicate'):
                pack(base/'old',base/'input.gz',base/'out')
            self.assertFalse((base/'out').exists())
            write_source(base/'input.gz',[row])
            manifest=json.loads((base/'old/manifest.json').read_text());manifest['index']['sha']='0'*64
            (base/'old/manifest.json').write_text(json.dumps(manifest))
            with self.assertRaisesRegex(ValueError,'manifest mismatch'):
                pack(base/'old',base/'input.gz',base/'out')

    def test_unreviewed_scope_year_and_passenger_models_are_rejected(self):
        changes=[{'runtime_include':False},{'article':'LRAC 10BA'},
                 {'article':'WDB00000000000000'},{'name':'Part for bus'},
                 {'source_pages':[86]}]
        for change in changes:
            with self.subTest(change=change):
                row=record();row.update(change)
                with self.assertRaises(ValueError):validate_record(row)
        for make,series in [('Volvo','2005'),('Volvo','B10M Mk2'),('Isuzu','Trooper UBS13'),('MAN','LION’S COACH')]:
            row=record();row['applications'][0].update(make=make,series=series,model=series)
            with self.subTest(make=make,series=series):
                with self.assertRaises(ValueError):validate_record(row)

    def test_source_digest_and_reference_flags_are_fail_closed(self):
        for change in (
                {'source_sha256':'1'*64},
                {'source_sha256':SOURCE_SHA256['wabco']},
                {'vin_verified':True},
                {'vin_verified':None},
                {'references_verified_as_analogs':True},
                {'references_verified_as_analogs':0}):
            with self.subTest(change=change):
                row=record();row.update(change)
                with self.assertRaises(ValueError):validate_record(row)
        for field in ('source_sha256','vin_verified','references_verified_as_analogs'):
            row=record();del row[field]
            with self.subTest(field=field):
                with self.assertRaises(ValueError):validate_record(row)
        self.assertEqual(validate_record(record()),record())

    def test_partial_output_never_inherits_a_success_report(self):
        with tempfile.TemporaryDirectory() as tmp:
            base=Path(tmp);fixture(base/'old');write_source(base/'input.gz',[record()])
            (base/'old/supplied-catalogues-report.json').write_text('{"old_success":true}')
            with patch('supplied_catalogues.gzip.compress',side_effect=OSError('synthetic output failure')):
                with self.assertRaises(OSError):pack(base/'old',base/'input.gz',base/'partial')
            self.assertTrue((base/'partial').exists())
            self.assertFalse((base/'partial/supplied-catalogues-report.json').exists())
            (base/'old/review.json.gz').unlink()
            with self.assertRaises(FileNotFoundError):pack(base/'old',base/'input.gz',base/'missing')
            self.assertFalse((base/'missing').exists())


if __name__=='__main__':unittest.main()
