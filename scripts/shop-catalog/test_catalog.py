import csv
from pathlib import Path
import sqlite3
import tempfile
from unpack import unpack
import unittest

from catalog import prepare, submit, request
from fbh import parse


class CatalogTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.folder = Path(tmp.name)
        for name, fields in [
            ('part','brand article kind source'),
            ('fit','make series model engine dates kw limits brand article kind source'),
            ('comparison','catalog_make ref_number brand article relation source'),
            ('xref','oe_brand oe_number brand article source'),
        ]:
            self.add(name, fields.split())

    def add(self, name, row):
        with (self.folder/(name+'.csv')).open('a', encoding='utf8', newline='') as f:
            csv.writer(f, delimiter=';').writerow(row)

    def test_batch_and_reference_separation(self):
        for i in range(201):
            self.add('part', ['A', f'{i:05d}', 'Тормозной диск', 'https://example.org'])
        self.add('part', ['B', '00000', 'Фара', 'https://example.org'])
        self.add('part', ['FBH', '001', 'Фара', 'https://example.org'])
        self.add('part', ['WABCO', '22', 'ABS', 'https://example.org'])
        self.add('comparison', ['DAF', '777', 'B', '00000', 'comparison', 'https://example.org'])
        batches, report = prepare(self.folder)
        self.assertEqual([len(b['rows']) for b in batches], [200, 1, 1])
        self.assertEqual(report['candidates'], 202)
        self.assertEqual(batches[0]['rows'][0]['article'], '00000')
        self.assertNotIn('777', str(batches))
        self.assertNotIn('rightsConfirmed', str(batches))

    def test_conflicts_and_invalid_sources(self):
        for kind in ('Фара','Фильтр'):
            self.add('part', ['A','012',kind,'https://example.org'])
        self.assertEqual(prepare(self.folder)[0], [])
        self.add('part', ['B','123','Фара','file:///tmp/x'])
        with self.assertRaises(ValueError):
            prepare(self.folder)
        with self.assertRaises(ValueError):
            request('http://example.org','test',{})

    def test_all_dry_runs_first(self):
        seen = []
        def send(body):
            seen.append(body['dryRun'])
            return dict(dryRun=body['dryRun'], published=0, processed=1,
                        existingRows=int(len(seen)==2))
        with self.assertRaises(RuntimeError):
            submit([{'rows':[{}]}]*2, send, True)
        self.assertEqual(seen, [True, True])

    def test_snapshot(self):
        target = self.folder/'snapshot'
        unpack(target)
        with self.assertRaises(FileExistsError):
            unpack(target)
        db = sqlite3.connect(target/'catalog.db')
        self.addCleanup(db.close)
        self.assertEqual(db.execute('select count(*) from sku').fetchone()[0], 69766)
        self.assertEqual(db.execute('select count(*) from fit').fetchone()[0], 62149)
        self.assertEqual(db.execute('select count(*) from comparison').fetchone()[0], 60324)
        self.assertTrue(db.execute("select 1 from xref where oe_number='0002920082'").fetchone())
        for brand, count in [('KURPAR', 1406), ('KLÖTZE TECHNIC', 1056)]:
            self.assertEqual(db.execute('select count(distinct article) from part where brand=?',
                                        (brand,)).fetchone()[0], count)
            self.assertFalse(db.execute('select 1 from fit where brand=?', (brand,)).fetchone())
        batches, report = prepare(target)
        self.assertEqual(report['candidates'], 56643)
        self.assertTrue(all(0 < len(b['rows']) <= 200 for b in batches))

    def test_extract(self):
        page = 'Filter\nBeschreibung/Hinweise\nÖlfilter\nFahrzeug  Art.-Nr.\nXF105  92.02.089.222\n'
        rows = parse('\f'*7+page+'unbekannt  111.111-00')
        self.assertEqual(len(rows), 1)
        self.assertEqual(rows[0][:3], ('DAF','XF105','XF105'))
        self.assertTrue(rows[0][-1].endswith('#page=8'))


if __name__ == '__main__':
    unittest.main()
