import io
from contextlib import redirect_stdout
from pathlib import Path
import tempfile
import unittest
from unittest.mock import Mock, patch
from autocom_capture_wizard import usb_interfaces, record_read_session, MAX_CAPTURE

class CaptureWizardTest(unittest.TestCase):
    def test_linux(self):
        self.assertEqual(usb_interfaces("1. eth0\n2. usbmon1 (USB bus)\n3. usbmon2\n4. any"),["usbmon1","usbmon2"])
    def test_windows(self):
        name=r"\\.\USBPcap1"
        self.assertEqual(usb_interfaces("1. "+name+" (USBPcap)\n2. Ethernet\n3. "+name),[name])
    def test_unrelated(self):
        self.assertEqual(usb_interfaces("1. wlan0\n2. fakeusbmon0\n3. usbmonX"),[])


class ReadCaptureReadinessTest(unittest.TestCase):
    def run_capture(self, *, ready=True, status=0, size=32, early_exit=False):
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "read-session.pcapng"
            proc = Mock()
            proc.poll.return_value = status if early_exit else None

            def launch(*args, **kwargs):
                if ready:
                    with path.open("wb") as stream:
                        stream.write(b"\x0a\x0d\x0d\x0a")
                        stream.truncate(size)
                return proc

            def finish(timeout=None):
                proc.poll.return_value = status
                return status

            proc.wait.side_effect = finish
            log = io.StringIO()
            with patch("autocom_capture_wizard.subprocess.Popen", side_effect=launch) as popen, \
                    patch("autocom_capture_wizard.time.monotonic", side_effect=[0, 0 if ready else 16]), \
                    redirect_stdout(log):
                result = record_read_session("tshark", "usbmon1", path)
            command = popen.call_args.args[0]
            self.assertIn("filesize:131072", command)
            self.assertIn("duration:120", command)
            return result, log.getvalue(), proc

    def test_ready_capture(self):
        result, log, proc = self.run_capture()
        self.assertTrue(result)
        self.assertIn("Now connect to ONE ECU", log)
        proc.wait.assert_called_once_with(timeout=135)
        proc.terminate.assert_not_called()

    def test_early_exit_never_prompts_read(self):
        result, log, proc = self.run_capture(early_exit=True)
        self.assertFalse(result)
        self.assertNotIn("Now connect", log)
        proc.wait.assert_not_called()

    def test_timeout_never_prompts_read_and_stops_recorder(self):
        result, log, proc = self.run_capture(ready=False)
        self.assertFalse(result)
        self.assertNotIn("Now connect", log)
        proc.terminate.assert_called_once()
        proc.wait.assert_called_once_with(timeout=5)

    def test_failed_or_truncated_or_oversized_capture(self):
        for kwargs in ({"status": 1}, {"size": 28}, {"size": MAX_CAPTURE}):
            with self.subTest(**kwargs):
                result, _, _ = self.run_capture(**kwargs)
                self.assertFalse(result)
