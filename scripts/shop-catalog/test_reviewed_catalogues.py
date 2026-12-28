"""Synthetic regression fixtures for the append-only reviewed importer."""
import copy
import gzip
import json
from pathlib import Path
import tempfile
import unittest

from reviewed_catalogues import BATCH, REPORT, pack
from supplied_catalogues import digest, open_snapshot, table_digest
from test_supplied_catalogues import fixture


def write_jsonl(path, entries):
    path.write_text(''.join(json.dumps(entry) + '\n' for entry in entries), encoding='utf-8')


def source_registry():
    return [
        {'id': 'example-pdf', 'kind': 'pdf', 'url': 'https://maker.example/catalog.pdf',
         'publisher': 'Synthetic Maker', 'sha256': 'a' * 64, 'pages': [2, 8]},
        {'id': 'example-fit', 'kind': 'manufacturer_page',
         'url': 'https://maker.example/part/35000', 'publisher': 'Synthetic Maker',
         'locator': 'Test vehicle application', 'facts': ['Fixture freight delivery van'],
         'snapshot_kind': 'extracted_facts'},
    ]


def record(brand='Synthetic Maker', article='T35-000', category='cabin'):
    return {
        'batch_id': BATCH, 'product_id': 'synthetic-' + brand + '-' + article,
        'brand': brand, 'article': article, 'name': 'Synthetic truck mirror',
        'category': category, 'runtime_include': True, 'vin_verified': False,
        'references_verified_as_analogs': False, 'source_id': 'example-pdf',
        'source_sha256': 'a' * 64, 'source_pages': [2],
        'evidence_refs': ['example-pdf', 'example-fit'],
        'applications': [{'make': 'Scania', 'series': 'R', 'model': 'R',
                          'engine': '', 'dates': '', 'limits': 'Fixture freight application',
                          'scope': 'truck'}],
    }


class ReviewedCatalogueTests(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.base = self.root / 'base'
        self.input = self.root / 'approved.jsonl'
        self.registry = self.root / 'sources.jsonl'
        fixture(self.base)
        write_jsonl(self.registry, source_registry())

    def run_import(self, entries, base=None, output='out'):
        write_jsonl(self.input, entries)
        return pack(base or self.base, self.input, self.registry, self.root / output)

    def test_append_existing_spelling_protected_data_and_idempotency(self):
        new = record()
        archive = record('existing maker', 'S 1000')
        source_only = record('Synthetic Source Only', 'T-35001')
        source_only['applications'] = []
        report = self.run_import([new, archive, source_only])
        out = self.root / 'out'
        self.assertEqual(report['outcomes'], {'added': 2, 'existing_archive': 1})
        self.assertEqual(report['added_applications_to_new'], 1)
        self.assertEqual(report['added_applications_to_existing'], 1)
        self.assertEqual(report['added_applications'], 2)
        for key in ('new_analog_links', 'new_prices', 'new_stock_records', 'new_vin_approvals'):
            self.assertEqual(report[key], 0)
        manifest = json.loads((out / 'manifest.json').read_bytes())
        db, _ = open_snapshot(out, 'index', manifest['index'])
        self.addCleanup(db.close)
        self.assertEqual(db.execute("select article, name from items where brand='Existing Maker'").fetchall(),
                         [('S1000', 'Existing mirror')])
        self.assertEqual(db.execute("select article,limits from applications where brand='Existing Maker' order by limits").fetchall(),
                         [('S1000', 'Existing rule'), ('S1000', 'Fixture freight application')])
        baseline_manifest = json.loads((self.base / 'manifest.json').read_bytes())
        old, _ = open_snapshot(self.base, 'index', baseline_manifest['index'])
        self.addCleanup(old.close)
        self.assertEqual({name: table_digest(old, name) for name in report['protected_table_sha256']},
                         {name: table_digest(db, name) for name in report['protected_table_sha256']})
        models = json.loads(gzip.decompress((out / 'models.json.gz').read_bytes()))
        self.assertEqual(models['groups'],
                         [['Scania', 'R', [['cabin', 'Existing Maker', 'S1000'], ['cabin', 'Synthetic Maker', 'T35-000']]]])
        for filename in ('review.json.gz', 'reserve.0.gzpart'):
            self.assertEqual((self.base / filename).read_bytes(), (out / filename).read_bytes())
        repeated = self.run_import([source_only, archive, new], base=out, output='repeated')
        self.assertEqual(repeated['outcomes'], {'already_applied': 3})
        self.assertEqual(repeated['added_applications'], 0)
        for filename in ('manifest.json', 'index.0.gzpart', 'models.json.gz'):
            self.assertEqual((out / filename).read_bytes(), (self.root / 'repeated' / filename).read_bytes())
        new['name'] = 'Changed record in a repeated batch'
        with self.assertRaisesRegex(ValueError, 'different records'):
            self.run_import([new, archive, source_only], base=out, output='changed')
        self.assertFalse((self.root / 'changed').exists())

    def test_changed_registry_is_a_changed_revision(self):
        row = record()
        self.run_import([row])
        registry = source_registry()
        registry[1]['facts'].append('Another extract')
        write_jsonl(self.registry, registry)
        with self.assertRaisesRegex(ValueError, 'different records'):
            self.run_import([row], base=self.root / 'out', output='changed')
        self.assertFalse((self.root / 'changed').exists())

    def test_preserves_43_supplied_refs_and_diagnostic_refs(self):
        names = {
            'supplied-exact-references.json': ('commercial-exact-reference-only', 'Supplied', 43),
            'diagnostic-references.json': ('civilian-trailer-diagnostic-exact-reference-only', 'Diagnostic', 2),
        }
        for name, (scope, brand, size) in names.items():
            protected_entries = [{'brand': brand, 'article': f'E{1000 + i}'} for i in range(size)]
            if brand == 'Supplied':
                protected_entries[1].update(article='LRс 1234', aliases=['LRc 1234'])
            (self.base / name).write_text(json.dumps({
                'version': 1, 'scope': scope, 'entries': protected_entries,
            }))
        entries = [record('Supplied', 'E 1000'), record('Supplied', 'LRc 1234'),
                   record('Diagnostic', 'E1000'), record('Reserve Maker', 'R2000')]
        report = self.run_import(entries)
        self.assertEqual(report['outcomes'], {
            'existing_supplied_exact_reference': 2, 'existing_diagnostic_reference': 1,
            'existing_reserve': 1,
        })
        self.assertEqual(report['items_after'], 1)
        self.assertEqual(report['added_applications'], 0)
        self.assertEqual(report['exact_reference_counts']['supplied-exact-references.json'], 43)
        for filename in names:
            self.assertEqual((self.base / filename).read_bytes(), (self.root / 'out' / filename).read_bytes())

    def test_archive_conflicts_keep_all_original_items(self):
        manifest_path = self.base / 'manifest.json'
        manifest = json.loads(manifest_path.read_bytes())
        db, _ = open_snapshot(self.base, 'index', manifest['index'])
        db.execute('insert into items values(?,?,?,?,?,?)',
                   ('brakes', 'Existing Maker', 'S1000', 'Another archive node', 'S1000', 'archive node'))
        db.execute('insert into items values(?,?,?,?,?,?)',
                   ('brakes', 'Other Existing', 'Q3000', 'Existing valve', 'Q3000', 'valve'))
        db.commit()
        raw = db.serialize()
        db.close()
        manifest['index'].update(sha=digest(raw), size=len(raw))
        manifest_path.write_text(json.dumps(manifest))
        (self.base / 'index.0.gzpart').write_bytes(gzip.compress(raw, mtime=0))
        models_path = self.base / 'models.json.gz'
        groups = json.loads(gzip.decompress(models_path.read_bytes()))
        groups['index'] = manifest['index']['sha']
        models_path.write_bytes(gzip.compress(json.dumps(groups).encode(), mtime=0))

        report = self.run_import([record('Existing Maker', 'S1000'), record('Other Existing', 'Q3000')])
        self.assertEqual(report['outcomes'], {'existing_ambiguous_archive': 1, 'existing_category_conflict': 1})
        self.assertEqual(report['items_after'], 3)
        self.assertEqual(report['added_applications'], 0)
        self.assertTrue(report['old_items_preserved'])

    def test_fails_closed_for_ineligible_numbers_scope_and_sources(self):
        cases = [
            ('VIN-like article', dict(article='WDB00000000000000')),
            ('outside exact format', dict(article='LRAC 10BA')),
            ('outside runtime alphabet', dict(article='Ё35000')),
            ('source checksum', dict(source_sha256='0' * 64)),
            ('source page', dict(source_pages=[7])),
            ('missing evidence', dict(evidence_refs=['example-pdf', 'unknown'])),
            ('VIN assertion', dict(vin_verified=True)),
            ('commercial data', dict(price=12)),
        ]
        for label, updates in cases:
            with self.subTest(label=label):
                entry = record()
                entry.update(updates)
                with self.assertRaises(ValueError):
                    self.run_import([entry])
        for fields in [
            {'scope': 'bus'}, {'series': 'B10M', 'make': 'Volvo'}, {'model': 'Sprinter пассажирский автобус'},
            {'model': '2025'}, {'limits': 'Passenger version'}, {'model': '2030–2040'},
        ]:
            with self.subTest(fields=fields):
                entry = record()
                entry['applications'][0].update(fields)
                with self.assertRaises(ValueError):
                    self.run_import([entry])
        dup = copy.deepcopy(record())
        dup.update(article='T35000', product_id='repeat')
        with self.assertRaisesRegex(ValueError, 'duplicate'):
            self.run_import([record(), dup])
        registry = source_registry()
        registry[1]['url'] = 'http://maker.example/part/35000'
        write_jsonl(self.registry, registry)
        with self.assertRaisesRegex(ValueError, 'HTTPS'):
            self.run_import([record()])
        self.assertFalse((self.root / 'out').exists())

    def test_web_primary_uses_extract_evidence(self):
        entry = record()
        entry.update(source_id='example-fit', source_pages=[], source_sha256=None)
        report = self.run_import([entry])
        self.assertEqual(report['outcomes'], {'added': 1})
        self.assertIn('source_registry_sha256', json.loads((self.root / 'out' / REPORT).read_bytes()))


if __name__ == '__main__':
    unittest.main()
