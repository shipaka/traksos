import json
from pathlib import Path
import tempfile
import unittest
import warnings
import zipfile

from verify_source_manifest import ASSET, expected_manifest, verify

class SourceManifestTest(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name) / "sources"
        self.root.mkdir()
        (self.root / "B.kt").write_bytes(b"second\n")
        (self.root / "A.kt").write_bytes(b"first\n")
        self.apk = Path(self.temp.name) / "test.apk"

    def package(self, manifest=None, duplicate=False):
        with zipfile.ZipFile(self.apk, "w") as z:
            if manifest is not None:
                z.writestr(ASSET, json.dumps(manifest))
                if duplicate:
                    with warnings.catch_warnings():
                        warnings.simplefilter("ignore", UserWarning)
                        z.writestr(ASSET, json.dumps(manifest))

    def test_exact_manifest_and_stable_order(self):
        expected = expected_manifest(self.root)
        self.assertEqual(["A.kt", "B.kt"], [x["path"] for x in expected["files"]])
        self.package(expected)
        result = verify(self.apk, self.root)
        self.assertTrue(result["verifiedAgainstCheckout"])
        self.assertFalse(result["apkSignatureVerified"])
        self.assertEqual(64, len(result["apkSha256"]))

    def test_change_add_remove_are_detected(self):
        expected = expected_manifest(self.root)
        self.package(expected)
        (self.root / "A.kt").write_bytes(b"changed")
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)
        (self.root / "A.kt").write_bytes(b"first\n")
        (self.root / "C.kt").write_bytes(b"new")
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)
        (self.root / "C.kt").unlink()
        (self.root / "B.kt").unlink()
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)

    def test_missing_duplicate_and_forged_manifest(self):
        self.package()
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)
        expected = expected_manifest(self.root)
        self.package(expected, duplicate=True)
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)
        self.package({**expected, "bundleSha256": "0"*64})
        with self.assertRaises(ValueError):
            verify(self.apk, self.root)

if __name__ == "__main__":
    unittest.main()
