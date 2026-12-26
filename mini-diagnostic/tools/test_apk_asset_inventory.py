import hashlib
import io
import json
from pathlib import Path
import stat
import tempfile
import unittest
from unittest.mock import patch
import warnings
import zipfile

import apk_asset_inventory as inv


def archive(rows):
    stream = io.BytesIO()
    with zipfile.ZipFile(stream, "w", zipfile.ZIP_DEFLATED) as z:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore", UserWarning)
            for name, data in rows:
                z.writestr(name, data)
    return stream


BASE = [
    ("AndroidManifest.xml", b"fixture"),
    ("classes.dex", b"synthetic executable"),
    ("assets/mini-source-manifest.json", b"synthetic fingerprint"),
    ("assets/mini-can-guide.tsv", b"DO_NOT_INCLUDE_PAYLOAD_SENTINEL"),
    ("assets/licenses/CANboat-NOTICE.txt", b"fixture notice"),
    ("res/layout/test.xml", b"synthetic resource"),
]
REVIEW = [(name, b"synthetic restricted placeholder") for name in sorted(inv.RESEARCH)]


class InventoryTest(unittest.TestCase):
    def test_three_declared_flavors(self):
        for flavor in inv.FLAVORS:
            with self.subTest(flavor=flavor):
                rows = BASE if flavor == "ordinary-release" else BASE + REVIEW
                report = inv.inspect_apk(archive(rows), flavor)
                self.assertEqual(len(rows), report["fileEntries"])
                self.assertEqual(0 if flavor == "ordinary-release" else 6,
                                 report["classes"].get("founder-debug-research", 0))
                self.assertEqual(flavor, report["buildFlavorDeclared"])
                for key in ("provenanceRightsVerified", "signatureVerified",
                            "publicationAuthorized", "physicalDiagnosticsVerified"):
                    self.assertIs(report[key], False)

    def test_content_never_emitted_and_exact_digest(self):
        report = inv.inspect_apk(archive(BASE), "ordinary-release")
        row = next(r for r in report["entries"] if r["path"] == "assets/mini-can-guide.tsv")
        secret = b"DO_NOT_INCLUDE_PAYLOAD_SENTINEL"
        self.assertEqual(len(secret), row["bytes"])
        self.assertEqual(hashlib.sha256(secret).hexdigest(), row["sha256"])
        self.assertEqual("common-reference", row["sourceClass"])
        self.assertNotIn(secret.decode(), json.dumps(report))

    def test_canonical_inventory_and_change_detection(self):
        a = inv.inspect_apk(archive(BASE), "ordinary-release")
        b = inv.inspect_apk(archive(reversed(BASE)), "ordinary-release")
        self.assertEqual(a["entries"], b["entries"])
        self.assertEqual(sorted(r["path"] for r in a["entries"]), [r["path"] for r in a["entries"]])
        changed = BASE[:-1] + [(BASE[-1][0], BASE[-1][1] + b"!")]
        c = inv.inspect_apk(archive(changed), "ordinary-release")
        self.assertNotEqual(a["apkSha256"], c["apkSha256"])
        self.assertNotEqual(a["entries"], c["entries"])

    def test_research_boundaries(self):
        with self.assertRaisesRegex(ValueError, "Review-only"):
            inv.inspect_apk(archive(BASE + REVIEW[:1]), "ordinary-release")
        for flavor in ("debug-review", "founder-pilot"):
            with self.assertRaisesRegex(ValueError, "inventory differs"):
                inv.inspect_apk(archive(BASE + REVIEW[1:]), flavor)
        for flavor in inv.FLAVORS:
            with self.assertRaisesRegex(ValueError, "Unexpected pilot"):
                inv.inspect_apk(archive(BASE + REVIEW + [
                    ("assets/pilot-workshop/extra.json", b"synthetic")]), flavor)

    def test_unclassified_is_review_not_approval(self):
        r = inv.inspect_apk(archive(BASE + [("assets/other.dat", b"fixture")]), "ordinary-release")
        self.assertEqual(1, r["unclassifiedReviewCount"])
        self.assertIn("unclassified-review", r["classes"])
        self.assertFalse(r["publicationAuthorized"])

    def test_invalid_flavor_and_missing_fingerprint(self):
        with self.assertRaisesRegex(ValueError, "flavor"):
            inv.inspect_apk(archive(BASE), "not-a-flavor")
        with self.assertRaisesRegex(ValueError, "Missing Kotlin"):
            inv.inspect_apk(archive([r for r in BASE if r[0] != inv.FINGERPRINT]), "ordinary-release")

    def test_duplicate_and_unsafe_paths(self):
        with self.assertRaisesRegex(ValueError, "Duplicate"):
            inv.inspect_apk(archive(BASE + [BASE[0]]), "ordinary-release")
        for name in ("../fixture", "/fixture", "a/../fixture", "a//b", "a\\b", "C:/fixture",
                     "assets/\x01bad"):
            with self.subTest(name=name), self.assertRaisesRegex(ValueError, "Invalid APK entry"):
                inv.inspect_apk(archive(BASE + [(name, b"fixture")]), "ordinary-release")

    def test_symlink_and_encrypted_metadata(self):
        link = zipfile.ZipInfo("assets/link")
        link.create_system = 3
        link.external_attr = (stat.S_IFLNK | 0o777) << 16
        with self.assertRaisesRegex(ValueError, "symlink"):
            inv.inspect_apk(archive(BASE + [(link, b"fixture")]), "ordinary-release")
        encrypted = zipfile.ZipInfo("assets/encrypted")
        encrypted.flag_bits = 1
        with self.assertRaisesRegex(ValueError, "Encrypted"):
            inv.check_name(encrypted)

    def test_bounded_inventory_without_large_allocations(self):
        for field, cap in (("MAX_APK", 1), ("MAX_ENTRIES", 1),
                           ("MAX_ENTRY", 1), ("MAX_TOTAL", 1)):
            with self.subTest(field=field), patch.object(inv, field, cap):
                with self.assertRaises(ValueError):
                    inv.inspect_apk(archive(BASE), "ordinary-release")

    def test_corrupt_archive_and_cli_does_not_replace_output(self):
        with self.assertRaises(zipfile.BadZipFile):
            inv.inspect_apk(io.BytesIO(b"not an APK"), "ordinary-release")
        with tempfile.TemporaryDirectory() as d:
            apk = Path(d) / "fixture.apk"
            out = Path(d) / "report.json"
            apk.write_bytes(archive(BASE).getvalue())
            args = [str(apk), "--flavor", "ordinary-release", "--output", str(out)]
            self.assertEqual(0, inv.main(args))
            old = out.read_bytes()
            self.assertEqual(1, inv.main(args))
            self.assertEqual(old, out.read_bytes())
            self.assertEqual(1, inv.main([str(apk), "--flavor", "ordinary-release", "--output", str(apk)]))


if __name__ == "__main__":
    unittest.main()
