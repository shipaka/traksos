"""Device-free checks for the native pilot startup guard."""
import unittest
from unittest.mock import patch
import xml.etree.ElementTree as ET
import capture_native_https_pilot as pilot

def root(package):
    return ET.fromstring(f'<hierarchy><node package="{package}" text="Войти" bounds="[1,2][50,70]"/></hierarchy>')

class NativePilotStartup(unittest.TestCase):
    def test_requires_matching_package_not_launcher_or_empty_root(self):
        self.assertFalse(pilot.owns_visible_home(root("com.android.launcher3")))
        self.assertFalse(pilot.owns_visible_home(ET.fromstring("<hierarchy/>")))
        self.assertTrue(pilot.owns_visible_home(root(pilot.PACKAGE)))

    def test_tolerates_null_root_and_rechecks_foreground(self):
        with patch.object(pilot,"app_has_focus",side_effect=[False,True,True,True]) as focus, \
             patch.object(pilot,"hierarchy",side_effect=[ET.ParseError("null root"),(root("wrong.app"),b""),(root(pilot.PACKAGE),b"")]) as dump, \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            pilot.await_fresh_home()
        self.assertEqual(focus.call_count,4)
        self.assertEqual(dump.call_count,3)
        adb.assert_not_called()

    def test_foreign_window_fails_without_tap_or_swipe(self):
        with patch.object(pilot,"app_has_focus",return_value=False), \
             patch.object(pilot.time,"monotonic",side_effect=[0,0,81]), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"hierarchy") as dump,patch.object(pilot,"adb") as adb:
            with self.assertRaises(RuntimeError):
                pilot.await_fresh_home()
        dump.assert_not_called()
        adb.assert_not_called()

if __name__=="__main__":
    unittest.main()
