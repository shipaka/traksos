import tempfile
import unittest
from pathlib import Path
from autocom_startup_wizard import header_present, windows_interfaces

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
