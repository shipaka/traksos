#!/usr/bin/env python3
import contextlib
import importlib.util
import io
import pathlib
import subprocess
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location(
    "diagnostic_source_guard", pathlib.Path(__file__).with_name("check-diagnostic-source-guard.py")
)
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


class SourceGuardTest(unittest.TestCase):
    def test_recognizable_originals(self):
        for path in (
            "FW 3201.rar", "FW3200.zip", "mini-diagnostic/input/BrandSpecificData_01.SDF",
            "archive/Scan.mdb.gz", "logs/a.PCAPNG", "tools/Main.exe", "Main.exe.config",
            "vendor/FTD2XX.dll", "mini-diagnostic/autocom/Flash.bin",
            "mini-diagnostic/Logfile(1).CSV", "logs/USBPcap_1.csv",
            "mini-diagnostic/autocom/raw-export.json", "private/.private-diagnostic-sources/a.kt",
            "mini-diagnostic/autocom-manual.pdf", "mini-diagnostic/diag.dli",
            "captures/Bluetooth Virtual Sniffer 001.json",
            "vendor/DELPHI/Original/records.tsv", "diag\\FW_3201\\flash.hex",
            "db/diagnostic.accdb.7z", "captures/btsnoop_hci.log",
        ):
            with self.subTest(path=path):
                self.assertIsNotNone(guard.category(path))

    def test_project_assets_and_authored_refs(self):
        for path in (
            "mini-diagnostic/docs/autocom-source-audit.md",
            "mini-diagnostic/app/src/main/java/AutocomHome.kt",
            "mini-diagnostic/tools/autocom_capture_wizard.py",
            "mini-diagnostic/firmware/src/main.cpp",
            "mini-diagnostic/tools/README_AUTOCOM_STARTUP_RU.txt",
            "server/src/shop-data/index.0.gzpart", "scripts/shop-catalog/data/fit.csv.gz",
            "server/src/shop-data/models.json.gz",
            "server/data/dtc-editorial/wabco-iabs-mm19001-locators.csv",
            "web/assets/traksos-hero.webp", "docs/own-diagram.pdf",
            "mini-diagnostic/docs/autocom-reference.json", "project-owned/firmware.bin",
            "mini-diagnostic/docs/delphi-protocol.md", "public/package.zip",
        ):
            with self.subTest(path=path):
                self.assertIsNone(guard.category(path))

    def test_nul_index_and_duplicate(self):
        total, result = guard.inspect_index(b"safe.md\0secret.pcap\0secret.pcap\0odd-\xff.kt\0")
        self.assertEqual(total, 3)
        self.assertEqual(dict(result), {"raw-db-capture": 1})

    def test_invalid_index_fails_closed(self):
        for raw in (b"", b"missing-terminator", b"safe.md\0\0"):
            with self.subTest(raw=raw):
                with self.assertRaises(ValueError):
                    guard.inspect_index(raw)

    def test_main_redacts_paths_and_checks_cached_index(self):
        output = io.StringIO()
        with patch.object(guard.subprocess, "check_output", return_value=b"SENSITIVE-FILENAME.pcap\0safe.kt\0") as git:
            with contextlib.redirect_stdout(output):
                self.assertEqual(guard.main(), 1)
        self.assertIn("2 indexed paths; 1 rejected", output.getvalue())
        self.assertIn("raw-db-capture: 1", output.getvalue())
        self.assertNotIn("SENSITIVE", output.getvalue())
        self.assertEqual(git.call_args.args[0][-4:], [str(pathlib.Path(guard.__file__).resolve().parent.parent), "ls-files", "-z", "--cached"])
        self.assertEqual(git.call_args.kwargs["stderr"], subprocess.DEVNULL)

    def test_main_clean(self):
        output = io.StringIO()
        with patch.object(guard.subprocess, "check_output", return_value=b"safe.kt\0"):
            with contextlib.redirect_stdout(output):
                self.assertEqual(guard.main(), 0)
        self.assertIn("0 rejected", output.getvalue())

    def test_main_failed_command_redacted(self):
        output = io.StringIO()
        with patch.object(guard.subprocess, "check_output", side_effect=subprocess.CalledProcessError(1, ["SENSITIVE"])):
            with contextlib.redirect_stderr(output):
                self.assertEqual(guard.main(), 2)
        self.assertIn("blocked", output.getvalue())
        self.assertNotIn("SENSITIVE", output.getvalue())

    def test_main_missing_or_malformed_index(self):
        for raw in (b"", b"invalid"):
            with patch.object(guard.subprocess, "check_output", return_value=raw):
                with contextlib.redirect_stderr(io.StringIO()):
                    self.assertEqual(guard.main(), 2)


if __name__ == "__main__":
    unittest.main()
