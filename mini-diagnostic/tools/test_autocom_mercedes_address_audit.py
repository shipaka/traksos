import html
import tempfile
import unittest
from pathlib import Path
import zipfile

from autocom_mercedes_address_audit import EXPECTED, PAGES, audit, parse_address_table


def page(entries=EXPECTED, ignition=True, engine=True):
    pairs = " ".join(f"{name}={address}" for name, address in entries.items())
    conditions = (("Зажигание включено. " if ignition else "") +
                  ("Двигатель выключен." if engine else ""))
    return ("<html><body>Блоки управления = адрес " + html.escape(pairs) +
            " Условия проверки: " + conditions + "</body></html>").encode()


def make_zip(path, pages):
    with zipfile.ZipFile(path, "w") as archive:
        for name, content in pages.items():
            archive.writestr(name, content)


class MercedesAddressAuditTest(unittest.TestCase):
    def test_exact_table_and_capture_crosscheck(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            make_zip(path, {name: page() for name in PAGES})
            result = audit(path)
        self.assertEqual(result["entries"]["BS"], "A4")
        self.assertEqual(result["entries"]["FR"], "02")
        self.assertEqual(result["entries"]["GM"], "BA")
        self.assertEqual(result["capture_target_matches"],
                         {"A4": "BS", "BA": "GM", "02": "FR", "A8": None})
        self.assertFalse(result["live_use"])
        self.assertFalse(result["route_verified"])

    def test_pages_must_agree(self):
        altered = dict(EXPECTED); altered["FR"] = "03"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            make_zip(path, {PAGES[0]: page(), PAGES[1]: page(altered)})
            with self.assertRaises(ValueError):
                audit(path)

    def test_known_revision_is_required(self):
        altered = dict(EXPECTED); altered["FR"] = "03"
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            make_zip(path, {name: page(altered) for name in PAGES})
            with self.assertRaises(ValueError):
                audit(path)

    def test_missing_page_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            make_zip(path, {PAGES[0]: page()})
            with self.assertRaises(ValueError):
                audit(path)

    def test_path_traversal_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            pages = {name: page() for name in PAGES}; pages["../bad"] = b"x"
            make_zip(path, pages)
            with self.assertRaises(ValueError):
                audit(path)

    def test_marker_and_conditions_are_not_optional(self):
        with self.assertRaises(ValueError):
            parse_address_table("WS=98 FR=02")
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "help.zip"
            make_zip(path, {name: page(engine=False) for name in PAGES})
            result = audit(path)
        self.assertFalse(result["preconditions"][0]["engine_off"])


if __name__ == "__main__":
    unittest.main()
