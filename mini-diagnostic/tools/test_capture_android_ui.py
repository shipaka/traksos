"""Unit checks for emulator viewport freshness; no adb device required."""
import subprocess
import unittest
from unittest.mock import patch, call
import xml.etree.ElementTree as ET

import capture_android_ui as ui


GOOD = b'<hierarchy><node text="Fresh" bounds="[0,0][20,20]"/></hierarchy>'
RM = call("shell", "rm", "-f", ui.DUMP)
DUMP = call("shell", "uiautomator", "dump", ui.DUMP, timeout=20)
CAT = call("shell", "cat", ui.DUMP)


class FreshHierarchyTest(unittest.TestCase):
    def test_removes_previous_xml_before_each_dump(self):
        with patch.object(ui, "adb", side_effect=[b"", b"ok", GOOD]) as adb:
            root, raw = ui.hierarchy()
        self.assertEqual(raw, GOOD)
        self.assertEqual(root.find("node").get("text"), "Fresh")
        self.assertEqual(adb.call_args_list, [RM, DUMP, CAT])

    def test_null_root_does_not_read_old_xml(self):
        with patch.object(ui, "adb", side_effect=[
            b"", b"ERROR: null root node returned by UiTestAutomationBridge.",
            b"", b"ok", GOOD,
        ]) as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.hierarchy()[1], GOOD)
        self.assertEqual(adb.call_args_list, [RM, DUMP, RM, DUMP, CAT])

    def test_missing_dump_file_retries_with_fresh_removal(self):
        missing = subprocess.CalledProcessError(1, ["adb", "cat"])
        with patch.object(ui, "adb", side_effect=[
            b"", b"ok", missing, b"", b"ok", GOOD,
        ]) as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.hierarchy()[1], GOOD)
        self.assertEqual(adb.call_args_list, [RM, DUMP, CAT, RM, DUMP, CAT])

    def test_empty_hierarchy_retries(self):
        with patch.object(ui, "adb", side_effect=[
            b"", b"ok", b"<hierarchy/>", b"", b"ok", GOOD,
        ]), patch.object(ui.time, "sleep"):
            self.assertEqual(ui.hierarchy()[1], GOOD)

    def test_reveal_fails_closed_without_blind_swipe(self):
        with patch.object(ui, "adb", side_effect=[
            b"", b"null root node", b"", b"null root node",
            b"", b"null root node",
        ]) as adb, patch.object(ui.time, "sleep"):
            with self.assertRaises(ET.ParseError):
                ui.reveal("База ошибок")
        self.assertEqual(adb.call_args_list, [RM, DUMP, RM, DUMP, RM, DUMP])


class ConnectionControlTests(unittest.TestCase):
    def test_requires_exact_owned_clickable_parent_and_disabled_stays_disabled(self):
        def tree(enabled,pkg=ui.PACKAGE):
            return ET.fromstring(f'<hierarchy><node package="{pkg}" clickable="true" enabled="{enabled}" bounds="[20,30][280,100]">'
                f'<node package="{pkg}" text="Найти Bluetooth-адаптер" bounds="[30,35][270,90]"/></node></hierarchy>')
        name="Найти Bluetooth-адаптер"
        self.assertIs(ui.exact_clickable_enabled(tree("false"),name),False)
        self.assertIs(ui.exact_clickable_enabled(tree("true"),name),True)
        self.assertIsNone(ui.exact_clickable_enabled(tree("true","com.android.systemui"),name))
        self.assertIsNone(ui.exact_clickable_enabled(tree("true"),"Найти"))

if __name__ == "__main__":
    unittest.main()
