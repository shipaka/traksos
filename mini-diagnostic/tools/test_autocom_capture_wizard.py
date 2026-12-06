import unittest
from autocom_capture_wizard import usb_interfaces

class CaptureWizardTest(unittest.TestCase):
    def test_linux(self):
        self.assertEqual(usb_interfaces("1. eth0\n2. usbmon1 (USB bus)\n3. usbmon2\n4. any"),["usbmon1","usbmon2"])
    def test_windows(self):
        name=r"\\.\USBPcap1"
        self.assertEqual(usb_interfaces("1. "+name+" (USBPcap)\n2. Ethernet\n3. "+name),[name])
    def test_unrelated(self):
        self.assertEqual(usb_interfaces("1. wlan0\n2. fakeusbmon0\n3. usbmonX"),[])
