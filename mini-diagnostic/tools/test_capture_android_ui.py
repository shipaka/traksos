"""Unit checks for emulator viewport freshness; no adb device required."""
import subprocess
import unittest
from unittest.mock import patch, call
import xml.etree.ElementTree as ET
from pathlib import Path
from tempfile import TemporaryDirectory

import capture_android_ui as ui


GOOD = b'<hierarchy><node text="Fresh" bounds="[0,0][20,20]"/></hierarchy>'
RM = call("shell", "rm", "-f", ui.DUMP)
DUMP = call("shell", "uiautomator", "dump", ui.DUMP, timeout=20)
CAT = call("shell", "cat", ui.DUMP)


class FixtureInstallTests(unittest.TestCase):
    serial = "emulator-5554"
    devices = b"List of devices attached\nemulator-5554\tdevice\n"

    def test_installs_only_on_the_original_emulator(self):
        with TemporaryDirectory() as work:
            apk = Path(work) / "mini-ui-fixture.apk"
            apk.touch()
            with patch.object(ui, "adb", side_effect=[self.devices, b"35", b"", b"Performing Streamed Install\nSuccess\n"]) as adb:
                ui.install_ui_fixture(self.serial, apk)
            self.assertEqual(adb.call_args_list, [
                call("devices"),
                call("-s", self.serial, "shell", "getprop", "ro.build.version.sdk"),
                call("-s", self.serial, "shell", "am", "force-stop", ui.PACKAGE),
                call("-s", self.serial, "install", "-r", str(apk.resolve()), timeout=90),
            ])

    def test_rejects_physical_changed_multiple_and_legacy_devices_before_install(self):
        for responses in ([self.devices.replace(b"emulator-5554", b"phone")],
                          [self.devices.replace(b"5554", b"5556"), b"35"],
                          [self.devices + b"phone\tdevice\n"], [self.devices, b"29"]):
            with self.subTest(responses=responses), patch.object(ui, "adb", side_effect=responses) as adb:
                with self.assertRaises(RuntimeError):
                    ui.install_ui_fixture(self.serial, Path("fixture.apk"))
                self.assertFalse(any("install" in c.args for c in adb.call_args_list))

    def test_requires_confirmation_before_fixture_screens(self):
        with TemporaryDirectory() as work, patch.object(ui, "adb", side_effect=[self.devices, b"35", b"", b"Failure"]):
            apk = Path(work) / "mini-ui-fixture.apk"
            apk.touch()
            with self.assertRaisesRegex(RuntimeError, "not installed"):
                ui.install_ui_fixture(self.serial, apk)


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



class ExactActionTests(unittest.TestCase):
    def tree(self, *, button=False, enabled=True, duplicate=False):
        hint = f'<node package="{ui.PACKAGE}" text="Выберите год и нажмите «Читать машину»." bounds="[0,100][200,140]"/>'
        action = (f'<node package="{ui.PACKAGE}" clickable="true" enabled="{str(enabled).lower()}" bounds="[0,160][200,220]">'
                  f'<node package="{ui.PACKAGE}" text="Читать машину" bounds="[10,170][190,210]"/></node>')
        raw = (f'<hierarchy><node package="{ui.PACKAGE}" scrollable="true" bounds="[0,100][200,300]">'
               + hint + (action if button else "") + (action if duplicate else "") + '</node></hierarchy>').encode()
        return ET.fromstring(raw), raw

    def test_instruction_cannot_satisfy_exact_read_action(self):
        hint_only = self.tree()
        with patch.object(ui, "hierarchy", side_effect=[hint_only, self.tree(button=True)]), \
             patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            ui.tap("Читать машину", exact=True)
        self.assertEqual(adb.call_args_list, [
            call("shell", "input", "swipe", "100", "275", "125", "400"),
            call("shell", "input", "tap", "100", "190"),
        ])

    def test_disabled_or_ambiguous_exact_target_is_not_an_action(self):
        self.assertIsNone(ui.exact_action_point(self.tree(button=True, enabled=False)[0], "Читать машину"))
        self.assertIsNone(ui.exact_action_point(self.tree(button=True, duplicate=True)[0], "Читать машину"))
        self.assertIsNone(ui.exact_action_point(self.tree()[0], "Читать машину"))


class VehicleQuickSearchTests(unittest.TestCase):
    # These viewport dimensions and anchor texts are from exact-head
    # Android35 visual artifact 17828899228 (11-vehicle/failure XML).
    def tree(self, *, lower=False, ready=False, enabled=True, duplicate=False, foreign=False):
        pkg = "com.android.systemui" if foreign else ui.PACKAGE
        titles = ["Тягач / грузовик", "1. Марка грузовика", "Читать машину"] if lower else [
            "Выберите технику", "Способ диагностики", "SAE J1939 · без марки и модели"]
        nodes = "".join(f'<node package="{pkg}" text="{title}" bounds="[48,480][970,564]"/>'
                        for title in titles)
        button = (f'<node package="{pkg}" clickable="true" enabled="{str(enabled).lower()}" bounds="[48,1200][1032,1350]">'
                  f'<node package="{pkg}" text="{ui.QUICK_TRUCK_SEARCH}" bounds="[215,1240][865,1310]"/></node>')
        if ready:
            nodes += button * (2 if duplicate else 1)
        raw = (f'<hierarchy><node scrollable="true" package="{pkg}" bounds="[0,276][1080,1650]">'
               + nodes + '</node></hierarchy>').encode()
        return ET.fromstring(raw), raw

    def test_slow_overlap_and_reverse_after_overshoot(self):
        top, bottom, target = self.tree(), self.tree(lower=True), self.tree(ready=True)
        with patch.object(ui, "hierarchy", side_effect=[top,bottom,target]), \
             patch.object(ui, "adb") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.reveal_quick_truck_search(click=True)[1],target[1])
        self.assertEqual(adb.call_args_list, [
            call("shell", "input", "swipe", "540", "1114", "540", "812", "650"),
            call("shell", "input", "swipe", "540", "812", "540", "1114", "650"),
            call("shell", "input", "tap", "540", "1275")])

    def test_generic_brand_screen_does_not_look_like_vehicle_picker(self):
        raw = (f'<hierarchy><node scrollable="true" package="{ui.PACKAGE}" bounds="[0,448][1080,1824]">'
               f'<node package="{ui.PACKAGE}" text="Марка грузовика" bounds="[48,663][629,759]"/>'
               f'<node package="{ui.PACKAGE}" text="SAE J1939 · без марки и модели" bounds="[216,831][864,891]"/>'
               '</node></hierarchy>').encode()
        with patch.object(ui,"hierarchy",return_value=(ET.fromstring(raw),raw)), patch.object(ui,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError, "not safely actionable"):
                ui.reveal_quick_truck_search(click=True)
            adb.assert_not_called()

    def test_return_from_dialog_requires_control_but_does_not_click(self):
        target = self.tree(ready=True)
        with patch.object(ui, "hierarchy", return_value=target), patch.object(ui,"adb") as adb:
            self.assertEqual(ui.reveal_quick_truck_search()[1],target[1])
        adb.assert_not_called()

    def test_disabled_duplicate_foreign_do_not_swipe_or_tap(self):
        for state in [self.tree(ready=True,enabled=False), self.tree(ready=True,duplicate=True),
                      self.tree(foreign=True)]:
            with patch.object(ui,"hierarchy",return_value=state), patch.object(ui,"adb") as adb:
                with self.assertRaisesRegex(RuntimeError, "not safely actionable"):
                    ui.reveal_quick_truck_search(click=True)
                adb.assert_not_called()

    def test_missing_target_stays_bounded(self):
        with patch.object(ui,"hierarchy",return_value=self.tree()) as h, \
             patch.object(ui,"adb") as adb, patch.object(ui.time,"sleep"):
            with self.assertRaisesRegex(RuntimeError, "Unable to reveal"):
                ui.reveal_quick_truck_search(click=True)
        self.assertEqual(h.call_count,13)
        self.assertEqual(adb.call_count,12)


class SelectedVehicleContractTests(unittest.TestCase):
    def tree(self, summary, *, enabled=True, duplicate=False, foreign=False, hidden=False):
        pkg="com.android.systemui" if foreign else ui.PACKAGE
        node=(f'<node package="{pkg}" text="{summary}" bounds="[48,1340][1032,1400]"/>')
        button=(f'<node package="{pkg}" clickable="true" enabled="{str(enabled).lower()}" bounds="[48,1458][1032,1620]">'
                f'<node package="{pkg}" text="Читать машину" bounds="[384,1509][697,1569]"/></node>')
        year=(f'<node package="{pkg}" clickable="true" enabled="true" bounds="[48,1190][1032,1334]">'
              f'<node package="{pkg}" text="2023" bounds="[491,1230][589,1290]"/></node>')
        raw=(f'<hierarchy><node package="{pkg}" scrollable="true" bounds="[0,276][1080,1650]">'
             +year+node+button+(button if duplicate else "")+
             ('<node text="Ошибок нет" bounds="[48,1200][200,1240]"/>' if hidden else '')+'</node></hierarchy>')
        return ET.fromstring(raw)

    def verify(self,root,expected):
        ui.assert_screen_contract(root,"read",forbidden=("Ошибок нет",),exact_labels=(expected,),
                                  enabled_actions=("2023","Читать машину"))

    def test_exact_model_year_and_enabled_action_for_both_normal_paths(self):
        for expected in ("MAN · TGX · 2023","Hyundai · HD78 · 2023"):
            self.verify(self.tree(expected),expected)

    def test_mismatch_unowned_disabled_duplicate_and_hidden_fail_closed(self):
        expected="MAN · TGX · 2023"
        for root in (self.tree("MAN · TGX · 2022"),self.tree("MAN · TGS · 2023"),
                     self.tree("MAN · TGX · 2023 / справка"),self.tree(expected,enabled=False),
                     self.tree(expected,duplicate=True),self.tree(expected,foreign=True),
                     self.tree(expected,hidden=True)):
            with self.assertRaises(RuntimeError):
                self.verify(root,expected)



class CatalogYearScrollTests(unittest.TestCase):
    def tree(self, years, *, disabled=(), foreign=False, heading=True):
        package="com.android.systemui" if foreign else ui.PACKAGE
        title=(f'<node package="{package}" text="Год выпуска · G-серия" bounds="[269,324][1032,396]"/>' if heading else "")
        rows=""
        for i,year in enumerate(years):
            top=759+135*i
            enabled=str(year not in disabled).lower()
            rows+=(f'<node package="{package}" clickable="true" enabled="{enabled}" bounds="[48,{top}][1032,{top+120}]">'
                   f'<node package="{package}" text="{year}" bounds="[90,{top+8}][204,{top+100}]"/></node>')
        raw=(f'<hierarchy>{title}<node package="{package}" scrollable="true" bounds="[48,759][1032,1800]">{rows}</node></hierarchy>').encode()
        return ET.fromstring(raw),raw

    def test_exact_35_overshoot_recovers_upward(self):
        # Android35 #2228 artifact viewport and descending 1996–1990 labels.
        old=self.tree(range(1996,1989,-1),disabled=range(1996,1989,-1))
        found=self.tree(range(2014,2007,-1))
        self.assertEqual(ui.catalog_year_action(old[0],"2011"),("swipe",540,1165,1393))
        with patch.object(ui,"hierarchy",side_effect=[old,found]), patch.object(ui,"adb") as adb, patch.object(ui.time,"sleep"):
            ui.tap_catalog_year("2011")
        self.assertEqual(adb.call_args_list,[
            call("shell","input","swipe","540","1165","540","1393","650"),
            call("shell","input","tap","147","1218"),
        ])

    def test_newest_years_scroll_toward_old_and_disabled_stays_inactive(self):
        newest=self.tree(range(2026,2019,-1),disabled=range(2026,2019,-1))
        self.assertEqual(ui.catalog_year_action(newest[0],"2011"),("swipe",540,1393,1165))
        self.assertIsNone(ui.catalog_year_action(newest[0],"2023"))
        self.assertIsNone(ui.catalog_year_action(self.tree(range(2026,2019,-1),foreign=True)[0],"2011"))
        self.assertIsNone(ui.catalog_year_action(self.tree(range(2026,2019,-1),heading=False)[0],"2011"))
        self.assertIsNone(ui.catalog_year_action(self.tree([2022,2023,2021])[0],"2011"))




class VehicleVariantResolutionTest(unittest.TestCase):
    def tree(self, label="MAN · TGX · 2023", *, enabled=True, pkg=ui.PACKAGE):
        raw = f'<hierarchy><node package="{pkg}" text="{label}" bounds="[48,1458][393,1518]"/>'
        for text, y in (("2023", 1284), ("Читать машину", 1548)):
            raw += (f'<node package="{pkg}" clickable="true" enabled="{str(enabled).lower()}" bounds="[48,{y}][1032,{y+100}]">'
                    f'<node package="{pkg}" text="{text}" bounds="[384,{y+10}][697,{y+70}]"/></node>')
        raw += '</hierarchy>'
        return ET.fromstring(raw),raw.encode()

    def test_scrolled_selected_vehicle_stops_without_top_heading(self):
        with patch.object(ui, "hierarchy", return_value=self.tree()), patch.object(ui, "tap") as tap:
            ui.choose_vehicle_variant_if_shown("MAN", "TGX", "2023")
            tap.assert_not_called()

    def test_sibling_disabled_foreign_not_accepted(self):
        for state in (self.tree("MAN · TGS · 2023"), self.tree(enabled=False), self.tree(pkg="android")):
            with patch.object(ui, "hierarchy", return_value=state), patch.object(ui.time, "monotonic", side_effect=[0, 0, 36]), patch.object(ui.time, "sleep"):
                with self.assertRaisesRegex(RuntimeError, "did not resolve"):
                    ui.choose_vehicle_variant_if_shown("MAN", "TGX", "2023")


    def below_fold(self, *, label="Hyundai · HD78 · 2023", pkg=ui.PACKAGE,
                   enabled=True, read_state=None, duplicate=False):
        # Exact Android35 artifact viewport and clipped summary coordinates.
        raw=(f'<hierarchy><node package="{pkg}" enabled="true" scrollable="true" bounds="[0,276][1080,1650]">'
             f'<node package="{pkg}" text="3. Год выпуска" bounds="[48,950][409,1022]"/>'
             f'<node package="{pkg}" text="Выберите год и нажмите «Читать машину»." bounds="[48,1052][1032,1196]"/>'
             f'<node package="{pkg}" clickable="true" enabled="{str(enabled).lower()}" bounds="[48,1448][1032,1592]">'
             f'<node package="{pkg}" text="2023" bounds="[491,1490][589,1550]"/></node>'
             f'<node package="{pkg}" text="{label}" bounds="[48,1622][478,1650]"/>')
        if read_state is not None:
            button=(f'<node package="{pkg}" clickable="true" enabled="{str(read_state).lower()}" bounds="[48,1500][1032,1650]">'
                    f'<node package="{pkg}" text="Читать машину" bounds="[384,1599][697,1650]"/></node>')
            raw+=button+(button if duplicate else "")
        raw+='</node></hierarchy>'
        return ET.fromstring(raw),raw.encode()

    def test_selected_hd78_read_below_fold_scrolls_then_requires_real_action(self):
        hidden=self.below_fold()
        shown=self.tree("Hyundai · HD78 · 2023")
        expected="Hyundai · HD78 · 2023"
        self.assertEqual(ui.selected_vehicle_action(hidden[0],expected,"2023"),("swipe",540,1114,812))
        with patch.object(ui,"hierarchy",side_effect=[hidden,shown]), patch.object(ui,"adb") as adb, \
             patch.object(ui.time,"sleep"), patch.object(ui,"tap") as tap:
            ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
        adb.assert_called_once_with("shell","input","swipe","540","1114","540","812","650")
        tap.assert_not_called()
        ui.assert_screen_contract(shown[0],"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))
        with self.assertRaises(RuntimeError):
            ui.assert_screen_contract(hidden[0],"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))

    def test_mismatch_foreign_disabled_and_ambiguous_never_scroll(self):
        for tree in (self.below_fold(label="Hyundai · HD65 · 2023"),self.below_fold(pkg="android"),
                     self.below_fold(enabled=False),self.below_fold(read_state=False),
                     self.below_fold(read_state=True,duplicate=True)):
            self.assertIsNone(ui.selected_vehicle_action(tree[0],"Hyundai · HD78 · 2023","2023"))
            with patch.object(ui,"hierarchy",return_value=tree), patch.object(ui,"adb") as adb, \
                 patch.object(ui.time,"monotonic",side_effect=[0,0,36]),patch.object(ui.time,"sleep"), \
                 patch.object(ui,"tap") as tap:
                with self.assertRaisesRegex(RuntimeError,"did not resolve"):
                    ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
                adb.assert_not_called()
                tap.assert_not_called()

    def test_hidden_read_never_satisfies_selection_and_scroll_is_bounded(self):
        hidden=self.below_fold()
        with patch.object(ui,"hierarchy",return_value=hidden), patch.object(ui,"adb") as adb, \
             patch.object(ui.time,"sleep"),patch.object(ui,"tap") as tap:
            with self.assertRaisesRegex(RuntimeError,"did not resolve"):
                ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
        self.assertEqual(adb.call_count,4)
        tap.assert_not_called()


    def clipped_year(self, *, make="Hyundai", model="HD78", year="2023", pkg=ui.PACKAGE,
                     year_enabled=True, brand_enabled=True, model_enabled=True, duplicate=False,
                     heading=True, bad_order=False, wrong_summary=False, year_high=False):
        # Main push 6854400c Android35 failure: no summary and year clipped.
        def field(text, y, enabled):
            return (f'<node package="{pkg}" enabled="{str(enabled).lower()}" clickable="true" bounds="[48,{y}][1032,{min(y+144,1653)}]">'
                    f'<node package="{pkg}" text="{text}" bounds="[491,{y+42}][589,{min(y+102,1650)}]"/></node>')
        raw=(f'<hierarchy><node package="{pkg}" scrollable="true" bounds="[0,276][1080,1650]">'
             f'<node package="{pkg}" text="1. Марка грузовика" bounds="[90,501][561,573]"/>' +field(make,597,brand_enabled)+
             f'<node package="{pkg}" text="2. Серия / модель" bounds="[90,765][521,837]"/>'+field(model,861,model_enabled))
        if heading:
            raw+=f'<node package="{pkg}" text="3. Год выпуска" bounds="[48,1077][409,1149]"/>'
        raw+=f'<node package="{pkg}" text="Выберите год и нажмите «Читать машину»." bounds="[48,1179][1032,1323]"/>'
        raw+=field(year, 900 if bad_order else 1130 if year_high else 1575, year_enabled)
        if duplicate:raw+=field(model,850,model_enabled)
        if wrong_summary:raw+=f'<node package="{pkg}" text="Hyundai · HD65 · 2023" bounds="[48,1622][478,1650]"/>'
        raw+='</node></hierarchy>'
        return ET.fromstring(raw),raw.encode()

    def test_exact_clipped_year_scrolls_to_summary_then_read(self):
        expected="Hyundai · HD78 · 2023"
        states=[self.clipped_year(),self.below_fold(),self.tree(expected)]
        self.assertEqual(ui.selected_vehicle_action(states[0][0],expected,"2023"),("swipe",540,1114,812))
        with patch.object(ui,"hierarchy",side_effect=states),patch.object(ui,"adb") as adb, \
             patch.object(ui.time,"sleep"),patch.object(ui,"tap") as tap:
            ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")]*2)
        tap.assert_not_called()
        for tree,_ in states[:2]:
            with self.assertRaises(RuntimeError):
                ui.assert_screen_contract(tree,"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))
        ui.assert_screen_contract(states[2][0],"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))

    def test_no_summary_requires_exact_controls_order_and_no_conflict(self):
        expected="Hyundai · HD78 · 2023"
        cases=(self.clipped_year(make="MAN"),self.clipped_year(model="HD65"),self.clipped_year(year="2022"),
               self.clipped_year(pkg="android"),self.clipped_year(year_enabled=False),
               self.clipped_year(brand_enabled=False),self.clipped_year(model_enabled=False),self.clipped_year(duplicate=True),
               self.clipped_year(heading=False),self.clipped_year(bad_order=True),self.clipped_year(year_high=True),
               self.clipped_year(wrong_summary=True))
        for state in cases:
            self.assertIsNone(ui.selected_vehicle_action(state[0],expected,"2023"))
            with patch.object(ui,"hierarchy",return_value=state),patch.object(ui,"adb") as adb, \
                 patch.object(ui.time,"monotonic",side_effect=[0,0,36]),patch.object(ui.time,"sleep"),patch.object(ui,"tap") as tap:
                with self.assertRaisesRegex(RuntimeError,"did not resolve"):
                    ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
                adb.assert_not_called();tap.assert_not_called()


    def safety_at_fold(self, *, make="Hyundai", model="HD78", year="2023",
                       pkg=ui.PACKAGE, year_enabled=True, warning=True,
                       notice_top=1433, notice_bottom=1625, duplicate=False,
                       wrong_summary=False, read_disabled=False):
        # Actual da91 Android35 failure: year center y1295 (only 11px above
        # former 75% threshold), followed by exact visible safety paragraph.
        root=ET.Element("hierarchy")
        view=ET.SubElement(root,"node",package=pkg,scrollable="true",bounds="[0,276][1080,1650]")
        def field(heading,value,y,enabled=True):
            ET.SubElement(view,"node",package=pkg,text=heading,bounds=f"[84,{y}][479,{y+60}]")
            owner=ET.SubElement(view,"node",package=pkg,clickable="true",enabled=str(enabled).lower(),
                                bounds=f"[84,{y+72}][996,{y+216}]")
            ET.SubElement(owner,"node",package=pkg,text=value,bounds=f"[461,{y+114}][619,{y+174}]")
        field("1. Марка грузовика",make,695)
        field("2. Серия / модель",model,923)
        field("3. Год выпуска",year,1151,year_enabled)
        safety=("Перед чтением остановите машину, включите стояночный тормоз, выключите двигатель. "
                "Проверьте подключение и зажигание по инструкции. Отключите другие сканеры.")
        if warning:
            for _ in range(2 if duplicate else 1):
                ET.SubElement(view,"node",package=pkg,text=safety,bounds=f"[48,{notice_top}][1032,{notice_bottom}]")
        if wrong_summary:
            ET.SubElement(view,"node",package=pkg,text="Hyundai · HD65 · 2023",bounds="[48,1626][478,1650]")
        if read_disabled:
            owner=ET.SubElement(view,"node",package=pkg,clickable="true",enabled="false",bounds="[48,1580][1032,1650]")
            ET.SubElement(owner,"node",package=pkg,text="Читать машину",bounds="[384,1599][697,1650]")
        return root,ET.tostring(root)

    def test_exact_safety_paragraph_at_fold_scrolls_then_requires_real_read(self):
        expected="Hyundai · HD78 · 2023"
        hidden=self.safety_at_fold()
        shown=self.tree(expected)
        self.assertEqual(ui.selected_vehicle_action(hidden[0],expected,"2023"),("swipe",540,1114,812))
        with patch.object(ui,"hierarchy",side_effect=[hidden,shown]),patch.object(ui,"adb") as adb, \
             patch.object(ui.time,"sleep"),patch.object(ui,"tap") as tap:
            ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
        adb.assert_called_once_with("shell","input","swipe","540","1114","540","812","650")
        tap.assert_not_called()
        with self.assertRaises(RuntimeError):
            ui.assert_screen_contract(hidden[0],"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))
        ui.assert_screen_contract(shown[0],"read",exact_labels=(expected,),enabled_actions=("2023","Читать машину"))

    def test_safety_anchor_does_not_weaken_identity_order_or_disabled_guards(self):
        expected="Hyundai · HD78 · 2023"
        cases=(self.safety_at_fold(warning=False),self.safety_at_fold(notice_bottom=1500),
               self.safety_at_fold(notice_top=1100),self.safety_at_fold(duplicate=True),
               self.safety_at_fold(make="MAN"),self.safety_at_fold(model="HD65"),
               self.safety_at_fold(year="2022"),self.safety_at_fold(year_enabled=False),
               self.safety_at_fold(pkg="android"),self.safety_at_fold(wrong_summary=True),
               self.safety_at_fold(read_disabled=True))
        for state in cases:
            self.assertIsNone(ui.selected_vehicle_action(state[0],expected,"2023"))
            with patch.object(ui,"hierarchy",return_value=state),patch.object(ui,"adb") as adb, \
                 patch.object(ui.time,"monotonic",side_effect=[0,0,36]),patch.object(ui.time,"sleep"),patch.object(ui,"tap") as tap:
                with self.assertRaisesRegex(RuntimeError,"did not resolve"):
                    ui.choose_vehicle_variant_if_shown("Hyundai","HD78","2023")
                adb.assert_not_called();tap.assert_not_called()


class ScaniaExpandedOfflineBlockTests(unittest.TestCase):
    def tree(self, *, index=None, cards=(), summary=None, foreign=False, active=False,
             reverse_order=False, wrong_title=False, base_y=288):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,0][1080,1920]")
        if foreign:
            ET.SubElement(root,"node",package="com.android.systemui",bounds="[0,0][1080,1920]")
        for i, label in enumerate(("Нужно разрешение","Autocom / Delphi · нет связи","Связь не подтверждена")):
            ET.SubElement(app,"node",package=ui.PACKAGE,text=label,bounds=f"[10,{50+i*40}][900,{85+i*40}]")
        view=ET.SubElement(app,"node",package=ui.PACKAGE,scrollable="true",bounds="[0,276][1080,1650]")
        if summary is not None:
            ET.SubElement(view,"node",package=ui.PACKAGE,text=summary,bounds="[48,994][372,1054]")
        if index:
            symbol,y1,y2=index
            owner=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",enabled="true",
                                bounds=f"[48,{y1-42}][1032,{y2+3}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=ui.S6_INDEX,bounds=f"[90,{y1}][923,{y2}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=symbol,bounds=f"[953,{y1}][990,{y2}]")
        for i,label in enumerate(reversed(cards) if reverse_order else cards):
            y=base_y+i*198
            owner=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",
                                enabled="true" if active else "false",bounds=f"[48,{y-24}][1032,{y+144}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=label,bounds=f"[84,{y}][772,{y+72}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text="Чтение ошибок",bounds=f"[84,{y+72}][360,{y+120}]")
        if wrong_title:
            ET.SubElement(view,"node",package=ui.PACKAGE,text="По каталогу · Чужой блок · FF",bounds="[84,288][772,360]")
        return root, ET.tostring(root)

    def test_clipped_disclosure_reveals_before_tap(self):
        # Actual #2232 compact viewport: 0,276..1080,1650 and label clipped 1630..1650.
        clipped=self.tree(index=("+",1630,1650),summary="Scania · G · 2011")
        shown=self.tree(index=("+",1328,1400),summary="Scania · G · 2011")
        self.assertEqual(ui.s6_index_action(clipped[0]),("swipe",540,1114,812))
        self.assertEqual(ui.s6_index_action(shown[0]),("tap",506,1364))
        with patch.object(ui,"hierarchy",side_effect=[clipped,shown]), patch.object(ui,"adb") as adb, patch.object(ui.time,"sleep"):
            ui.open_s6_block_index()
        self.assertEqual(adb.call_args_list,[
            call("shell","input","swipe","540","1114","540","812","650"),
            call("shell","input","tap","506","1364")])

    def test_actual_bottom_order_reverses_without_tapping_disabled_card(self):
        # Same seven last cards and bounds as actual #2232 failure.
        later=self.tree(cards=ui.S6_BLOCK_LABELS[-7:])
        first=self.tree(cards=ui.S6_BLOCK_LABELS[:4],base_y=450)
        self.assertEqual(ui.s6_engine_action(later[0]),("swipe",540,812,1114))
        self.assertEqual(ui.s6_engine_action(first[0]),("ready",))
        self.assertIs(ui.exact_clickable_enabled(first[0],ui.S6_ENGINE),False)
        with patch.object(ui,"hierarchy",side_effect=[later,first]), patch.object(ui,"adb") as adb, patch.object(ui.time,"sleep"):
            self.assertEqual(ui.reveal_s6_engine()[1],first[1])
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","812","540","1114","650")])

    def test_open_index_with_no_block_scrolls_forward_but_closed_never_does(self):
        expanded=self.tree(index=("−",1200,1272))
        collapsed=self.tree(index=("+",1200,1272))
        self.assertEqual(ui.s6_engine_action(expanded[0]),("swipe",540,1114,812))
        self.assertIsNone(ui.s6_engine_action(collapsed[0]))
        self.assertIsNone(ui.s6_index_action(expanded[0]))

    def test_wrong_active_foreign_duplicate_or_unordered_list_is_rejected(self):
        for tree in (
            self.tree(cards=ui.S6_BLOCK_LABELS[-3:],active=True),
            self.tree(cards=ui.S6_BLOCK_LABELS[-3:],reverse_order=True),
            self.tree(cards=(ui.S6_BLOCK_LABELS[-1],ui.S6_BLOCK_LABELS[-1])),
            self.tree(cards=ui.S6_BLOCK_LABELS[-3:],foreign=True),
            self.tree(cards=ui.S6_BLOCK_LABELS[-3:],summary="MAN · TGX · 2023"),
            self.tree(cards=ui.S6_BLOCK_LABELS[-3:],wrong_title=True),
        ):
            with self.subTest(xml=tree[1]):
                self.assertIsNone(ui.s6_engine_action(tree[0]))
        bad=self.tree(cards=ui.S6_BLOCK_LABELS[-3:],active=True)
        with patch.object(ui,"hierarchy",return_value=bad),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            with self.assertRaises(RuntimeError):
                ui.reveal_s6_engine()
        adb.assert_not_called()

    def test_transition_waits_without_gesture_and_requires_real_disabled_engine(self):
        collapsed=self.tree(index=("+",1200,1272))
        expanded=self.tree(index=("−",1200,1272))
        first=self.tree(cards=ui.S6_BLOCK_LABELS[:2],base_y=450)
        with patch.object(ui,"hierarchy",side_effect=[collapsed,expanded,first]),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            self.assertEqual(ui.reveal_s6_engine()[1],first[1])
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")])


class ScaniaSaeRouteViewportTests(unittest.TestCase):
    def tree(self, *, card=None, note=None, warning=None, summary="Scania · G · 2011",
             active=False, foreign=False, duplicate=False):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,0][1080,1920]")
        if foreign:
            ET.SubElement(root,"node",package="com.android.systemui",bounds="[0,0][1080,1920]")
        for i,label in enumerate(("Нужно разрешение","Autocom / Delphi · нет связи","Связь не подтверждена")):
            ET.SubElement(app,"node",package=ui.PACKAGE,text=label,bounds=f"[10,{50+i*40}][900,{85+i*40}]")
        view=ET.SubElement(app,"node",package=ui.PACKAGE,scrollable="true",bounds="[0,276][1080,1650]")
        if summary:
            ET.SubElement(view,"node",package=ui.PACKAGE,text=summary,bounds="[48,312][372,372]")
        if warning:
            ET.SubElement(view,"node",package=ui.PACKAGE,text=ui.SAE_EXPERIMENT_NOTE,bounds=warning)
        if card:
            owner=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",enabled="true" if active else "false",bounds=card[0])
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=ui.SAE_ROUTE_LABEL,bounds=card[1])
            if duplicate:
                ET.SubElement(owner,"node",package=ui.PACKAGE,text=ui.SAE_ROUTE_LABEL,bounds=card[1])
        if note:
            ET.SubElement(view,"node",package=ui.PACKAGE,text=ui.SAE_ROUTE_NOTE,bounds=note)
        return root, ET.tostring(root, encoding="utf-8")

    def test_exact_android35_clipped_vs_prior_green_pair(self):
        # #2233 failed viewport/card/label and #2232 prior green bounds.
        clipped=self.tree(card=("[48,1583][1032,1653]","[255,1625][826,1650]"),warning="[48,1457][1032,1553]")
        prior=self.tree(card=("[48,954][1032,1098]","[255,996][826,1056]"),note="[48,1128][1032,1272]",warning="[48,828][1032,924]")
        self.assertEqual(ui.sae_route_action(clipped[0]),("swipe",540,1114,812))
        self.assertEqual(ui.sae_route_action(prior[0]),("ready",))
        self.assertIs(ui.exact_clickable_enabled(prior[0],ui.SAE_ROUTE_LABEL),False)
        with patch.object(ui,"hierarchy",side_effect=[clipped,prior]),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            self.assertEqual(ui.reveal_sae_route_note()[1],prior[1])
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")])

    def test_anchors_and_clipped_note_move_only_one_safe_step(self):
        upper=self.tree(warning="[48,1493][1032,1589]")
        overshot=self.tree(note="[48,276][1032,420]",summary=None)
        clipped_note=self.tree(card=("[48,1280][1032,1424]","[255,1322][826,1382]"),note="[48,1454][1032,1650]")
        self.assertEqual(ui.sae_route_action(upper[0]),("swipe",540,1114,812))
        self.assertIsNone(ui.sae_route_action(overshot[0]))
        self.assertEqual(ui.sae_route_action(overshot[0],scania_context=True),("swipe",540,812,1114))
        self.assertEqual(ui.sae_route_action(clipped_note[0]),("swipe",540,1114,812))

    def test_reject_active_wrong_vehicle_foreign_duplicate_or_unanchored(self):
        card=("[48,954][1032,1098]","[255,996][826,1056]")
        note="[48,1128][1032,1272]"
        for tree in (self.tree(card=card,note=note,active=True),
                     self.tree(card=card,note=note,foreign=True),
                     self.tree(card=card,note=note,duplicate=True),
                     self.tree(card=card,note=note,summary="MAN · TGX · 2023"),
                     self.tree(),self.tree(card=card,note="[48,600][1032,744]")):
            with self.subTest(xml=tree[1]):
                self.assertIsNone(ui.sae_route_action(tree[0]))
        bad=self.tree(card=card,note=note,active=True)
        with patch.object(ui,"hierarchy",return_value=bad),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            with self.assertRaises(RuntimeError):
                ui.reveal_sae_route_note()
        adb.assert_not_called()

    def test_missing_independence_stops_after_nine_swipes_without_tap(self):
        clipped=self.tree(card=("[48,1583][1032,1653]","[255,1625][826,1650]"),warning="[48,1457][1032,1553]")
        with patch.object(ui,"hierarchy",return_value=clipped),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            with self.assertRaisesRegex(RuntimeError,"Unable to fully reveal"):
                ui.reveal_sae_route_note()
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")]*9)

    def test_save_uses_same_fully_visible_hierarchy_and_preserves_labels(self):
        from tempfile import TemporaryDirectory
        from pathlib import Path
        prior=self.tree(card=("[48,954][1032,1098]","[255,996][826,1056]"),note="[48,1128][1032,1272]")
        with TemporaryDirectory() as tmp,patch.object(ui,"adb",return_value=b"\x89PNG\r\n\x1a\n"),patch.object(ui,"wait_for") as fallback:
            output=Path(tmp)
            self.assertEqual(ui.save(output,"sae",ui.SAE_ROUTE_LABEL,"Фирменное чтение и SAE J1939 независимы",exact_labels=(ui.SAE_ROUTE_LABEL,ui.SAE_ROUTE_NOTE),reveal_contract=lambda:prior),"sae")
            self.assertEqual((output/"sae.xml").read_bytes(),prior[1])
            fallback.assert_not_called()
            with self.assertRaisesRegex(RuntimeError,"Missing screen labels"):
                ui.save(output,"bad",ui.SAE_ROUTE_LABEL,"Фирменное чтение и SAE J1939 независимы",reveal_contract=lambda:self.tree(card=("[48,954][1032,1098]","[255,996][826,1056]")))

class GuidedViewportContractTests(unittest.TestCase):
    def tree(self, *, clipped=False, duplicate_back=False, foreign=False, compact_back=False):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,0][960,1920]")
        if foreign:ET.SubElement(root,"node",package="com.android.systemui",bounds="[0,0][960,1920]")
        for _ in range(2 if duplicate_back else 1):
            b=ET.SubElement(app,"node",package=ui.PACKAGE,clickable="true",enabled="true",bounds="[20,80][200,200]")
            ET.SubElement(b,"node",package=ui.PACKAGE,text="‹" if compact_back else "‹ Назад",
                attrib={"content-desc":"Назад" if compact_back else ""},bounds="[35,100][180,180]")
        view=ET.SubElement(app,"node",package=ui.PACKAGE,scrollable="true",bounds="[0,220][960,1700]")
        for i,title in enumerate(("Фирменная диагностика","Универсальная SAE J1939")):
            y=1550 if clipped and i else 300+i*250
            b=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",enabled="true",bounds=f"[30,{y}][930,{y+200}]")
            ET.SubElement(b,"node",package=ui.PACKAGE,text=title,bounds=f"[100,{y+20}][860,{y+170}]")
        return root
    def test_normal_and_narrow_one_back_and_two_fully_visible_modes(self):
        actions=("Фирменная диагностика","Универсальная SAE J1939")
        ui.assert_guided_viewport(self.tree(),actions)
        ui.assert_guided_viewport(self.tree(compact_back=True),actions)
    def test_clipped_foreign_or_duplicate_back_cannot_pass(self):
        actions=("Фирменная диагностика","Универсальная SAE J1939")
        for root in (self.tree(clipped=True),self.tree(duplicate_back=True),self.tree(foreign=True)):
            with self.assertRaises(RuntimeError):ui.assert_guided_viewport(root,actions)


    def hero(self, *, old=False, review=False, clipped=False, overlap=False, oem=False):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,72][960,1920]")
        def button(label,box):
            owner=ET.SubElement(app,"node",package=ui.PACKAGE,clickable="true",enabled="true",bounds=box)
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=label,bounds=box)
        button("‹ Назад","[24,84][168,232]")
        if review:
            button("Читать всю машину" if oem else "Читать машину","[48,636][912,804]" if old else "[48,1240][912,1460]")
            button("Дополнительно","[260,840][700,984]" if old else "[260,1480][700,1624]")
        else:
            button("Фирменная диагностика","[48,307][912,593]" if old else "[48,430][912,1000]")
            button("Универсальная SAE J1939","[48,629][912,915]" if old else
                   "[48,1040][912,1930]" if clipped else "[48,980][912,1550]" if overlap else "[48,1040][912,1610]")
        return root

    def test_portrait_hero_requires_large_balanced_mode_panels_not_old_top_rows(self):
        actions=("Фирменная диагностика","Универсальная SAE J1939")
        ui.assert_guided_hero_balance(self.hero(),actions)
        for root in (self.hero(old=True),self.hero(clipped=True),self.hero(overlap=True)):
            with self.assertRaises(RuntimeError):ui.assert_guided_hero_balance(root,actions)

    def test_portrait_review_requires_one_prominent_read_and_subordinate_more(self):
        ui.assert_guided_hero_balance(self.hero(review=True),("Читать машину",),review=True)
        with self.assertRaises(RuntimeError):
            ui.assert_guided_hero_balance(self.hero(review=True,old=True),("Читать машину",),review=True)

    def test_oem_review_requires_direct_blocks_without_weakening_the_primary_action(self):
        for old, enabled in ((False, True), (False, False), (True, True)):
            root = self.hero(review=True, old=old, oem=True)
            ET.SubElement(root.find("node"), "node", package=ui.PACKAGE, clickable="true",
                          enabled=str(enabled).lower(), text="Выбрать блок", bounds="[48,1650][912,1810]")
            with patch.object(ui, "wait_for", return_value=(root, ET.tostring(root))):
                if old or not enabled:
                    with self.assertRaises(RuntimeError):
                        ui.oem_review_frame()
                else:
                    self.assertIs(ui.oem_review_frame()[0], root)

    def test_oem_review_cannot_mix_old_menu_labels_with_new_actions(self):
        for old_read, picker in ((True, "Выбрать блок"), (False, "Отдельные блоки")):
            root = self.hero(review=True, oem=not old_read)
            ET.SubElement(root.find("node"), "node", package=ui.PACKAGE, clickable="true",
                          enabled="true", text=picker, bounds="[48,1650][912,1810]")
            with patch.object(ui, "wait_for", return_value=(root, ET.tostring(root))):
                with self.assertRaises(RuntimeError):
                    ui.oem_review_frame()

    def test_index_after_either_oem_entry_cannot_read_offline(self):
        root = self.hero(review=True)
        engine = ET.SubElement(root.find("node"), "node", package=ui.PACKAGE, clickable="true",
                               enabled="false", text="Двигатель EMS S6 · 00", bounds="[48,314][912,458]")
        with patch.object(ui, "wait_for", return_value=(root, ET.tostring(root))):
            self.assertIs(ui.offline_oem_index()[0], root)
            engine.set("enabled", "true")
            with self.assertRaises(RuntimeError):
                ui.offline_oem_index()


class GuidedSaeTechnicalTransitionTests(unittest.TestCase):
    def review(self, *, vehicle="Scania · G · 2011", mode="Универсальная SAE J1939"):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,72][1080,1920]")
        def button(label,box):
            owner=ET.SubElement(app,"node",package=ui.PACKAGE,clickable="true",enabled="true",bounds=box)
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=label,bounds=box)
        button("‹ Назад","[48,100][200,200]")
        for label,y in (("Проверка машины",100),(vehicle,300),(mode,420)):
            ET.SubElement(app,"node",package=ui.PACKAGE,text=label,bounds=f"[240,{y}][1000,{y+80}]")
        button("Читать машину","[60,530][1020,711]")
        button("Дополнительно","[60,960][1020,1080]")
        return root

    def tech(self, *, intro=False, fields=(), summary=None, route=None, active=False, foreign=False):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,0][1080,1920]")
        if foreign:ET.SubElement(root,"node",package="com.android.systemui",bounds="[0,0][1080,1920]")
        for i,label in enumerate(("Нужно разрешение","Autocom / Delphi · нет связи","Связь не подтверждена")):
            ET.SubElement(app,"node",package=ui.PACKAGE,text=label,bounds=f"[10,{50+40*i}][900,{85+40*i}]")
        view=ET.SubElement(app,"node",package=ui.PACKAGE,scrollable="true",bounds="[0,276][1080,1650]")
        def text_node(label,y,click=False,enable=True):
            owner=view
            if click:owner=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",enabled=str(enable).lower(),bounds=f"[48,{y-12}][1032,{y+72}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=label,bounds=f"[90,{y}][980,{y+60}]")
        if intro:
            text_node("Настройки подключения",480);text_node("✓ SAE J1939",876,True);text_node(ui.QUICK_TRUCK_SEARCH,1425,True)
        for i,(label,click) in enumerate(fields):text_node(label,420+100*i,click)
        if summary:text_node(summary,900)
        if route:
            text_node(ui.SAE_ROUTE_LABEL,1000,True,active)
            text_node(ui.SAE_ROUTE_NOTE,1128)
        return root,ET.tostring(root)

    def test_exact_initial_technical_page_scrolls_short_only_after_review(self):
        ui.validate_guided_sae_review(self.review())
        intro=self.tech(intro=True)
        self.assertIsNone(ui.sae_route_action(intro[0]))
        self.assertEqual(ui.guided_sae_technical_action(intro[0]),("swipe",540,1114,812))

    def test_selected_identity_controls_anchor_and_wrong_year_rejects(self):
        fields=(("1. Марка грузовика",False),("Scania",True),("G-серия",True),("Комплектация: G",False),("2011",True))
        self.assertEqual(ui.guided_sae_technical_action(self.tech(fields=fields)[0]),("swipe",540,1114,812))
        self.assertIsNone(ui.guided_sae_technical_action(self.tech(fields=fields[:-1]+(("2023",True),))[0]))
        self.assertIsNone(ui.guided_sae_technical_action(self.tech(intro=True,summary="MAN · TGX · 2023")[0]))

    def test_reject_foreign_active_unanchored_or_wrong_prior_review(self):
        for tree in (self.tech(intro=True,foreign=True),self.tech(route=True,active=True),
                     self.tech(fields=(("Настройки подключения",False),))):
            self.assertIsNone(ui.guided_sae_technical_action(tree[0]))
        for review in (self.review(vehicle="MAN · TGX · 2023"),self.review(mode="Фирменная диагностика")):
            with patch.object(ui,"adb") as adb:
                with self.assertRaises(RuntimeError):ui.reveal_guided_sae_route_note(review)
            adb.assert_not_called()

    def test_handoff_never_taps_and_reuses_actual_ready_pair(self):
        intro=self.tech(intro=True)
        prior=self.tech(summary="Scania · G · 2011",route=True)
        self.assertEqual(ui.sae_route_action(prior[0]),("ready",))
        with patch.object(ui,"hierarchy",side_effect=[intro,prior]),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            self.assertEqual(ui.reveal_guided_sae_route_note(self.review())[1],prior[1])
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")])

    def test_technical_entry_bounded_and_never_taps(self):
        intro=self.tech(intro=True)
        with patch.object(ui,"hierarchy",return_value=intro),patch.object(ui,"adb") as adb,patch.object(ui.time,"sleep"):
            with self.assertRaisesRegex(RuntimeError,"Unable to reach exact Scania"):
                ui.reveal_guided_sae_route_note(self.review())
        self.assertEqual(adb.call_args_list,[call("shell","input","swipe","540","1114","540","812","650")]*12)



class GuidedYearsTest(unittest.TestCase):
    def tree(self, rows, *, foreign=False):
        root=ET.Element("hierarchy")
        app=ET.SubElement(root,"node",package=ui.PACKAGE,bounds="[0,0][1080,1920]")
        ET.SubElement(app,"node",package=ui.PACKAGE,text="Год выпуска · Scania G",bounds="[24,100][1000,220]")
        view=ET.SubElement(app,"node",package=ui.PACKAGE,scrollable="true",bounds="[0,276][1080,1650]")
        for i,(year,enabled) in enumerate(rows):
            y=400+i*125
            owner=ET.SubElement(view,"node",package=ui.PACKAGE,clickable="true",enabled=str(enabled).lower(),bounds=f"[48,{y}][1032,{y+100}]")
            ET.SubElement(owner,"node",package=ui.PACKAGE,text=str(year),bounds=f"[90,{y+10}][980,{y+90}]")
        if foreign:ET.SubElement(root,"node",package="com.android.systemui",bounds="[0,0][1080,1920]")
        return root
    def test_available_first_exact_enabled_and_disabled(self):
        tree=self.tree([(2016,True),(2011,True),(2026,False),(2023,False)])
        self.assertEqual(ui.guided_year_action(tree,"2011",True)[0],"ready")
        self.assertEqual(ui.guided_year_action(tree,"2023",False),("disabled",))
        self.assertIsNone(ui.guided_year_action(tree,"2023",True))
        self.assertIsNone(ui.guided_year_action(tree,"2011",False))
    def test_bounded_reverse_and_forward_by_partition(self):
        self.assertEqual(ui.guided_year_action(self.tree([(2026,False),(2023,False)]),"2011",True),ui.s6_step((0,276,1080,1650),reverse=True))
        self.assertEqual(ui.guided_year_action(self.tree([(2016,True),(2011,True)]),"2023",False),ui.s6_step((0,276,1080,1650)))
    def test_unsorted_duplicate_foreign_and_gap_never_act(self):
        for tree in (self.tree([(2026,False),(2016,True)]),self.tree([(2011,True),(2016,True)]),
                     self.tree([(2011,True),(2011,True)]),self.tree([(2011,True)],foreign=True),
                     self.tree([(2016,True),(2010,True)])):
            self.assertIsNone(ui.guided_year_action(tree,"2011",True))
    def test_disabled_never_tapped_even_when_requested(self):
        tree=self.tree([(2023,False)])
        with patch.object(ui,"hierarchy",return_value=(tree,ET.tostring(tree))),patch.object(ui,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"Disabled year"):
                ui.reveal_guided_year("2023",False,click=True)
        adb.assert_not_called()

class ScanPreviewContractTests(unittest.TestCase):
    def frame(self, *labels, marker=ui.SCAN_PREVIEW_MARKER, package=ui.PACKAGE):
        root = ET.Element("hierarchy")
        outer = ET.SubElement(root, "node", package=package, bounds="[0,0][960,1920]")
        ET.SubElement(outer, "node", package=package, text=marker, bounds="[48,30][910,130]")
        body = ET.SubElement(outer, "node", package=package, scrollable="true", bounds="[48,150][912,1770]")
        for i, label in enumerate(labels):
            ET.SubElement(body, "node", package=package, text=label,
                          bounds=f"[52,{160+100*i}][898,{250+100*i}]")
        return root, ET.tostring(root)

    def fixture(self, *rows, detail=False, marker=ui.SCAN_PREVIEW_MARKER):
        labels = () if detail else ("Scania · G · 2011", "Не подключён", "Частичное чтение",
                                   "Ответили", "8", "Прочитано", "8 / 27", "Кодов", "39",
                                   "Все 27", "С ошибками 7", "Без ответа 19")
        root, _ = self.frame(*labels, *rows, marker=marker)
        for node in root.iter("node"):
            if node.get("text") in ("Без ответа 19", "С ошибками 7", "Двигатель EMS S6", "К списку блоков",
                                    "Демо-код 1001", "Предыдущая", "Следующая"):
                node.attrib.update(clickable="true", enabled="true")
        return root, ET.tostring(root)

    def fault(self, number, **kwargs):
        return self.fixture("Карточка ошибки", "Двигатель EMS S6", f"Демо-код {999+number}", f"{number} из 9",
                            "Описание", "Предыдущая", "Следующая", detail=True, **kwargs)

    def test_core_alert_and_short_list_are_offline_and_one_tap(self):
        alert = self.fixture("Важно · проверьте основные блоки", "Без ответа — Двигатель")
        before = self.fixture("К списку блоков", "Комбинация приборов ICL2 C", "Демо-код 1200", detail=True)
        after = self.fixture("Демо-код 1200", "Описание", "Что делать", "Открыть карточку", detail=True)
        for frame, label in ((before, "Демо-код 1200"), (after, "Открыть карточку")):
            for node in frame[0].iter("node"):
                if node.get("text") == label:
                    node.attrib.update(clickable="true", enabled="true")
        with patch.object(ui, "wait_for", side_effect=[alert,before,after]), TemporaryDirectory() as work, \
                patch.object(ui,"adb",return_value=b"\x89PNG\r\n\x1a\n") as adb, patch.object(ui.time, "sleep"):
            self.assertEqual(ui.capture_equipment_preview(Path(work)), ["17-core-warning", "18-inline-error"])
        self.assertEqual(len([c for c in adb.call_args_list if c.args[:2]==("shell","input")]), 1)

    def test_core_alert_rejects_real_session_before_any_input(self):
        alert = self.fixture("Важно · проверьте основные блоки", "Без ответа — Двигатель", marker="")
        with patch.object(ui,"wait_for",return_value=alert), patch.object(ui,"adb") as adb:
            with self.assertRaises(RuntimeError):
                ui.capture_equipment_preview(Path("."))
        self.assertFalse(any(c.args[:2]==("shell","input") for c in adb.call_args_list))

    def saved_frame(self, *rows, query=None, focused=True):
        root, _ = self.fixture(*rows, detail=True)
        if query is not None:
            ET.SubElement(root[0], "node", package=ui.PACKAGE, text=query,
                          attrib={"class": "android.widget.EditText"}, enabled="true",
                          focused=str(focused).lower(), bounds="[30,90][910,150]")
            ET.SubElement(root, "node", package="com.android.inputmethod.latin", bounds="[0,1300][960,1920]")
        for node in root.iter("node"):
            if node.get("text") == "Найти код или блок":
                node.attrib.update(clickable="true", enabled="true")
        return root, ET.tostring(root)

    def test_saved_preview_search_opens_correct_record_and_preserves_query(self):
        engine, code = "Двигатель EMS S6", "Демо-код 1001"
        initial = self.saved_frame("Сохранённое чтение", "Scania · G · 2011", "Найти код или блок", engine)
        search = self.saved_frame("Код или название блока", query="")
        found = self.saved_frame("Код или название блока", engine, code, query="1001")
        detail = self.saved_frame("Карточка ошибки", code, "2 из 9", engine, "История")
        ET.SubElement(detail[0], "node", package=ui.PACKAGE, bounds="[0,0][960,1920]")
        with patch.object(ui, "wait_for", side_effect=[initial, search, found, detail, detail, found]), \
                patch.object(ui, "adb", return_value=b"\x89PNG\r\n\x1a\n") as adb, TemporaryDirectory() as work:
            names = ui.capture_saved_preview(Path(work))
            self.assertEqual(names, ["19-saved-blocks", "19a-saved-search", "19b-saved-fault"])
            for name in names:
                self.assertTrue((Path(work)/(name+".png")).is_file())
            self.assertEqual([x.args[2:] for x in adb.call_args_list if x.args[:2] == ("shell", "input")],
                             [("tap", "475", "405"), ("text", "1001"), ("tap", "475", "405"), ("keyevent", "4")])

    def test_saved_preview_requires_focused_empty_field_before_input(self):
        initial = self.saved_frame("Сохранённое чтение", "Scania · G · 2011", "Найти код или блок", "Двигатель EMS S6")
        for query, focused in (("",False), ("1001",True)):
            search = self.saved_frame("Код или название блока", query=query, focused=focused)
            with patch.object(ui, "wait_for", side_effect=[initial,search]), TemporaryDirectory() as work, \
                    patch.object(ui, "adb", return_value=b"\x89PNG\r\n\x1a\n") as adb:
                with self.assertRaises(RuntimeError):
                    ui.capture_saved_preview(Path(work))
                self.assertFalse(any(c.args[:3] == ("shell","input","text") for c in adb.call_args_list))

    def test_saved_preview_rejects_foreign_window_covered_action_and_wrong_return_query(self):
        engine, code = "Двигатель EMS S6", "Демо-код 1001"
        overlay = self.saved_frame(engine, code, query="1001")
        ET.SubElement(overlay[0], "node", package="other")
        covered = self.saved_frame(engine, code, query="1001")
        covered[0][-1].set("bounds", "[0,270][960,1920]")
        real = self.saved_frame(engine, code, query="1001")
        real[0].find(".//node[@text='" + ui.SCAN_PREVIEW_MARKER + "']").set("text", "")
        for frame in (overlay, covered, real, self.saved_frame(engine, code, query="")):
            with patch.object(ui, "wait_for", return_value=frame), self.assertRaises(RuntimeError):
                ui.saved_preview_frame(code, engine, query="1001", action=code)

    def test_normal_preview_filters_missing_then_codes_and_opens_local_detail(self):
        overview = self.fixture("Двигатель EMS S6", "Ответил · есть коды")
        missing = self.fixture("Нет данных ЭБУ", "По каталогу · 03")
        detail = self.fixture("К списку блоков", "Двигатель EMS S6", "Демо-код 1000", "Демо-код 1001", detail=True)
        fault = self.fault(2)
        frames = [overview, overview, missing, missing, overview, detail, detail, fault, fault, self.fault(3), detail]
        with patch.object(ui, "wait_for", side_effect=frames), TemporaryDirectory() as work, \
                patch.object(ui, "adb", return_value=b"\x89PNG\r\n\x1a\n") as adb:
            output = Path(work)
            expected = ["demo", "demo-missing", "demo-engine", "demo-fault"]
            self.assertEqual(ui.capture_scan_preview(output, "demo", check_filters=True), expected)
            for name, frame in zip(expected, (overview, missing, detail, fault)):
                self.assertEqual((output / (name + ".xml")).read_bytes(), frame[1])
                self.assertTrue((output / (name + ".png")).is_file())
        self.assertEqual([c.args for c in adb.call_args_list if c.args[:2] == ("shell", "input")], [
            ("shell", "input", "tap", "475", "1305"),
            ("shell", "input", "tap", "475", "1205"),
            ("shell", "input", "tap", "475", "1405"),
            ("shell", "input", "tap", "475", "505"),
            ("shell", "input", "tap", "475", "805"),
            ("shell", "input", "keyevent", "4")])

    def test_fault_tap_revalidates_visible_marker_and_selected_record(self):
        for frame in (self.fault(2, marker=""), self.fault(3), self.fixture("Карточка ошибки", "Демо-код 1001",
                      "2 из 9", "Следующая", "Читать блок", detail=True)):
            with patch.object(ui, "wait_for", return_value=frame), patch.object(ui,"adb") as adb:
                with self.assertRaises(RuntimeError):
                    ui.tap_demo_fault("Следующая")
                adb.assert_not_called()

    def test_second_demo_fault_can_be_below_fold_but_disabled_duplicate_or_foreign_must_not_act(self):
        clipped = self.fixture("К списку блоков", "Демо-код 1000", detail=True)
        target = self.fixture("К списку блоков", "Демо-код 1001", detail=True)
        with patch.object(ui, "wait_for", side_effect=[clipped, target]), patch.object(ui.time, "sleep"), \
                patch.object(ui, "adb") as adb:
            ui.tap_demo_fault("Демо-код 1001")
            self.assertEqual([x.args[2] for x in adb.call_args_list], ["swipe", "tap"])
        target[0].find(".//node[@text='Демо-код 1001']").set("enabled", "false")
        overlay = self.fixture("К списку блоков", "Демо-код 1001", detail=True)
        ET.SubElement(overlay[0], "node", package="foreign")
        duplicate = self.fixture("К списку блоков", "Демо-код 1001", "Демо-код 1001", detail=True)
        for frame in (target, overlay, duplicate):
            with patch.object(ui, "wait_for", return_value=frame), patch.object(ui, "adb") as adb:
                with self.assertRaises(RuntimeError):
                    ui.tap_demo_fault("Демо-код 1001")
                adb.assert_not_called()

    def test_after_next_wrong_position_must_not_send_back(self):
        detail = self.fixture("К списку блоков", "Демо-код 1001", detail=True)
        with patch.object(ui, "wait_for", side_effect=[detail, self.fault(2), self.fault(2), self.fault(2)]), \
                patch.object(ui, "save"), patch.object(ui,"adb") as adb:
            with self.assertRaises(RuntimeError):
                ui.capture_demo_fault(None, "demo")
            self.assertEqual([x.args[2] for x in adb.call_args_list], ["tap", "tap"])

    def test_preview_never_taps_a_stale_ambiguous_disabled_or_foreign_target(self):
        engine = "Двигатель EMS S6"
        disabled = self.fixture(engine)
        disabled[0].find(".//node[@text='Без ответа 19']").set("enabled", "false")
        overlay = self.fixture(engine)
        ET.SubElement(overlay[0], "node", package="foreign")
        for frame in (disabled, overlay, self.fixture(engine, marker=""), self.fixture(engine, "Без ответа 19"),
                      self.fixture("Нет данных ЭБУ"), self.fixture(engine, "Начать чтение")):
            with patch.object(ui, "wait_for", return_value=frame), patch.object(ui, "adb") as adb:
                with self.assertRaises(RuntimeError):
                    ui.tap_scan_preview("Без ответа 19", engine)
                adb.assert_not_called()

    def test_preview_no_second_tap_after_lost_demo_marker(self):
        frames = [self.fixture("Двигатель EMS S6"), self.fixture("Нет данных ЭБУ"),
                  self.fixture("Нет данных ЭБУ", marker="")]
        with patch.object(ui, "wait_for", side_effect=frames), patch.object(ui, "save"), \
                patch.object(ui, "adb") as adb:
            with self.assertRaisesRegex(RuntimeError, "demo marker"):
                ui.capture_scan_preview_filters(None, "demo")
        self.assertEqual(adb.call_count, 1)

    def test_preview_uses_debug_flag_and_saves_both_frames_across_fold(self):
        header = self.frame("Scania · G · 2011", "Не подключён", "Частичное чтение", "Ответили", "8",
                            "Прочитано", "8 / 27", "Кодов", "39")
        body = self.frame("Все 27", "С ошибками 7", "Без ответа 19", "Двигатель EMS S6")
        png = b"\x89PNG\r\n\x1a\n"
        with patch.object(ui, "wait_for", return_value=header), patch.object(ui, "hierarchy", return_value=body), \
                TemporaryDirectory() as work, patch.object(ui.time, "sleep"), \
                patch.object(ui, "adb", return_value=png) as adb:
            output = Path(work)
            self.assertEqual(ui.capture_scan_preview(output, "demo"), ["demo", "demo-blocks"])
            self.assertEqual((output / "demo.xml").read_bytes(), header[1])
            self.assertEqual((output / "demo-blocks.xml").read_bytes(), body[1])
            self.assertEqual((output / "demo.png").read_bytes(), png)
            self.assertEqual((output / "demo-blocks.png").read_bytes(), png)
        self.assertEqual(adb.call_args_list, [
            call("shell", "am", "force-stop", ui.PACKAGE),
            call("shell", "am", "start", "-n", ui.PACKAGE + "/.MainActivity",
                 "--ez", "mini_ui_scan_preview", "true"),
            call("exec-out", "screencap", "-p"),
            call("shell", "input", "swipe", "480", "1138", "480", "782", "500"),
            call("exec-out", "screencap", "-p")])

    def test_preview_rejects_foreign_missing_or_interactive_capture(self):
        for root, _ in (self.frame(package="other"), self.frame(marker=""), self.frame("Начать чтение")):
            with self.assertRaises(RuntimeError):
                ui.scan_preview_labels(root)

    def test_unrelated_numbers_do_not_confirm_demo_counts(self):
        current = self.frame("Scania · G · 2011", "Не подключён", "Частичное чтение", "Ответили 18",
                             "Прочитано 18 / 27", "Кодов 390", "Все 27", "С ошибками 7", "Без ответа 19", "Тормоза")
        with patch.object(ui, "wait_for", return_value=current), patch.object(ui, "hierarchy", return_value=current), \
                patch.object(ui, "save"), patch.object(ui.time, "sleep"), patch.object(ui, "adb") as adb:
            with self.assertRaisesRegex(RuntimeError, "Missing Mini scan"):
                ui.capture_scan_preview(None, "demo")
        self.assertEqual(sum(c.args[:3] == ("shell", "input", "swipe") for c in adb.call_args_list), 6)


if __name__ == "__main__":
    unittest.main()
