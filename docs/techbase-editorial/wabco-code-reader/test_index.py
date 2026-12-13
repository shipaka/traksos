import json
import os
from collections import Counter
from pathlib import Path
import tempfile
import unittest
from xml.etree import ElementTree

from index import archive_fields, build, FAMILIES, HERE

INDEX = json.loads((HERE / 'index.json').read_text())


class CodeReaderEditorialIndex(unittest.TestCase):
    def test_existing_fields_only_and_exact_totals(self):
        rows = INDEX['index']
        keys = {(r['family'], r['field'], r['value']) for r in rows}
        self.assertEqual(len(rows), len(keys))
        self.assertEqual(keys, archive_fields())
        self.assertEqual(Counter((a, b) for a, b, _ in keys), {
            ('VCSII', 'SPN'): 19, ('TEBS-D', 'SPN'): 30, ('TEBS-E', 'SPN'): 131,
            **{(f, 'FMI'): 16 for f in FAMILIES},
        })
        self.assertTrue(all(r['printed_page']+1 == r['pdf_page'] for r in rows))

    def test_no_cross_namespace_pairs_and_variants_required(self):
        self.assertEqual(INDEX['status'], 'editorial_no_publication')
        self.assertEqual(INDEX['vehicle_fitment'], 'not_established')
        self.assertEqual(INDEX['confirmed_pairings'], [])
        self.assertIn('SmartBoard', INDEX['no_auto_join'])
        self.assertEqual(len(INDEX['family_selection_required']), 35)
        self.assertIn({'value': 81, 'families': ['TEBS-D', 'TEBS-E']}, INDEX['family_selection_required'])
        self.assertEqual([x['value'] for x in INDEX['exclusions']], [255])
        self.assertFalse(any(r['field'] == 'SPN' and r['value'] == 255 for r in INDEX['index']))

    def test_map_references_each_branch(self):
        root = ElementTree.parse(HERE / 'map.svg').getroot()
        self.assertEqual(root.attrib['viewBox'], '0 0 360 538')
        labels = ' '.join(root.itertext())
        for label in ('VCSII', 'TEBS-D', 'TEBS-E', 'SPN', 'FMI', 'одна пара'):
            self.assertIn(label, labels)

    def test_reject_other_publication_bytes(self):
        with tempfile.TemporaryDirectory() as tmp:
            pdf = Path(tmp) / 'not-this-edition.pdf'
            pdf.write_bytes(b'other publication')
            with self.assertRaisesRegex(ValueError, 'Different OEM publication'):
                build(pdf)

    @unittest.skipUnless(os.environ.get('WABCO_READER_PDF'), 'OEM bytes not checked into Git')
    def test_matches_frozen_oem_pages(self):
        self.assertEqual(build(Path(os.environ['WABCO_READER_PDF'])), INDEX)


if __name__ == '__main__':
    unittest.main()
