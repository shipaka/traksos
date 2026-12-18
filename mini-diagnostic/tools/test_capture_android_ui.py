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


class AutocomReportViewportTest(unittest.TestCase):
    def test_requires_all_three_stages_visible_without_identifiers(self):
        tree=ET.Element("hierarchy")
        port=ET.SubElement(tree,"node",{"scrollable":"true","package":ui.PACKAGE,"bounds":"[20,100][600,600]"})
        stage=[]
        for i,label in enumerate(ui.AUTOCOM_REPORT_STAGES):
            stage.append(ET.SubElement(port,"node",{"package":ui.PACKAGE,"text":label,
                "bounds":f"[25,{120+i*80}][570,{170+i*80}]"}))
        self.assertTrue(ui.visible_report_summary(tree))
        stage[2].set("bounds","[25,588][570,600]")
        self.assertFalse(ui.visible_report_summary(tree))
        stage[2].set("bounds","[25,280][570,330]")
        ET.SubElement(port,"node",{"package":ui.PACKAGE,"text":"adapter 01:23:45:67:89:AB"})
        self.assertFalse(ui.visible_report_summary(tree))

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

class RevealViewportTests(unittest.TestCase):
    def xml(self, *, bounds=None, target_package=None):
        viewport = (f'<node scrollable="true" package="{ui.PACKAGE}" bounds="{bounds}"/>'
                    if bounds else '')
        target = (f'<node text="Fresh" package="{target_package}" bounds="[30,35][270,90]"/>'
                  if target_package else '')
        raw = ('<hierarchy><node scrollable="true" package="com.android.systemui" bounds="[0,0][960,1920]"/>'
               + viewport + target + '</hierarchy>').encode()
        return ET.fromstring(raw), raw

    def test_reveal_uses_only_app_bounds_and_refreshes_them_after_swipe(self):
        first = self.xml(bounds="[30,400][930,900]", target_package="com.android.systemui")
        second = self.xml(bounds="[40,600][240,800]")
        found = self.xml(target_package=ui.PACKAGE)
        with patch.object(ui, "hierarchy", side_effect=[first, second, found]), \
             patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal("Fresh")[1], found[1])
        self.assertEqual(adb.call_args_list, [
            call("shell", "input", "swipe", "480", "837", "462", "400"),
            call("shell", "input", "swipe", "140", "775", "625", "400"),
        ])

    def test_reveal_does_not_swipe_when_only_system_bounds_exist(self):
        with patch.object(ui, "hierarchy", return_value=self.xml(target_package="com.android.systemui")), \
             patch.object(ui, "adb") as adb:
            with self.assertRaisesRegex(RuntimeError, "No app scroll viewport"):
                ui.reveal("Fresh")
        adb.assert_not_called()

    def test_reveal_reaches_a_target_after_seventh_swipe(self):
        before = self.xml(bounds="[0,100][200,300]")
        found = self.xml(target_package=ui.PACKAGE)
        with patch.object(ui, "hierarchy", side_effect=[before]*7+[found]), \
             patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal("Fresh")[1], found[1])
        self.assertEqual(adb.call_count,7)

    def test_reveal_stops_at_twelve_swipes(self):
        before = self.xml(bounds="[0,100][200,300]")
        with patch.object(ui, "hierarchy", return_value=before) as hierarchy, \
             patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            with self.assertRaisesRegex(RuntimeError, "Unable to reveal scroll target"):
                ui.reveal("Fresh")
        self.assertEqual(hierarchy.call_count,13)
        self.assertEqual(adb.call_count,12)


if __name__ == "__main__":
    unittest.main()
