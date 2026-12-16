"""Device-free checks for the native pilot startup guard."""
import tempfile
from pathlib import Path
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


def reader_tree(package=pilot.PACKAGE,label=pilot.FIGURE,box="[30,400][900,1050]",secret=None):
    value=f'<node text="{secret}" />' if secret else ''
    return ET.fromstring(f'<hierarchy><node package="{package}" text="{pilot.READER}" bounds="[20,20][800,100]"/>'
        f'<node package="{package}" scrollable="true" bounds="[10,120][1000,2200]">'
        f'<node package="{package}" content-desc="{label}" bounds="{box}"/>{value}'
        '</node></hierarchy>')

class NativePilotEvidence(unittest.TestCase):
    def test_incomplete_figure_is_scrolled_until_entirely_visible(self):
        trees=[reader_tree(box="[30,2060][900,2200]"), reader_tree()]
        with patch.object(pilot,"hierarchy",side_effect=[(t,ET.tostring(t)) for t in trees]), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            pilot.reveal_reader(pilot.FIGURE)
        adb.assert_called_once()
        self.assertEqual(adb.call_args.args[:3],("shell","input","swipe"))

    def test_foreign_tree_yields_no_swipe(self):
        t=reader_tree(package="wrong.app")
        with patch.object(pilot,"hierarchy",return_value=(t,b"")), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            with self.assertRaises(RuntimeError):
                pilot.reveal_reader(pilot.FIGURE,attempts=2)
        adb.assert_not_called()

    def test_fault_capture_never_exports_a_tree_containing_a_key(self):
        t=reader_tree(secret="a"*64)
        with tempfile.TemporaryDirectory() as work, patch.object(pilot,"adb") as adb, \
             patch.object(pilot,"hierarchy",return_value=(t,ET.tostring(t))):
            d=Path(work)
            pilot.save_failure(d,d)
            self.assertEqual(list(d.iterdir()),[])
        adb.assert_not_called()

    def test_fault_capture_exports_only_reader_png_and_xml(self):
        t=reader_tree()
        png=b"\x89PNG\r\n\x1a\n"
        with tempfile.TemporaryDirectory() as work, \
             patch.object(pilot,"adb",return_value=png), \
             patch.object(pilot,"hierarchy",return_value=(t,ET.tostring(t))):
            d=Path(work)
            pilot.save_failure(d,d)
            self.assertEqual((d/"reader-failure.png").read_bytes(),png)
            self.assertIn(b"hierarchy",(d/"reader-failure.xml").read_bytes())

    def test_card_version_is_saved_before_independent_figure_evidence(self):
        calls=[]
        with tempfile.TemporaryDirectory() as work, \
             patch.object(pilot,"reveal_reader",side_effect=lambda n:calls.append(("reveal",n))), \
             patch.object(pilot,"save",side_effect=lambda d,name,label:calls.append((name,label))), \
             patch.object(pilot,"hierarchy",return_value=(reader_tree(),b"")), \
             patch.object(pilot,"reader_figure_region",return_value=((15,80,40,400),(0,0,50,450))), \
             patch.object(pilot,"vector_pixels",return_value=(100,50)),patch.object(pilot,"adb"):
            pilot.save_loaded(Path(work),"master-A5")
            self.assertTrue((Path(work)/"master-A5-pixels.json").is_file())
        self.assertEqual(calls,[
            ("reveal","Версия r1"),("master-A5-version","Версия r1"),
            ("reveal",pilot.FIGURE),("master-A5",pilot.FIGURE)])

    def test_reader_region_requires_native_text_not_only_web_description(self):
        t=reader_tree()
        viewport=list(t.iter("node"))[1]
        viewport.set("class","android.widget.ScrollView")
        self.assertIsNone(pilot.reader_figure_region(t))
        child=list(viewport)[0];child.set("text",pilot.FIGURE)
        self.assertEqual(pilot.reader_figure_region(t),((34,1062,976,1730),(10,120,1000,2200)))

    def test_pixels_require_two_exact_colours_below_the_heading(self):
        import struct
        width,height=30,30
        def pixel(x,y):
            if y<10:return pilot.GEAR_VECTOR[0]+b"\xff"
            if y<21:return pilot.GEAR_VECTOR[1]+b"\xff"
            return b"\x10\x1d\x2e\xff"
        payload=b"".join(pixel(x,y) for y in range(height) for x in range(width))
        for header in [struct.pack("<III",width,height,1),struct.pack("<IIII",width,height,1,0)]:
            self.assertEqual(pilot.vector_pixels(header+payload,(0,0,30,30),pilot.GEAR_VECTOR),(40,30))
            self.assertEqual(pilot.vector_pixels(header+payload,(0,10,30,30),pilot.GEAR_VECTOR),(0,40))
            self.assertEqual(pilot.vector_pixels(header+payload,(0,0,30,30),pilot.DOOR_VECTOR),(0,0))
            with self.assertRaises(ValueError):
                pilot.vector_pixels(header+payload,(0,0,31,30),pilot.GEAR_VECTOR)

if __name__=="__main__":
    unittest.main()
