import json
from pathlib import Path
import unittest
from xml.etree import ElementTree

from index import ARCHIVE, project

class NavigationTest(unittest.TestCase):
    def setUp(self):
        self.src = json.loads(ARCHIVE.read_text())
        self.index = project(self.src)

    def test_exact_coverage(self):
        expected = [r["id"] for r in self.src["code_pointers"] + self.src["system_pointers"]]
        actual = [r for g in self.index["groups"] for r in g["archiveIds"]]
        self.assertCountEqual(expected, actual)
        self.assertEqual(len(set(actual)), 138)

    def test_context_does_not_bleed(self):
        variants = {"6wg1-manual": "6wg1-manual", "6uz1-coverage": "giga6uz",
                    "6wg1-coverage": "giga6wg", "euro6-coverage": "gigae6"}
        for group in self.index["groups"]:
            self.assertTrue(all(r.startswith(variants[group["branch"]] + ":") for r in group["archiveIds"]))
        self.assertEqual(self.index["publication"], "blocked")

    def test_flash_collisions_are_complete(self):
        expected = {}
        for r in self.src["code_pointers"]:
            if r.get("flash"):
                expected.setdefault(r["flash"], []).append(r["id"])
        self.assertEqual(self.index["ambiguousManualFlash"],
                         {f: sorted(refs) for f, refs in expected.items() if len(refs) > 1})
        self.assertEqual(len(self.index["ambiguousManualFlash"]), 18)

    def test_illustration_matches_group_counts(self):
        root = ElementTree.parse(Path(__file__).with_name("map.svg")).getroot()
        labels = [e.text for e in root.findall(".//{http://www.w3.org/2000/svg}text")]
        for branch, count in self.index["counts"].items():
            nodes = sum(g["branch"] == branch for g in self.index["groups"])
            self.assertTrue(any(label.startswith(f"{count} записей · {nodes} групп") for label in labels))
