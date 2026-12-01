import tempfile
import unittest
from unittest.mock import patch
import subprocess
import json
from pathlib import Path
from autocom_startup_wizard import header_present, windows_interfaces, review_recordings

class StartupWizardTest(unittest.TestCase):
    def test_only_windows_bus(self):
        listing="1. usbmon1\n2. "+r"\\.\USBPcap1"+" (USB)\n3. eth0"
        self.assertEqual(windows_interfaces(listing),[r"\\.\USBPcap1"])
    def test_header_hint(self):
        with tempfile.TemporaryDirectory() as d:
            p=Path(d)/"capture.pcapng"
            self.assertFalse(header_present(p))
            p.write_bytes(b"bad")
            self.assertFalse(header_present(p))
            p.write_bytes(b"\x0a\x0d\x0d\x0a")
            self.assertTrue(header_present(p))

    def test_automatic_report_local_and_no_replay(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            payload={"schema":1,"replay_authorized":False,"ecu_read_verified":False,
                     "result":"NEEDS_MORE_EVIDENCE"}
            with patch("autocom_startup_wizard.subprocess.run",
                       return_value=subprocess.CompletedProcess([],0,json.dumps(payload).encode(),b"")) as run:
                result=review_recordings("tshark",folder)
                self.assertEqual(json.loads(result.read_text()),payload)
                self.assertIn("--auto",run.call_args.args[0])
    def test_failed_or_unexpected_review_does_not_make_report(self):
        with tempfile.TemporaryDirectory() as d:
            folder=Path(d)
            with patch("autocom_startup_wizard.subprocess.run",
                       return_value=subprocess.CompletedProcess([],0,b"{}",b"")):
                self.assertIsNone(review_recordings("tshark",folder))
            self.assertFalse((folder/"usb-evidence-summary.json").exists())
            with patch("autocom_startup_wizard.subprocess.run",side_effect=subprocess.CalledProcessError(2,[])):
                self.assertIsNone(review_recordings("tshark",folder))
