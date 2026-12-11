import hashlib
import json
import os
from pathlib import Path
import subprocess
import unittest
from xml.etree import ElementTree

HERE = Path(__file__).parent
CARD = json.loads((HERE / 'card.json').read_text())


class TestReviewCard(unittest.TestCase):
    def test_scope_and_ports(self):
        self.assertEqual(CARD['status'], 'editorial_no_publication')
        self.assertTrue(CARD['not_installation_or_test_guide'])
        self.assertIn('электронная ECAS', CARD['applicability']['not_interchangeable'])
        ports = {p['mark']:p['role'] for p in CARD['port_roles']}
        self.assertEqual(len(ports), 8)
        self.assertIn('PREV 21', ports['4'])
        self.assertIn('PREV 22', ports['4.2'])
        self.assertIn('не подача', ports['2.4'])
        self.assertIn('другом ракурсе', ports['1'])

    def test_all_links_stay_in_reference_configuration(self):
        nodes = {n['id'] for n in CARD['nodes']}
        self.assertEqual(len(nodes), len(CARD['nodes']))
        self.assertEqual(len(nodes), 14)
        links = {f['id']:f['path'] for f in CARD['functional_paths']}
        self.assertEqual(len(links), 5)
        self.assertTrue(all(set(path)<=nodes for path in links.values()))
        self.assertEqual(links['brake_supply'][0], 'supply_head')
        self.assertEqual(links['brake_command'][0], 'control_head')
        self.assertEqual(links['brake_command'][-1], 'service_chamber')
        self.assertEqual(links['combined_braking_protection'][-1], 'spring_chamber')

    def test_illustrations_are_vector_navigation_only(self):
        for name in CARD['illustrations']:
            root=ElementTree.parse(HERE / name).getroot()
            self.assertEqual(root.attrib['viewBox'],'0 0 360 620')
            tags={el.tag.split('}')[-1] for el in root.iter()}
            self.assertTrue({'text','title','desc','path'} <= tags)
            self.assertNotIn('image',tags)
            self.assertIn('Не монтажная схема',' '.join(root.itertext()))

    @unittest.skipUnless(os.environ.get('TEBS_PDF'),'original PDF retained outside Git')
    def test_frozen_original_anchors(self):
        pdf = Path(os.environ['TEBS_PDF'])
        self.assertEqual(hashlib.sha256(pdf.read_bytes()).hexdigest(),CARD['source']['sha256'])
        def page(p):
            return subprocess.check_output(['pdftotext','-layout','-f',str(p),'-l',str(p),str(pdf),'-'],text=True)
        for p, fragment in [
            (18,'with conventional air suspension'),
            (19,'reservoir for the air suspension system'),
            (20,'Conventional air suspension system'),
            (165,'Control pressure (from PREV 22)'),
            (214,'Pneumatic connections for TEBS E'),
        ]:
            self.assertIn(fragment,page(p))
        self.assertIn('with PEM 2nd generation',page(215))
