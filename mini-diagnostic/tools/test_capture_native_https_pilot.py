"""Device-free checks for the native pilot startup guard."""
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
import capture_native_https_pilot as pilot

def root(package, label="Войти", bounds="[1,2][50,70]"):
    return ET.fromstring(f'<hierarchy><node package="{package}" text="{label}" bounds="{bounds}"/></hierarchy>')

class NativePilotStartup(unittest.TestCase):
    def test_exact_visible_sign_in_on_the_mini_home(self):
        self.assertFalse(pilot.owns_visible_home(root("com.android.launcher3")))
        self.assertFalse(pilot.owns_visible_home(ET.fromstring("<hierarchy/>")))
        self.assertFalse(pilot.owns_visible_home(root(pilot.PACKAGE,"Другой экран")))
        self.assertFalse(pilot.owns_visible_home(root(pilot.PACKAGE,bounds="[0,0][0,0]")))
        self.assertTrue(pilot.owns_visible_home(root(pilot.PACKAGE)))

    def test_first_fresh_mini_home_passes_without_focus_metadata(self):
        with patch.object(pilot,"hierarchy",return_value=(root(pilot.PACKAGE),b"")) as dump, \
             patch.object(pilot.time,"sleep") as sleep, patch.object(pilot,"adb") as adb:
            pilot.await_fresh_home()
        dump.assert_called_once_with()
        sleep.assert_not_called()
        adb.assert_not_called()

    def test_retries_null_root_then_foreign_window_before_mini_home(self):
        trees=[ET.ParseError("null root"),(root("wrong.app"),b""),(root(pilot.PACKAGE),b"")]
        with patch.object(pilot,"hierarchy",side_effect=trees) as dump, \
             patch.object(pilot.time,"sleep") as sleep, patch.object(pilot,"adb") as adb:
            pilot.await_fresh_home()
        self.assertEqual(dump.call_count,3)
        self.assertEqual(sleep.call_count,2)
        adb.assert_not_called()

    def test_foreign_window_times_out_without_tap_or_swipe(self):
        with patch.object(pilot.time,"monotonic",side_effect=[0,0,81]), \
             patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"hierarchy",return_value=(root("wrong.app"),b"")) as dump, \
             patch.object(pilot,"adb") as adb:
            with self.assertRaises(RuntimeError):
                pilot.await_fresh_home()
        dump.assert_called_once_with()
        adb.assert_not_called()

if __name__=="__main__":
    unittest.main()
