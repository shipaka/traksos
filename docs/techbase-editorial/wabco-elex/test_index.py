import json
import os
from collections import Counter
from pathlib import Path
import tempfile
import unittest
from xml.etree import ElementTree

from index import archive_rows, build, read_original, SOURCES, HERE

INDEX = json.loads((HERE / 'index.json').read_text())


class ElexEditorialIndex(unittest.TestCase):
    def test_exact_archive_aliases_and_pages(self):
        rows = INDEX['index']
        self.assertEqual(len(rows), len({r['display'] for r in rows}))
        self.assertEqual(len(rows), len({r['diagnostic'] for r in rows}))
        self.assertEqual(
            {(s, d, int(p)) for s, d, _, p in archive_rows()},
            {(r['display'], r['diagnostic'], r['pdf_page']['driver_en']) for r in rows},
        )
        self.assertEqual(Counter(r['node'] for r in rows), {k: v['count'] for k, v in INDEX['nodes'].items()})
        self.assertEqual(len(INDEX['nodes']), 12)
        self.assertTrue(any(r['pdf_page']['system_en'] != r['pdf_page']['system_ru'] for r in rows))

    def test_separate_holds_no_protocol_conversion(self):
        self.assertEqual(INDEX['status'], 'editorial_no_publication')
        self.assertEqual(INDEX['vehicle_fitment'], 'not_established')
        self.assertIn('SPN/FMI', INDEX['no_numeric_conversion'])
        held = [r for r in INDEX['index'] if r['hold']]
        self.assertEqual([(r['display'], r['diagnostic'], r['node']) for r in held],
                         [('2182-12', '3492412', 'location_held')])
        extras = {r['display']: r for r in INDEX['source_only']}
        self.assertEqual(len(extras), 8)
        self.assertFalse(extras.keys() & {r['display'] for r in INDEX['index']})
        self.assertEqual(extras['1680-05']['hold'], 'same_source_description_as_1680-04_do_not_merge')

    def test_map_is_authored_navigation(self):
        svg = ElementTree.parse(HERE / 'map.svg').getroot()
        self.assertEqual(svg.attrib['viewBox'], '0 0 360 550')
        text = ' '.join(svg.itertext())
        for label in ('ELEX', 'SmartBoard', '198', 'GIO16', 'Модерация'):
            self.assertIn(label, text)
        self.assertNotIn('image', {el.tag.split('}')[-1] for el in svg.iter()})

    def test_wrong_bytes_fail_closed(self):
        with tempfile.TemporaryDirectory() as tmp:
            file = Path(tmp) / 'wrong.pdf'
            file.write_bytes(b'wrong')
            with self.assertRaisesRegex(ValueError, 'wrong PDF bytes'):
                read_original('system_ru', file)

    @unittest.skipUnless(os.environ.get('ELEX_PDF_DIR'), 'original PDFs kept outside Git')
    def test_exact_match_in_all_three_originals(self):
        folder = Path(os.environ['ELEX_PDF_DIR'])
        self.assertEqual(build({key: folder / (key.replace('_', '-')+'.pdf') for key in SOURCES}), INDEX)
