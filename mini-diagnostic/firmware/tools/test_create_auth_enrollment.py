import csv
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch

from create_auth_enrollment import create, MAGIC

class EnrollmentTest(unittest.TestCase):
    def test_exact_matching_files_and_no_overwrite(self):
        with tempfile.TemporaryDirectory() as tmp:
            out = Path(tmp) / "new"
            with patch("create_auth_enrollment.secrets.token_bytes", side_effect=[bytes(range(1,17)),bytes(range(32,64))]):
                ident = create(out)
            raw = (out / "phone-enrollment.bin").read_bytes()
            self.assertEqual(len(raw), 56)
            self.assertEqual(raw[:8], MAGIC)
            self.assertEqual(raw[8:24].hex(), ident)
            with (out / "adapter-nvs.csv").open(newline="", encoding="ascii") as f:
                rows = list(csv.DictReader(f))
            self.assertEqual(rows[0]["key"], "mini-auth")
            self.assertEqual(rows[1]["value"], raw[8:24].hex())
            self.assertEqual(rows[2]["value"], raw[24:].hex())
            with self.assertRaises(FileExistsError):
                create(out)
            self.assertEqual(raw, (out / "phone-enrollment.bin").read_bytes())

if __name__ == "__main__":
    unittest.main()
