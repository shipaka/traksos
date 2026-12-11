"""Recheck review-only cards against the two exact Bendix manufacturer documents."""
from pathlib import Path
import hashlib
import json
import re
import subprocess
import sys
import unittest
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parent
data = json.loads((ROOT / "cards.json").read_text())
cards = {c["family"]: c for c in data["cards"]}
labels = {
    "AD-IS": {"1 IN", "21 PRI", "22 SEC", "24 AUX 1", "23 AUX 2", "UNL", "RES", "EXH"},
    "AD-9": {"SUP 11", "DEL 2", "CON 4"},
}

def read_document(card, path):
    raw = Path(path).read_bytes()
    if not raw.startswith(b"%PDF-") or hashlib.sha256(raw).hexdigest() != card["sources"]["sha256"]:
        raise ValueError(f"{card['family']}: unexpected edition")
    pages = subprocess.check_output(["pdftotext", "-layout", path, "-"], text=True).split("\f")
    return [re.sub(r"\s+", " ", page) for page in pages]

if __name__ == "__main__":
    pages = {f: read_document(cards[f], p) for f,p in zip(labels, sys.argv[1:])}

    class ReviewOnly(unittest.TestCase):
        def test_required_editions_and_page_counts(self):
            self.assertEqual(len([s for s in pages["AD-IS"] if s.strip()]), 16)
            self.assertEqual(len([s for s in pages["AD-9"] if s.strip()]), 28)
            for family, count in (("AD-IS",16),("AD-9",28)):
                src = cards[family]["sources"]
                self.assertIn(src["document"].split()[0], pages[family][0])
                self.assertIn(" ".join(src["document"].split()[:3]), pages[family][count-1])

        def test_port_names_and_separation(self):
            for family, expected in labels.items():
                card = cards[family]
                page = pages[family][card["sources"]["portsPage"]-1]
                self.assertEqual(set(card["ports"]), expected)
                for key in expected:
                    regex = r"\b" + re.escape(key).replace(r"\ ", r"\b.*?\b") + r"\b"
                    self.assertRegex(page, regex)
            self.assertFalse(labels["AD-IS"] & labels["AD-9"])

        def test_temperature_and_resistance_by_edition(self):
            for family, card in cards.items():
                text = pages[family][card["sources"]["heaterPage"]-1]
                h = card["heater"]
                self.assertIn(f"below {h['coldBelowF']}°F", text)
                self.assertIn(("approximately " if h["warmRelation"]=="approximately" else "over ")
                              +f"{h['warmF']}°F", text)
                self.assertIn(f"exceed {h['warmGreaterThanOhm']} ohms", text)
                for lo, hi in h["coldOhm"].values():
                    self.assertIn(f"{lo:.1f} to {hi:.1f}", text)
            self.assertEqual(cards["AD-IS"]["heater"]["coldOhm"]["standard-24V"], [6,9])
            self.assertEqual(cards["AD-9"]["heater"]["coldOhm"]["standard-24V"], [6.8,9])

        def test_accessory_harness_not_vehicle_fuse(self):
            card=cards["AD-9"]
            page=pages["AD-9"][card["sources"]["heaterConnectorPage"]-1]
            self.assertRegex(page, r"10-amp fuse for 12-volt heaters")
            self.assertRegex(page, r"5-amp fuse for a 24-volt heater")
            self.assertEqual(card["heater"]["illustratedAccessoryHarnessFuseAmps"], {"12V":10,"24V":5})
            self.assertNotIn("illustratedAccessoryHarnessFuseAmps", cards["AD-IS"]["heater"])

        def test_unknowns_and_original_port_maps(self):
            self.assertEqual(data["status"], "review-only")
            self.assertFalse(data["publishable"])
            for family,card in cards.items():
                for unknown in ("pinNumbers","wireColours","vehicleFuse"):
                    self.assertIsNone(card["heater"][unknown])
                root=ET.parse(ROOT/card["illustration"]).getroot()
                self.assertEqual(root.get("role"),"img")
                self.assertIn(f"Bendix {family}", "".join(root.itertext()))
                svg=" ".join(root.itertext())
                for key in labels[family]:
                    self.assertIn(key, svg)
                self.assertNotIn("href",ET.tostring(root, encoding="unicode"))

    unittest.main(argv=[sys.argv[0]])
