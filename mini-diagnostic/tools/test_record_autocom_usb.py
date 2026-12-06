import tempfile
import unittest
from pathlib import Path
from record_autocom_usb import capture_args

class CaptureArgsTest(unittest.TestCase):
    def test_passive_command(self):
        with tempfile.TemporaryDirectory() as d:
            output = str(Path(d) / "read.pcapng")
            self.assertEqual(capture_args("tshark", "usbmon1", 90, output),
                             ["tshark", "-i", "usbmon1", "-s", "0", "-a", "duration:90", "-F", "pcapng", "-w", output])
    def test_invalid_selection(self):
        for interface in ("", "-i", "eth0", "wlan0", "any", "usbmon"):
            with self.assertRaises(ValueError):
                capture_args("tshark", interface, 90, "capture.pcapng")
    def test_existing_file_and_duration(self):
        with tempfile.TemporaryDirectory() as d:
            path = Path(d) / "read.pcapng"
            path.touch()
            with self.assertRaises(ValueError):
                capture_args("tshark", "usbmon1", 90, path)
        with self.assertRaises(ValueError):
            capture_args("tshark", "usbmon1", 181, "capture.pcapng")
