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


    def test_reveal_swipes_inside_current_app_scroll_viewport(self):
        before = b'<hierarchy><node scrollable="true" package="ru.traksos.minidiagnostic" bounds="[30,400][930,900]"/><node scrollable="true" package="com.android.systemui" bounds="[0,0][960,1920]"/></hierarchy>'
        after = b'<hierarchy><node text="Fresh" bounds="[60,500][400,560]"/></hierarchy>'
        with patch.object(ui, "hierarchy", side_effect=[
            (ET.fromstring(before), before), (ET.fromstring(after), after)
        ]), patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal("Fresh")[1], after)
        adb.assert_called_once_with("shell", "input", "swipe", "480", "837", "480", "462", "400")

    def test_reveal_does_not_swipe_without_app_scroll_viewport(self):
        raw = b'<hierarchy><node text="Fixed banner" bounds="[0,0][960,400]"/><node scrollable="true" package="com.android.systemui" bounds="[0,0][960,1920]"/></hierarchy>'
        with patch.object(ui, "hierarchy", return_value=(ET.fromstring(raw), raw)), patch.object(ui, "adb") as adb:
            with self.assertRaisesRegex(RuntimeError, "No app scroll viewport"):
                ui.reveal("Fresh")
        adb.assert_not_called()

    def test_reveal_uses_fresh_viewport_after_each_swipe(self):
        first = b'<hierarchy><node scrollable="true" bounds="[0,100][200,500]"/></hierarchy>'
        second = b'<hierarchy><node scrollable="true" bounds="[0,200][200,400]"/></hierarchy>'
        third = b'<hierarchy><node text="Fresh" bounds="[20,250][180,300]"/></hierarchy>'
        with patch.object(ui, "hierarchy", side_effect=[(ET.fromstring(raw), raw) for raw in (first, second, third)]), patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal("Fresh")[1], third)
        self.assertEqual(adb.call_args_list, [
            call("shell", "input", "swipe", "100", "450", "100", "150", "400"),
            call("shell", "input", "swipe", "100", "375", "100", "225", "400"),
        ])


    def test_reveal_can_reach_target_beyond_five_gestures(self):
        before = b'<hierarchy><node scrollable="true" bounds="[0,100][200,300]"/></hierarchy>'
        after = b'<hierarchy><node text="Fresh" bounds="[20,150][180,210]"/></hierarchy>'
        with patch.object(ui, "hierarchy", side_effect=[(ET.fromstring(raw), raw) for raw in [before]*7+[after]]), patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal("Fresh")[1], after)
        self.assertEqual(adb.call_count, 7)

    def test_reveal_has_bounded_search_and_fails_if_target_absent(self):
        raw = b'<hierarchy><node scrollable="true" bounds="[0,100][200,300]"/></hierarchy>'
        with patch.object(ui, "hierarchy", return_value=(ET.fromstring(raw), raw)) as hierarchy, patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "Unable to reveal scroll target"):
                ui.reveal("Fresh")
        self.assertEqual(hierarchy.call_count, 13)
        self.assertEqual(adb.call_count, 12)


if __name__ == "__main__":
    unittest.main()
