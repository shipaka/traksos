from pathlib import Path
import re
import unittest
from xml.etree import ElementTree
from index import SRC, TOKEN, project

class NavigationTest(unittest.TestCase):
    def setUp(self):
        self.raw=SRC.read_text()
        self.index=project(self.raw)
        self.cs=self.index["configurations"]

    def test_exact_key_page_counts(self):
        rows=[(n["page"], k) for c in self.cs for n in c["nodes"] for k in n["keys"]]
        expected=[(int(p), k) for p,r in re.findall(r'rows\(([1-4]),"""(.*?)"""\)',self.raw,re.S)
                  for line in r.splitlines() for k in re.findall(TOKEN,line.split("|")[0])]
        self.assertCountEqual(rows,expected)
        self.assertEqual(len(set(rows)),204)

    def test_no_namespace_fallback(self):
        for c in self.cs:
            for n in c["nodes"]:
                self.assertTrue(all(k.startswith(c["prefix"]+"-") for k in n["keys"]))
        self.assertNotIn("2-7-8", [k for n in self.cs[1]["nodes"] for k in n["keys"]])
        self.assertEqual(self.index["publication"],"blocked")

    def test_source_disagreements_not_repair(self):
        self.assertEqual(self.index["sourceOnlyNoFault"],["1-0-0","2-0-0","4-0-0"])
        conflicts=[k for c in self.cs for n in c["nodes"] if n["system"]=="source-conflict" for k in n["keys"]]
        self.assertEqual(len(conflicts),6)
        self.assertTrue(all(k.endswith(("-12-14","-12-15")) for k in conflicts))

    def test_graphic_matches_counts(self):
        svg=ElementTree.parse(Path(__file__).with_name("map.svg")).getroot()
        labels={el.attrib["data-prefix"]:el.text for el in svg.iter() if "data-prefix" in el.attrib}
        for c in self.cs:
            count=sum(len(n["keys"]) for n in c["nodes"])
            self.assertEqual(labels[c["prefix"]],f'{count} ключей · {len(c["nodes"])} разделов')
