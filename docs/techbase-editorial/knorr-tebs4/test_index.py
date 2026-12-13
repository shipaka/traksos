from pathlib import Path
import re
import unittest
from xml.etree import ElementTree
from index import SRC, project

class NavigationTest(unittest.TestCase):
    def setUp(self):
        self.raw = SRC.read_text()
        self.mapping = project(self.raw)
        self.groups = self.mapping["groups"]
        self.keys = [k for g in self.groups for n in g["nodes"] for k in n["keys"]]

    def test_literal_keys_once(self):
        self.assertCountEqual(self.keys, re.findall(r'^\s*"([1-9][0-9]*)" to \(', self.raw, re.M))
        self.assertEqual(len(set(self.keys)), 125)
        self.assertEqual(sum(len(g["nodes"]) for g in self.groups), 39)

    def test_scope_and_holds(self):
        self.assertEqual(self.mapping["scope"]["family"], "Knorr TEBS4")
        self.assertIs(self.mapping["scope"]["rawDtc"], False)
        self.assertEqual(self.mapping["publication"], "blocked")
        holds = self.mapping["editorialReview"]
        self.assertEqual([len(holds[k]) for k in holds], [14,3,27])
        self.assertFalse(set(map(int,self.keys)) & set(holds["alreadyExcludedExamples"]))
        self.assertTrue(set(holds["examplesRequiringOriginalPage"]) <= set(map(int,self.keys)))

    def test_duplicate_is_rejected(self):
        with self.assertRaises(ValueError):
            project(self.raw + '\n "1" to ("ЭБУ" to "copy")')

    def test_artwork_counts(self):
        root = ElementTree.parse(Path(__file__).with_name("map.svg")).getroot()
        actual = {t.attrib["data-system"]:int(t.text) for t in root.iter() if "data-system" in t.attrib}
        self.assertEqual(actual, {g["system"]:sum(len(n["keys"]) for n in g["nodes"]) for g in self.groups})
