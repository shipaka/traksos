import json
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
    def test_orientation_tap_requires_stable_enabled_tag_not_label(self):
        tree=reader_tree(label="Найти схемы по модели")
        port=list(tree.iter("node"))[1]
        port.attrib.update({"resource-id":"traksos_mini_shared_reader","class":"android.widget.ScrollView"})
        tag="traksos_mini_orientation_list"
        label=list(port)[0];label.set("text","Найти схемы по модели")
        button=ET.SubElement(port,"node",{"resource-id":tag,"package":pilot.PACKAGE,
             "bounds":"[20,1200][980,1300]","clickable":"true","enabled":"true"})
        self.assertEqual(pilot.orientation_target(tree,tag),(500,1250))
        button.set("bounds","[20,1830][980,2220]")
        self.assertIsNone(pilot.orientation_target(tree,tag))
        button.set("bounds","[20,1200][980,1300]")
        button.set("enabled","false")
        self.assertIsNone(pilot.orientation_target(tree,tag))
        button.set("enabled","true")
        with patch.object(pilot,"reveal_reader"),patch.object(pilot,"hierarchy",return_value=(tree,b"")) as read, \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            pilot.tap_orientation(tag,"Найти схемы по модели")
        self.assertEqual(read.call_count,2)
        adb.assert_called_once_with("shell","input","tap","500","1250")

    def test_exact_status_at_bottom_does_not_require_a_tile_margin(self):
        for label in (pilot.ORIENTATIONS_EMPTY,pilot.ORIENTATIONS_DENIED):
            with self.subTest(label=label):
                tree=reader_tree(label=label,box="[48,1632][1032,1776]")
                viewport=list(tree.iter("node"))[1]
                viewport.attrib.update({"class":"android.widget.ScrollView",
                    "resource-id":"traksos_mini_shared_reader","bounds":"[0,243][1080,1824]"})
                status=list(viewport)[0]
                status.attrib.update({"text":label,"class":"android.widget.TextView"}); status.attrib.pop("content-desc")
                self.assertEqual(pilot.narrow_tile_action(tree,label)[0],"swipe")
                with patch.object(pilot,"hierarchy",return_value=(tree,b"")), \
                     patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
                    pilot.reveal_reader(label,attempts=2)
                adb.assert_not_called()
                status.set("bounds","[48,1750][1032,1824]")
                self.assertFalse(pilot.fully_visible_orientation_status(tree,label))
                status.set("bounds","[48,1632][1032,1776]")
                status.set("package","wrong.app")
                self.assertFalse(pilot.fully_visible_orientation_status(tree,label))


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
             patch.object(pilot,"vector_pixels",return_value=(300,200)),patch.object(pilot,"adb",return_value=b"same PNG") as adb:
            d=Path(work)
            pilot.save_loaded(d,"master-A5")
            self.assertTrue((d/"master-A5-pixels.json").is_file())
            self.assertEqual((d/"master-A5.png").read_bytes(),b"same PNG")
        self.assertEqual(calls,[
            ("reveal","Версия r1"),("master-A5-version","Версия r1"),
            ("reveal",pilot.FIGURE)])
        adb.assert_called_once_with("exec-out","screencap","-p",timeout=10)

    def test_figure_with_background_at_bottom_scrolls_for_both_real_colours(self):
        tree=reader_tree()
        raw=ET.tostring(tree)
        first=((24,1593,1056,1816),(0,243,1080,1824))
        second=((24,1480,1056,1816),(0,243,1080,1824))
        with tempfile.TemporaryDirectory() as work, \
             patch.object(pilot,"reveal_reader"),patch.object(pilot,"save"), \
             patch.object(pilot,"hierarchy",return_value=(tree,raw)), \
             patch.object(pilot,"reader_figure_region",side_effect=[first,second]), \
             patch.object(pilot,"vector_pixels",side_effect=[(4256,0),(6957,19941)]), \
             patch.object(pilot,"time") as clock,patch.object(pilot,"adb",return_value=b"PNG") as adb:
            folder=Path(work)
            pilot.save_loaded(folder,"mini",pilot.IVECO_VECTOR)
            self.assertEqual(json.loads((folder/"mini-pixels.json").read_text())["counts"],[6957,19941])
            self.assertEqual(adb.call_args_list[1].args[:4],("shell","input","swipe","33"))
            clock.sleep.assert_called_once()

    def test_fully_visible_blank_vector_is_not_accepted(self):
        tree=reader_tree()
        with tempfile.TemporaryDirectory() as work, \
             patch.object(pilot,"reveal_reader"),patch.object(pilot,"save"), \
             patch.object(pilot,"hierarchy",return_value=(tree,ET.tostring(tree))), \
             patch.object(pilot,"reader_figure_region",return_value=((24,450,1056,1130),(0,243,1080,1824))), \
             patch.object(pilot,"vector_pixels",return_value=(4256,0)),patch.object(pilot,"time"), \
             patch.object(pilot,"adb",return_value=b"PNG") as adb:
            folder=Path(work)
            with self.assertRaises(RuntimeError):
                pilot.save_loaded(folder,"mini",pilot.IVECO_VECTOR)
            self.assertFalse((folder/"mini.png").exists())
            self.assertTrue(all(call.args[:2]==("exec-out","screencap") for call in adb.call_args_list))

    def test_reader_region_requires_native_text_not_only_web_description(self):
        t=reader_tree()
        viewport=list(t.iter("node"))[1]
        viewport.set("class","android.widget.ScrollView")
        self.assertIsNone(pilot.reader_figure_region(t))
        child=list(viewport)[0];child.set("text",pilot.FIGURE)
        self.assertEqual(pilot.reader_figure_region(t),((34,1062,976,1730),(10,120,1000,2200)))

    def test_floating_model_label_is_not_the_tap_target(self):
        tree=root(pilot.PACKAGE,pilot.READER)
        port=ET.SubElement(tree,"node",{"package":pilot.PACKAGE,"class":"android.widget.ScrollView",
            "scrollable":"true","bounds":"[0,243][1080,1824]"})
        label=ET.SubElement(port,"node",{"package":pilot.PACKAGE,"class":"android.widget.TextView",
            "text":"Модель из ТехБазы","clickable":"false","bounds":"[96,963][452,1011]"})
        model={"package":pilot.PACKAGE,"class":"android.widget.EditText","focusable":"true",
            "clickable":"true","enabled":"true","text":"Actros 4","bounds":"[48,963][1032,1155]"}
        edit=ET.SubElement(port,"node",model)
        ET.SubElement(port,"node",{**model,"package":"other.app"})
        self.assertEqual(pilot.point(label),(274,987))
        self.assertEqual(pilot.visible_editor_target(tree,label.get("text")),(540,1059))
        # Two same-package fields must never be guessed.
        overlap=ET.SubElement(port,"node",{**model,"text":"not the requested editor"})
        self.assertIsNone(pilot.visible_editor_target(tree,label.get("text")))
        port.remove(overlap)
        # A disabled candidate is not usable even when its label is visible.
        edit.set("enabled","false")
        self.assertIsNone(pilot.visible_editor_target(tree,label.get("text")))

    def test_field_does_not_send_back_when_ime_is_closed(self):
        for on in (False,True):
            t=self.form("model")
            pilot.visible_editor_node(t,"Модель из ТехБазы").set("text","")
            dump="mInputShown=true" if on else "mInputShown=false mShowRequested=true"
            with self.subTest(on=on),patch.object(pilot,"locate",return_value=(35,46)), \
                 patch.object(pilot,"guarded_reader_edit",return_value=t) as edit, \
                 patch.object(pilot,"adb",return_value=dump.encode()) as adb, \
                 patch.object(pilot,"wait_for",return_value=(t,b"")),patch.object(pilot,"back") as back:
                pilot.field("Actros MP4","Модель из ТехБазы")
                self.assertEqual(edit.call_args.args,("Модель из ТехБазы","Actros MP4"))
                self.assertIn(("shell","input","text","Actros%sMP4"),[c.args for c in adb.call_args_list])
                self.assertEqual(back.call_count,int(on))

    def test_field_refuses_foreign_screen_instead_of_typing(self):
        with patch.object(pilot,"locate",return_value=(3,5)), \
             patch.object(pilot,"guarded_reader_edit",side_effect=RuntimeError), \
             patch.object(pilot,"hierarchy",return_value=(root("other.app",pilot.READER),b"")), \
             patch.object(pilot,"adb") as adb,patch.object(pilot,"back") as back:
            with self.assertRaises(RuntimeError):
                pilot.field("A16","ЭБУ, например A16")
            adb.assert_called_once_with("shell","input","tap","3","5")
            back.assert_not_called()

    def form(self, focus):
        t=root(pilot.PACKAGE,pilot.READER)
        t.set("bounds","[0,0][1080,1800]")
        port=ET.SubElement(t,"node",{"package":pilot.PACKAGE,"class":"android.widget.ScrollView",
            "scrollable":"true","bounds":"[0,120][1080,1780]"})
        values={"make":"Mercedes-Benz","model":"private-test-value","ecu":"A16","code":"40F0E3"}
        for i,(label,key) in enumerate(pilot.READER_FIELDS.items()):
            y=200+200*i
            node=ET.SubElement(port,"node",{"package":pilot.PACKAGE,"class":"android.widget.EditText",
                "enabled":"true","clickable":"true","focusable":"true","focused":str(focus==key).lower(),
                "text":values[key],"bounds":f"[30,{y}][1020,{y+120}]"})
            ET.SubElement(node,"node",{"package":pilot.PACKAGE,"class":"android.widget.TextView",
                "text":label,"bounds":f"[40,{y+4}][600,{y+50}]"})
        return t

    def tagged_form(self, focus='code'):
        t=self.form(focus)
        t.remove(list(t.iter('node'))[0])  # header absent in the UI tree after focus
        port=list(t.iter('node'))[0]
        port.set('resource-id','traksos_mini_shared_reader')
        for editor,key in zip(list(port),pilot.READER_FIELDS.values(),strict=True):
            editor.set('resource-id','traksos_mini_shared_'+key)
        return t,port

    def test_hidden_keyboard_on_fixed_reader_restores_height_before_controls(self):
        full,port=self.tagged_form("model")
        port.set("bounds","[0,243][1080,1824]")
        ET.SubElement(full,"node",{"package":pilot.PACKAGE,"text":pilot.READER,"bounds":"[20,100][850,180]"})
        low,short=self.tagged_form("model")
        short.set("bounds","[0,243][1080,1008]")
        with tempfile.TemporaryDirectory() as work:
            initial=pilot.record_focus(Path(work),pilot.MODEL_EDITOR,"before-tap",full)
        self.assertEqual(list(initial),[0,243,1080,1824])
        self.assertFalse(pilot.ime_is_visible(low))
        self.assertTrue(pilot.reader_resized_for_input(initial,low,pilot.MODEL_EDITOR))
        with patch.object(pilot,"wait_for",side_effect=[(low,b""),(full,b"")]) as wait, \
             patch.object(pilot,"back") as back,patch.object(pilot.time,"sleep"):
            pilot.restore_reader_after_edit(initial,low,pilot.MODEL_EDITOR,"")
            back.assert_called_once_with()
            self.assertEqual(wait.call_count,2)

    def test_resize_needs_an_exact_focused_named_editor_on_same_form(self):
        tree,port=self.tagged_form("model")
        before=pilot.reader_viewport(tree)
        self.assertFalse(pilot.reader_resized_for_input(before,tree,pilot.MODEL_EDITOR))
        port.set("bounds","[0,120][720,900]")
        self.assertFalse(pilot.reader_resized_for_input(before,tree,pilot.MODEL_EDITOR))
        port.set("bounds","[0,120][1080,960]")
        self.assertFalse(pilot.reader_resized_for_input(before,tree,pilot.MAKE_EDITOR))
        port.set("package","other.app")
        self.assertFalse(pilot.reader_resized_for_input(before,tree,pilot.MODEL_EDITOR))

    def test_unrestored_form_never_taps_or_presses_back_twice(self):
        tree,port=self.tagged_form("model")
        before=pilot.reader_viewport(tree)
        port.set("bounds","[0,120][1080,960]")
        ET.SubElement(tree,"node",{"package":pilot.PACKAGE,"text":pilot.READER,"bounds":"[20,30][850,80]"})
        with patch.object(pilot,"wait_for",return_value=(tree,b"")),patch.object(pilot,"back") as back, \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as device:
            with self.assertRaises(RuntimeError):
                pilot.restore_reader_after_edit(before,tree,pilot.MODEL_EDITOR,"")
            back.assert_called_once_with()
            device.assert_not_called()

    def test_make_tag_preserves_exact_editor_guard_for_orientation_search(self):
        tree,port=self.tagged_form("make")
        maker=next(n for n in port if n.get("resource-id")=="traksos_mini_shared_make")
        maker.remove(list(maker)[0])
        self.assertIs(pilot.visible_editor_node(tree,"Марка из ТехБазы"),maker)
        with patch.object(pilot,"hierarchy",return_value=(tree,b"")):
            self.assertIs(pilot.guarded_reader_edit("Марка из ТехБазы","Mercedes-Benz"),tree)

    def test_tagged_form_disambiguates_code_without_the_header_or_label(self):
        tree,port=self.tagged_form()
        editor=next(n for n in port if n.get('resource-id')=='traksos_mini_shared_code')
        editor.remove(list(editor)[0])  # floating label may be absent from the exposed tree
        self.assertFalse(pilot.owns_reader(tree)) # still not an allowed raw screenshot context
        self.assertIs(pilot.visible_editor_node(tree,'Точный код'),editor)
        with patch.object(pilot,"hierarchy",return_value=(tree,b"")):
            self.assertIs(pilot.guarded_reader_edit('Точный код','40F0E3'),tree)

    def test_tagged_editor_cannot_escape_its_reader_or_get_guessed(self):
        tree,port=self.tagged_form()
        code=next(n for n in port if n.get('resource-id')=='traksos_mini_shared_code')
        other=ET.SubElement(tree,'node',dict(code.attrib))
        self.assertIsNone(pilot.visible_editor_node(tree,'Точный код'))
        tree.remove(other)
        port.set('resource-id','foreign_container')
        self.assertIsNone(pilot.visible_editor_node(tree,'Точный код'))
        port.set('resource-id','traksos_mini_shared_reader')
        code.set('package','other.app')
        self.assertIsNone(pilot.visible_editor_node(tree,'Точный код'))
        code.set('package',pilot.PACKAGE)
        code.set('bounds','[30,1770][1020,1780]')
        self.assertIsNone(pilot.visible_editor_node(tree,'Точный код'))

    def test_tag_does_not_replace_the_exact_focus_and_value_guard(self):
        before,_=self.tagged_form('ecu')
        after,port=self.tagged_form('code')
        wrong,_=self.tagged_form('code')
        next(n for n in wrong.iter('node') if n.get('resource-id')=='traksos_mini_shared_code').set('text','Different code')
        with patch.object(pilot,"hierarchy",side_effect=[(before,b""),(wrong,b""),(after,b"")]), \
             patch.object(pilot.time,"sleep") as pause:
            self.assertIs(pilot.guarded_reader_edit('Точный код','40F0E3'),after)
            self.assertEqual(pause.call_count,2)

    def test_guard_demands_focused_requested_editor_not_another_edit_with_matching_value(self):
        t1=self.form("model")
        pilot.visible_editor_node(t1,"Модель из ТехБазы").set("text","A16")
        t2=self.form("ecu")
        with patch.object(pilot,"hierarchy",side_effect=[(t1,b""),(t2,b"")]),patch.object(pilot.time,"sleep") as pause:
            self.assertIs(pilot.guarded_reader_edit("ЭБУ, например A16","A16"),t2)
            pause.assert_called_once()

    def test_focus_snapshot_does_not_export_values_or_raw_xml(self):
        t=self.form("ecu")
        with tempfile.TemporaryDirectory() as work:
            pilot.record_focus(Path(work),"ЭБУ, например A16","tap-focused",t)
            trace=(Path(work)/"reader-focus.jsonl").read_text()
            self.assertNotIn("private-test-value",trace)
            self.assertNotIn("40F0E3",trace)
            self.assertNotIn("A16",trace)
            row=json.loads(trace)
            self.assertEqual(row["field"],"ecu")
            self.assertTrue(row["editors"]["ecu"]["focused"])
            self.assertFalse(row["editors"]["model"]["focused"])

    def test_repeated_edit_clears_previous_ecu_before_typing(self):
        label="ЭБУ, например A16"
        before=self.form("ecu"); empty=self.form("ecu"); after=self.form("ecu")
        pilot.visible_editor_node(empty,label).set("text","")
        pilot.visible_editor_node(after,label).set("text","A99")
        with (patch.object(pilot,"locate",return_value=(35,46)),
              patch.object(pilot,"guarded_reader_edit",side_effect=[before,empty,after]) as guard,
              patch.object(pilot,"adb",return_value=b"mInputShown=false") as adb,
              patch.object(pilot,"wait_for",return_value=(after,b""))):
            pilot.field("A99",label)
            self.assertEqual([x.args for x in adb.call_args_list][:4],[
                ("shell","input","tap","35","46"),("shell","input","keyevent","KEYCODE_MOVE_END"),
                ("shell","input","keyevent","KEYCODE_DEL","KEYCODE_DEL","KEYCODE_DEL"),
                ("shell","input","text","A99")])
            self.assertEqual([x.args for x in guard.call_args_list],[(label,),(label,""),(label,"A99")])

    def test_unconfirmed_clear_never_types_into_existing_or_wrong_editor(self):
        label="ЭБУ, например A16"
        with (patch.object(pilot,"locate",return_value=(35,46)),
              patch.object(pilot,"guarded_reader_edit",side_effect=[self.form("ecu"),RuntimeError]),
              patch.object(pilot,"adb") as adb):
            with self.assertRaises(RuntimeError):
                pilot.field("A99",label)
            self.assertFalse(any("text" in x.args for x in adb.call_args_list))

    def test_recovery_uses_one_tab_and_checks_focus_before_typing(self):
        source=self.form("model"); target=self.form("ecu")
        pilot.visible_editor_node(target,"ЭБУ, например A16").set("text","")
        with (patch.object(pilot,"locate",return_value=(35,46)),
              patch.object(pilot,"guarded_reader_edit",side_effect=[RuntimeError,target,target]) as guard,
              patch.object(pilot,"hierarchy",return_value=(source,b"")),
              patch.object(pilot,"adb",return_value=b"mInputShown=false") as adb,
              patch.object(pilot,"wait_for",return_value=(target,b""))):
            pilot.field("A16","ЭБУ, например A16")
            calls=[r.args for r in adb.call_args_list]
            self.assertEqual(calls.count(("shell","input","keyevent","KEYCODE_TAB")),1)
            self.assertLess(calls.index(("shell","input","keyevent","KEYCODE_TAB")),calls.index(("shell","input","text","A16")))
            self.assertEqual(guard.call_count,3)

    def test_airplane_mode_requires_disabled_server_action_and_restores_network(self):
        for enabled in ("false","true"):
            t=ET.fromstring(f'<hierarchy><node package="{pilot.PACKAGE}" enabled="{enabled}" bounds="[20,30][80,90]"/></hierarchy>')
            with self.subTest(enabled=enabled), tempfile.TemporaryDirectory() as temp, \
                 patch.object(pilot,"wait_default_network") as network, patch.object(pilot,"adb") as adb, \
                 patch.object(pilot,"restore_fixture_reverse_after_radio") as restore, \
                 patch.object(pilot,"reveal_reader") as reveal,patch.object(pilot,"save") as save, \
                 patch.object(pilot,"locate",return_value=(50,60)),patch.object(pilot,"hierarchy",return_value=(t,b"")):
                if enabled=="true":
                    with self.assertRaises(RuntimeError):
                        pilot.prove_offline(Path(temp))
                else:
                    pilot.prove_offline(Path(temp))
                self.assertEqual(adb.call_args_list[0].args[-1],"enable")
                self.assertEqual(adb.call_args_list[-1].args[-1],"disable")
                self.assertEqual([x.args[0] for x in network.call_args_list],
                                 ["online","offline"]+(["online"] if enabled=="false" else []))
                if enabled=="false":
                    restore.assert_called_once_with(Path(temp),"reader-online")
                else:
                    restore.assert_not_called()
                reveal.assert_called_once_with(pilot.OFFLINE,top_first=True)
                self.assertIn(pilot.FIGURE,save.call_args.kwargs["forbidden"])
                self.assertEqual(json.loads((Path(temp)/"offline-network-probe.json").read_text()),{"defaultNetworkLost":True})

    def test_pixels_require_two_exact_colours_below_the_heading(self):
        import struct,zlib
        width,height=30,30
        def chunk(name,payload):
            crc=zlib.crc32(payload,zlib.crc32(name))
            return struct.pack(">I",len(payload))+name+payload+struct.pack(">I",crc)
        def screenshot(channels):
            raw=bytearray()
            old=b"\0"*(width*channels)
            for y in range(height):
                colour=pilot.GEAR_VECTOR[0] if y<10 else pilot.GEAR_VECTOR[1] if y<21 else b"\x10\x1d\x2e"
                rgba=colour+(b"\xff" if channels==4 else b"")
                row=rgba*width
                mode=y%5
                raw.append(mode)
                for i,v in enumerate(row):
                    a=row[i-channels] if i>=channels else 0
                    c=old[i-channels] if i>=channels else 0
                    base=(0,a,old[i],(a+old[i])//2,pilot.paeth(a,old[i],c))[mode]
                    raw.append((v-base)&255)
                old=row
            hdr=struct.pack(">IIBBBBB",width,height,8,2 if channels==3 else 6,0,0,0)
            return pilot.PNG+chunk(b"IHDR",hdr)+chunk(b"IDAT",zlib.compress(raw))+chunk(b"IEND",b"")
        for channels in (3,4):
            png=screenshot(channels)
            self.assertEqual(pilot.vector_pixels(png,(0,0,30,30),pilot.GEAR_VECTOR),(300,330))
            self.assertEqual(pilot.vector_pixels(png,(0,10,30,30),pilot.GEAR_VECTOR),(0,330))
            self.assertEqual(pilot.vector_pixels(png,(0,0,30,30),pilot.DOOR_VECTOR),(0,0))
            with self.assertRaises(ValueError):
                pilot.vector_pixels(png,(0,0,31,30),pilot.GEAR_VECTOR)
            with self.assertRaises(ValueError):
                pilot.vector_pixels(png[:-5],(0,0,30,30),pilot.GEAR_VECTOR)
            with self.assertRaises(ValueError):
                pilot.vector_pixels(png[:44]+bytes([png[44]^1])+png[45:],(0,0,30,30),pilot.GEAR_VECTOR)

if __name__=="__main__":
    unittest.main()

class NativePilotOffline(unittest.TestCase):
    def test_default_network_and_unrecognized_dump_are_distinct(self):
        self.assertEqual(pilot.default_network_state("Current Networks:\nActive default network: none\n"),"offline")
        self.assertEqual(pilot.default_network_state("Active default network: 42\r\n"),"online")
        for sample in ["", "Network none", "Active default network: none\nActive default network: 5", "Active default network: none maybe"]:
            self.assertIsNone(pilot.default_network_state(sample))

    def test_offline_gate_requires_two_consecutive_authoritative_samples(self):
        on=b"Active default network: 42\n"
        off=b"Active default network: none\n"
        with patch.object(pilot,"adb",side_effect=[off,on,off,off]) as adb, patch.object(pilot.time,"sleep"):
            pilot.wait_default_network("offline",attempts=4)
            self.assertEqual(adb.call_count,4)
        with patch.object(pilot,"adb",return_value=b"unrecognized"), patch.object(pilot.time,"sleep"):
            with self.assertRaises(RuntimeError):
                pilot.wait_default_network("offline",attempts=2)

    def test_missing_offline_label_scrolls_towards_top_in_owned_reader(self):
        trees=[reader_tree(label="Нижний блок"),reader_tree(label=pilot.OFFLINE)]
        with patch.object(pilot,"hierarchy",side_effect=[(t,ET.tostring(t)) for t in trees]), \
            patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            pilot.reveal_reader(pilot.OFFLINE,top_first=True)
        args=adb.call_args.args
        self.assertLess(int(args[4]),int(args[6]))

    def test_reanchored_offline_form_seeks_below_visible_exact_code_editor(self):
        # The failed emulator dump shows the header, scroll area and exact-code
        # editor but not the status below that area. Keep the fixture synthetic.
        deep=reader_tree(label="Нижний блок")
        form=reader_tree(label="Точный код",box="[96,1419][308,1467]")
        ready=reader_tree(label=pilot.OFFLINE,box="[48,1510][1032,1700]")
        with patch.object(pilot,"hierarchy",
                          side_effect=[(v,ET.tostring(v)) for v in (deep,form,ready)]), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            pilot.reveal_reader(pilot.OFFLINE,top_first=True)
        upward,downward=[call.args for call in adb.call_args_list]
        self.assertLess(int(upward[4]),int(upward[6]))
        self.assertGreater(int(downward[4]),int(downward[6]))

    def test_verified_offline_failure_is_saved_before_radios_are_restored(self):
        order=[]
        with tempfile.TemporaryDirectory() as temp, \
             patch.object(pilot,"wait_default_network",side_effect=lambda state:order.append(state)), \
             patch.object(pilot,"adb",side_effect=lambda *args:order.append(args[-1])), \
             patch.object(pilot,"reveal_reader",side_effect=RuntimeError("no exact status")), \
             patch.object(pilot,"save_failure",side_effect=lambda *args,**kwargs:order.append(kwargs.get("stem"))) as failure:
            evidence=Path(temp)
            with self.assertRaisesRegex(RuntimeError,"no exact status"):
                pilot.prove_offline(evidence)
            failure.assert_called_once_with(evidence.parent,evidence,stem="reader-offline-failure")
            self.assertEqual(order,["online","enable","offline","reader-offline-failure","disable"])

    def test_failed_network_gate_restores_airplane_without_claiming_offline(self):
        with tempfile.TemporaryDirectory() as temp, \
            patch.object(pilot,"wait_default_network",side_effect=[None,RuntimeError("network still active")]), \
            patch.object(pilot,"adb") as adb,patch.object(pilot,"reveal_reader") as reveal:
            with self.assertRaisesRegex(RuntimeError,"network still active"):
                pilot.prove_offline(Path(temp))
            self.assertFalse((Path(temp)/"offline-network-probe.json").exists())
            reveal.assert_not_called()
            self.assertEqual(adb.call_args.args[-1],"disable")


class NativeFixtureReverse(unittest.TestCase):
    def test_exact_missing_and_conflicting_list(self):
        for value in ("emulator-5554 tcp:18443 tcp:18443\n","host tcp:18443 tcp:18443\n",
                      "tcp:18443 tcp:18443\n"):
            self.assertEqual(pilot.fixture_reverse_state(value),"exact")
        self.assertEqual(pilot.fixture_reverse_state(""),"missing")
        self.assertEqual(pilot.fixture_reverse_state("host tcp:9999 tcp:9999\n"),"missing")
        for value in ("host tcp:18443 tcp:9999\n",
                      "host tcp:18443 tcp:18443\nhost tcp:18443 tcp:18443\n",
                      "unexpected output with four words"):
            self.assertEqual(pilot.fixture_reverse_state(value),"ambiguous")

    def test_repair_only_missing_and_verify_exact(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(pilot,"adb",side_effect=[
                b"",b"",b"host tcp:18443 tcp:18443\n"]) as adb:
            p=Path(temp)
            pilot.restore_fixture_reverse_after_radio(p,"catalog-online")
            self.assertEqual([x.args for x in adb.call_args_list],[
                ("reverse","--list"),("reverse","--no-rebind","tcp:18443","tcp:18443"),
                ("reverse","--list")])
            self.assertEqual(json.loads((p/"fixture-reverse-events.jsonl").read_text()),
                             {"phase":"catalog-online","before":"missing","after":"exact"})

    def test_exact_mapping_never_rebound(self):
        with tempfile.TemporaryDirectory() as temp, patch.object(pilot,"adb",return_value=
                b"host tcp:18443 tcp:18443\n") as adb:
            pilot.restore_fixture_reverse_after_radio(Path(temp),"reader-online")
            adb.assert_called_once_with("reverse","--list",timeout=8)

    def test_ambiguous_never_rebound_and_missing_after_repair_fails(self):
        for replies,count in (([b"host tcp:18443 tcp:9999\n"],1),([b"",b"",b""],3)):
            with self.subTest(replies=replies),tempfile.TemporaryDirectory() as temp, \
                 patch.object(pilot,"adb",side_effect=replies) as adb:
                with self.assertRaisesRegex(RuntimeError,"did not recover exactly"):
                    pilot.restore_fixture_reverse_after_radio(Path(temp),"catalog-online")
                self.assertEqual(adb.call_count,count)

    def test_next_query_requires_listener_without_retries(self):
        for answer,ok in ((b"host tcp:18443 tcp:18443\n",True),(b"",False)):
            with patch.object(pilot,"adb",return_value=answer) as adb:
                if ok:
                    pilot.require_fixture_reverse()
                else:
                    with self.assertRaises(RuntimeError):
                        pilot.require_fixture_reverse()
                adb.assert_called_once_with("reverse","--list",timeout=8)

class NativePilotCatalogEditors(unittest.TestCase):
    def test_exact_catalog_fixture_captions_match_native_screen(self):
        screen=(Path(__file__).resolve().parents[1]/
                "app/src/main/java/ru/traksos/minidiagnostic/MiniTechBaseDtcScreen.kt").read_text(encoding="utf-8")
        self.assertIn('testTag("traksos_mini_dtc_submit")){Text("'+pilot.CATALOG_SUBMIT+'")}',screen)
        self.assertIn('else if(!online)Text("'+pilot.CATALOG_OFFLINE_COPY+'")',screen)

    def tree(self, *, heading=pilot.DTC_SCREEN, enabled="true", duplicate=False, part="[30,160][700,230]"):
        t=ET.fromstring(
            f'<hierarchy><node package="{pilot.PACKAGE}" text="{heading}" bounds="[20,20][800,100]"/>'
            f'<node package="{pilot.PACKAGE}" resource-id="traksos_mini_dtc_catalog" bounds="[10,120][1000,2200]"/>'
            '</hierarchy>')
        port=list(t.iter("node"))[-1]
        for _ in range(2 if duplicate else 1):
            ET.SubElement(port,"node",{"package":pilot.PACKAGE,"resource-id":"traksos_mini_dtc_fmi",
                                      "class":"android.widget.EditText","bounds":part,"enabled":enabled})
        return t

    def test_only_exact_visible_unique_editable_in_own_catalog(self):
        tag="traksos_mini_dtc_fmi"
        self.assertIsNotNone(pilot.catalog_editor(self.tree(),tag))
        for t in (self.tree(heading=pilot.READER),self.tree(enabled="false"),
                  self.tree(duplicate=True),self.tree(part="[30,100][700,160]")):
            self.assertIsNone(pilot.catalog_editor(t,tag))
        self.assertIsNone(pilot.catalog_editor(self.tree(),"traksos_mini_dtc_query"))

    def test_focus_waits_for_stable_new_position_before_tap(self):
        tag="traksos_mini_dtc_fmi"
        old=self.tree()
        moved=self.tree(part="[30,260][700,330]")
        focused=self.tree(part="[30,260][700,330]")
        pilot.catalog_editor(focused,tag).set("focused","true")
        with patch.object(pilot,"wait_for"), patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"hierarchy",side_effect=[(old,b""),(moved,b""),(moved,b""),(focused,b"")]), \
             patch.object(pilot,"adb") as adb:
            self.assertIs(pilot.focus_catalog_editor(tag),pilot.catalog_editor(focused,tag))
            adb.assert_called_once_with("shell","input","tap","365","295")

    def test_focus_retry_reacquires_same_exact_field(self):
        tag="traksos_mini_dtc_fmi"
        old=self.tree()
        moved=self.tree(part="[30,260][700,330]")
        focused=self.tree(part="[30,260][700,330]")
        pilot.catalog_editor(focused,tag).set("focused","true")
        frames=[old,old]+[moved]*5+[focused]
        with patch.object(pilot,"wait_for"),patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"hierarchy",side_effect=[(t,b"") for t in frames]), \
             patch.object(pilot,"adb") as adb:
            self.assertIs(pilot.focus_catalog_editor(tag),pilot.catalog_editor(focused,tag))
            self.assertEqual([x.args for x in adb.call_args_list],[
                ("shell","input","tap","365","195"),("shell","input","tap","365","295")])

    def test_unfocused_or_ambiguous_never_receives_text(self):
        tag="traksos_mini_dtc_fmi"
        for tree,tap_count in ((self.tree(),2),(self.tree(duplicate=True),0)):
            with self.subTest(tap_count=tap_count),patch.object(pilot,"wait_for"),patch.object(pilot.time,"sleep"), \
                 patch.object(pilot,"hierarchy",return_value=(tree,b"")),patch.object(pilot,"adb") as adb:
                with self.assertRaisesRegex(RuntimeError,"No focus on the exact native catalog editor"):
                    pilot.catalog_digits(tag,"170")
                self.assertEqual(adb.call_count,tap_count)
                self.assertTrue(all(c.args[:3]==("shell","input","tap") for c in adb.call_args_list))

    def test_failed_exact_readback_records_geometry_not_raw_text_and_never_retypes(self):
        tag="traksos_mini_dtc_fmi"
        focused=self.tree()
        pilot.catalog_editor(focused,tag).set("focused","true")
        truncated=self.tree()
        pilot.catalog_editor(truncated,tag).set("text","17")
        clipped=self.tree(part="[30,100][700,160]")
        with patch.object(pilot,"focus_catalog_editor",return_value=pilot.catalog_editor(focused,tag)), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"back") as back, \
             patch.object(pilot,"hierarchy",side_effect=[(truncated,b"")]*4+[(clipped,b"")]*4), \
             patch.object(pilot,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"Expected exact diagnostic digits were not visible") as error:
                pilot.catalog_digits(tag,"170")
            detail=str(error.exception)
            self.assertIn(tag,detail)
            self.assertIn("'nonempty_prefix': True",detail)
            self.assertIn("'visible': False",detail)
            self.assertNotIn("'17'",detail)
            adb.assert_called_once_with("shell","input","text","170")
            back.assert_not_called()

    def clipped_fixture(self, *, text="170", focused="true", duplicate=False,
                        part="[48,909][1032,1161]", heading=pilot.DTC_SCREEN):
        tree=self.tree(heading=heading,duplicate=duplicate,part=part)
        port=list(tree.iter("node"))[1]
        port.set("bounds","[0,240][1080,1149]")
        for n in port:
            n.set("text",text)
            n.set("focused",focused)
        return tree

    def test_clipped_exact_fmi_closes_keyboard_then_requires_full_readback(self):
        tag="traksos_mini_dtc_fmi"
        clipped=self.clipped_fixture()
        self.assertIsNone(pilot.catalog_editor(clipped,tag))
        self.assertTrue(pilot.catalog_clipped_readback(clipped,tag,"170"))
        full=self.tree(part="[48,909][1032,1161]")
        list(full.iter("node"))[1].set("bounds","[0,240][1080,2200]")
        node=pilot.catalog_editor(full,tag)
        node.set("text","170")
        with patch.object(pilot,"focus_catalog_editor",return_value=pilot.catalog_editor(self.tree(),tag)), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"back") as back, \
             patch.object(pilot,"wait_for") as wait, \
             patch.object(pilot,"hierarchy",side_effect=[(clipped,b""),(full,b"")]) as dump, \
             patch.object(pilot,"adb") as adb:
            pilot.catalog_digits(tag,"170")
            self.assertEqual(dump.call_count,2)
            adb.assert_called_once_with("shell","input","text","170")
            back.assert_called_once_with()
            wait.assert_called_once_with(pilot.DTC_SCREEN)

    def test_clipped_readback_never_accepted_or_keyboard_repeated(self):
        tag="traksos_mini_dtc_fmi"
        for tree in (self.clipped_fixture(text="17"),self.clipped_fixture(focused="false"),
                     self.clipped_fixture(duplicate=True),self.clipped_fixture(part="[48,1100][1032,1300]"),
                     self.clipped_fixture(heading=pilot.READER)):
            self.assertFalse(pilot.catalog_clipped_readback(tree,tag,"170"))
            with patch.object(pilot,"focus_catalog_editor",return_value=pilot.catalog_editor(self.tree(),tag)), \
                 patch.object(pilot.time,"sleep"),patch.object(pilot,"back") as wrong_back, \
                 patch.object(pilot,"hierarchy",return_value=(tree,b"")),patch.object(pilot,"adb") as wrong_adb:
                with self.assertRaisesRegex(RuntimeError,"Expected exact diagnostic digits were not visible"):
                    pilot.catalog_digits(tag,"170")
                wrong_back.assert_not_called()
                wrong_adb.assert_called_once_with("shell","input","text","170")
        with patch.object(pilot,"focus_catalog_editor",return_value=pilot.catalog_editor(self.tree(),tag)), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"back") as back, \
             patch.object(pilot,"wait_for"),patch.object(pilot,"hierarchy",return_value=(self.clipped_fixture(),b"")), \
             patch.object(pilot,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"Expected exact diagnostic digits were not visible"):
                pilot.catalog_digits(tag,"170")
            adb.assert_called_once_with("shell","input","text","170")
            back.assert_called_once_with()

    def result_tree(self, *, heading=pilot.DTC_SCREEN, label=None, port_tag="traksos_mini_dtc_catalog",
                    scrollable="true", duplicate_port=False, part="[30,160][700,230]"):
        tree=ET.fromstring(
            f'<hierarchy><node package="{pilot.PACKAGE}" text="{heading}" bounds="[20,20][800,100]"/>'
            f'<node package="{pilot.PACKAGE}" resource-id="{port_tag}" class="android.widget.ScrollView" '
            f'scrollable="{scrollable}" bounds="[10,120][1000,2200]"/></hierarchy>')
        port=list(tree.iter("node"))[-1]
        if label:
            ET.SubElement(port,"node",{"package":pilot.PACKAGE,"class":"android.widget.TextView",
                                      "text":label,"bounds":part})
        if duplicate_port:
            ET.SubElement(tree,"node",dict(port.attrib))
        return tree

    def test_scroll_fixture_finds_header_and_distant_link_with_only_one_tap(self):
        heading="Варианты: 14. Проверьте протокол и ЭБУ."
        anchor="Учебная ссылка на A16 r1"
        misses=[(self.result_tree(),b"local")]*15
        frames=misses[:1]+[(self.result_tree(label=heading),b"header")]+misses+[(self.result_tree(label=anchor),b"card")]
        with patch.object(pilot,"hierarchy",side_effect=frames), patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"adb") as adb, patch.object(pilot,"tap") as tap:
            self.assertEqual(pilot.open_scroll_fixture(),anchor)
            tap.assert_called_once_with(anchor)
            self.assertEqual(adb.call_count,16)
            self.assertTrue(all(call.args[:3]==("shell","input","swipe") for call in adb.call_args_list))

    def test_local_note_or_wrong_count_never_opens_card(self):
        wrong=self.result_tree(label="Варианты: 13. Проверьте протокол и ЭБУ.")
        with patch.object(pilot,"hierarchy",return_value=(wrong,b"wrong")), patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"adb"), patch.object(pilot,"tap") as tap:
            with self.assertRaisesRegex(RuntimeError,"Exact synthetic catalog result not fully visible"):
                pilot.open_scroll_fixture()
            tap.assert_not_called()

    def test_exact_catalog_result_reveals_only_own_scroll_viewport(self):
        target="524286:17 · J1939 · TESTPAIR"
        absent=self.result_tree()
        found=self.result_tree(label=target)
        with patch.object(pilot,"hierarchy",side_effect=[(absent,b"old"),(found,b"new")]), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            self.assertEqual(pilot.reveal_catalog_result(target),(found,b"new"))
            adb.assert_called_once()
            self.assertEqual(adb.call_args.args[:3],("shell","input","swipe"))

    def test_result_reveal_missing_or_wrong_view_never_succeeds(self):
        target="524286:17 · J1939 · TESTPAIR"
        for tree,taps in ((self.result_tree(),2),
                          (self.result_tree(label=target,heading=pilot.READER),0),
                          (self.result_tree(label=target,port_tag="foreign"),0),
                          (self.result_tree(label=target,duplicate_port=True),0),
                          (self.result_tree(label=target,part="[30,2180][700,2200]"),2),
                          (self.result_tree(label="local fallback",scrollable="false"),0)):
            with self.subTest(taps=taps),patch.object(pilot,"hierarchy",return_value=(tree,b"")), \
                 patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
                with self.assertRaisesRegex(RuntimeError,"Exact synthetic catalog result not fully visible"):
                    pilot.reveal_catalog_result(target,attempts=3)
                self.assertEqual(adb.call_count,taps)
                self.assertTrue(all(c.args[:3]==("shell","input","swipe") for c in adb.call_args_list))

    def test_result_reveal_rejects_forbidden_label_before_scrolling(self):
        target="524286:17 · J1939 · TESTPAIR"
        forbidden="524286:17 · OEM · TESTOEM"
        tree=self.result_tree(label=forbidden)
        with patch.object(pilot,"hierarchy",return_value=(tree,b"")), \
             patch.object(pilot,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"Forbidden synthetic catalog result"):
                pilot.reveal_catalog_result(target,forbidden=(forbidden,))
            adb.assert_not_called()

    def test_reselected_input_values_must_be_exact_visible_and_owned(self):
        def form(*, spn="524286", fmi="17", heading=pilot.DTC_SCREEN,
                 query_part="[30,160][700,230]", duplicate=False):
            tree=self.tree(heading=heading,duplicate=duplicate,part="[30,500][700,570]")
            port=list(tree.iter("node"))[1]
            for n in port:
                n.set("text",fmi)
            ET.SubElement(port,"node",{"package":pilot.PACKAGE,"class":"android.widget.EditText",
                "resource-id":"traksos_mini_dtc_query","bounds":query_part,"enabled":"true","text":spn})
            return tree
        valid=form()
        with patch.object(pilot,"hierarchy",return_value=(valid,b"exact")),patch.object(pilot,"adb") as adb:
            self.assertEqual(pilot.catalog_reselected_inputs(),(valid,b"exact"))
            adb.assert_not_called()
        for tree in (form(spn="52428"),form(fmi="1"),form(heading=pilot.READER),
                     form(query_part="[30,100][700,230]"),form(duplicate=True)):
            with patch.object(pilot,"hierarchy",return_value=(tree,b"")), \
                 patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
                with self.assertRaisesRegex(RuntimeError,"did not preserve both exact visible inputs"):
                    pilot.catalog_reselected_inputs(attempts=2)
                adb.assert_not_called()

    def test_only_digits_can_reach_device_from_test_input(self):
        with patch.object(pilot,"adb") as adb:
            for bad in ("", "12a", "1234567", "1 7"):
                with self.assertRaises(RuntimeError):
                    pilot.catalog_digits("traksos_mini_dtc_fmi",bad)
            adb.assert_not_called()

    def test_fmi_reflow_requires_stable_box_and_focus_before_text(self):
        tag="traksos_mini_dtc_fmi"
        def frame(y,focused=False,text=""):
            t=self.tree(part=f"[30,{y}][700,{y+100}]")
            n=pilot.catalog_editor(t,tag)
            n.set("focused","true" if focused else "false")
            n.set("text",text)
            return t,None
        with patch.object(pilot,"wait_for",side_effect=[frame(150),frame(350,True,"17")]), \
             patch.object(pilot,"hierarchy",side_effect=[frame(250),frame(250),frame(350),frame(350),frame(350,True),frame(350,True,"17")]), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb",return_value=b"mInputShown=false") as adb:
            pilot.catalog_digits(tag,"17")
        self.assertEqual([c.args for c in adb.call_args_list if c.args[1]=="input"],[
            ("shell","input","tap","365","290"),("shell","input","tap","365","390"),
            ("shell","input","text","17")])

    def test_wrong_focus_never_receives_digits(self):
        t=self.tree()
        with patch.object(pilot,"wait_for",return_value=(t,None)),patch.object(pilot,"hierarchy",return_value=(t,None)), \
             patch.object(pilot.time,"sleep"),patch.object(pilot,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"No focus"):
                pilot.catalog_digits("traksos_mini_dtc_fmi","17")
            self.assertFalse(any("text" in c.args for c in adb.call_args_list))

    def test_keyboard_dismissal_checks_same_exact_value(self):
        tag="traksos_mini_dtc_fmi"
        t=self.tree()
        pilot.catalog_editor(t,tag).set("text","17")
        with patch.object(pilot,"wait_for",return_value=(t,None)),patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"adb",side_effect=[b"mInputShown=true",b"mInputShown=false"]),patch.object(pilot,"back") as back:
            pilot.catalog_restore(t,tag,"17")
            back.assert_called_once()
        with patch.object(pilot,"wait_for",return_value=(t,None)),patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"adb",return_value=b"mInputShown=false"),patch.object(pilot,"back") as back:
            with self.assertRaisesRegex(RuntimeError,"survive"):
                pilot.catalog_restore(t,tag,"1")
            back.assert_not_called()

    def test_tab_moves_only_after_verified_spn_and_never_types_fmi(self):
        t=self.tree()
        e=pilot.catalog_editor(t,"traksos_mini_dtc_fmi")
        e.set("resource-id","traksos_mini_dtc_query")
        e.set("focused","true")
        e.set("text","5242860")
        port=pilot.catalog_port(t)
        with patch.object(pilot,"catalog_focus",return_value=port),patch.object(pilot,"hierarchy",return_value=(t,None)), \
             patch.object(pilot,"adb") as adb:
            self.assertEqual(pilot.catalog_digits("traksos_mini_dtc_query","5242860",advance=True),port)
            self.assertEqual([x.args for x in adb.call_args_list],[("shell","input","text","5242860"),
                                                                 ("shell","input","keyevent","KEYCODE_TAB")])
            with self.assertRaisesRegex(RuntimeError,"Only SPN"):
                pilot.catalog_digits("traksos_mini_dtc_fmi","170",advance=True)

    def test_pair_requires_both_exact_fields_after_tab(self):
        t=self.tree()
        fmi=pilot.catalog_editor(t,"traksos_mini_dtc_fmi")
        fmi.set("text","170")
        q=ET.SubElement(t[1],"node",{**fmi.attrib,"resource-id":"traksos_mini_dtc_query","text":"5242860"})
        with patch.object(pilot,"catalog_digits"),patch.object(pilot,"wait_for",return_value=(t,None)):
            pilot.catalog_pair("5242860","170")
            q.set("text","524286")
            with self.assertRaisesRegex(RuntimeError,"lost an exact value"):
                pilot.catalog_pair("5242860","170")

    def test_clipped_fmi_restores_before_check_and_never_retypes(self):
        tag="traksos_mini_dtc_fmi"
        full=self.tree()
        pilot.catalog_editor(full,tag).set("text","170")
        low=self.tree(part="[30,1190][700,1520]")
        low[1].set("bounds","[10,120][1000,1200]")
        low[1][0].set("text","170")
        port=pilot.catalog_port(full)
        with patch.object(pilot,"catalog_focus",return_value=port),patch.object(pilot.time,"sleep"), \
             patch.object(pilot,"hierarchy",return_value=(low,None)),patch.object(pilot,"wait_for",return_value=(full,None)), \
             patch.object(pilot,"adb",return_value=b"mInputShown=true") as adb,patch.object(pilot,"back") as back:
            pilot.catalog_digits(tag,"170",full_port=port)
            back.assert_called_once()
            self.assertEqual([x.args for x in adb.call_args_list if "text" in x.args],[("shell","input","text","170")])
            self.assertNotIn("170",repr(pilot.catalog_observation(full,tag,"170")))

class NativeFaultAction(unittest.TestCase):
    def tree(self,clickable="true",tag=pilot.READER_PORT_TAG,enabled="true",cls="android.widget.Button"):
        return ET.fromstring(f'<hierarchy><node package="{pilot.PACKAGE}" class="android.widget.ScrollView" resource-id="{tag}" bounds="[20,200][1000,2200]">'
            f'<node package="{pilot.PACKAGE}" class="{cls}" enabled="{enabled}" clickable="{clickable}" bounds="[48,1305][960,1450]">'
            f'<node package="{pilot.PACKAGE}" class="android.widget.TextView" enabled="true" bounds="[318,1347][762,1407]" text="Загрузить из ТехБазы"/>'
            '</node></node></hierarchy>')

    def test_exact_cta_rejects_live_label_on_disabled_or_foreign_button(self):
        for tree in (self.tree(clickable="false"),self.tree(enabled="false"),self.tree(tag="other")):
            self.assertIsNone(pilot.live_fault_action(tree))
        self.assertEqual(pilot.live_fault_action(self.tree()),(504,1377))

    def test_compose_generic_clickable_view_is_valid_but_text_or_switch_is_not(self):
        self.assertEqual(pilot.live_fault_action(self.tree(cls="android.view.View")),(504,1377))
        self.assertIsNone(pilot.live_fault_action(self.tree(cls="android.view.View",clickable="false")))
        self.assertIsNone(pilot.live_fault_action(self.tree(cls="android.widget.Switch")))

    def test_waits_until_two_stable_enabled_hierarchies_before_one_tap(self):
        off=self.tree(clickable="false")
        on=self.tree()
        with patch.object(pilot,"reveal_reader"), patch.object(pilot,"hierarchy",side_effect=[(off,b""),(on,b""),ET.ParseError(),(on,b""),(on,b"")]),              patch.object(pilot.time,"sleep"), patch.object(pilot,"adb") as adb:
            pilot.tap_live_fault_action()
        adb.assert_called_once_with("shell","input","tap","504","1377")

    def test_never_taps_when_android_keeps_the_action_offline(self):
        with patch.object(pilot,"reveal_reader"), patch.object(pilot,"hierarchy",return_value=(self.tree(clickable="false"),b"")),              patch.object(pilot.time,"sleep"), patch.object(pilot,"adb") as adb:
            with self.assertRaisesRegex(RuntimeError,"no material request"):
                pilot.tap_live_fault_action(attempts=3)
        adb.assert_not_called()

class NativeDiagramZoomScenario(unittest.TestCase):
    def test_scale_and_system_back_return_without_an_extra_open(self):
        for system_back in (False,True):
            with self.subTest(system_back=system_back), \
                 patch.object(pilot,"reveal_reader") as reveal, patch.object(pilot,"tap") as tap, \
                 patch.object(pilot,"wait_for") as wait, patch.object(pilot,"save") as save, \
                 patch.object(pilot,"back") as back:
                pilot.prove_diagram_zoom(Path("."),"zoom-fixture",system_back=system_back)
                reveal.assert_called_once_with(pilot.ZOOM_OPEN)
                self.assertEqual([x.args[0] for x in tap.call_args_list],
                    [pilot.ZOOM_OPEN,"Приблизить","Отдалить","Отдалить"]+([] if system_back else [pilot.ZOOM_CLOSE]))
                self.assertEqual(wait.call_args_list[0].args,(pilot.ZOOM_TITLE,pilot.ZOOM_CLOSE,"150 %"))
                self.assertEqual(wait.call_args_list[1].args,("100 %",))
                self.assertEqual(save.call_args_list[0].args[-1],"200 %")
                self.assertEqual(save.call_args_list[1].args[-2:],(pilot.READER,pilot.ZOOM_OPEN))
                self.assertEqual(save.call_args_list[1].kwargs["forbidden"],(pilot.ZOOM_TITLE,pilot.ZOOM_CLOSE))
                self.assertEqual(back.call_count,int(system_back))

class NativeFordReturnScenario(unittest.TestCase):
    def test_return_buttons_are_sought_above_the_current_card_after_each_rating(self):
        with patch.object(pilot,"field"), patch.object(pilot,"tap_orientation"), \
             patch.object(pilot,"reveal_reader") as reveal, patch.object(pilot,"tap") as tap, \
             patch.object(pilot,"save_loaded") as image, patch.object(pilot,"save") as save:
            pilot.prove_fline_f19(Path("."))
        self.assertEqual([(c.args[0],c.kwargs) for c in reveal.call_args_list
                         if c.args[0].startswith("К списку ")],
                         [("К списку схем",{"top_first":True}),("К списку систем",{"top_first":True})]*2)
        self.assertEqual([c.args[0] for c in tap.call_args_list if c.args[0].startswith("К списку ")],
                         ["К списку схем","К списку систем"]*2)
        self.assertEqual([c.kwargs['version_from_below'] for c in image.call_args_list],[False,True])
        self.assertEqual(save.call_args_list[0].args[-1],pilot.FORD_MODEL_HINT)
        self.assertEqual([c.args[-1] for c in save.call_args_list if c.args[1].endswith("-rating")],
                         [rating for _,_,_,rating in pilot.FORD_FLINE_F19_CASES])
        self.assertEqual(save.call_args_list[-1].args[-1],pilot.ORIENTATIONS_EMPTY)

class NativeVehiclePairCheck(unittest.TestCase):
    def tree(self,make="Volvo",focused="true"):
        return ET.fromstring(f'<hierarchy><node package="{pilot.PACKAGE}" text="{pilot.READER}" bounds="[20,20][200,80]"/>'
          f'<node package="{pilot.PACKAGE}" resource-id="{pilot.READER_PORT_TAG}" class="android.widget.ScrollView" scrollable="true" bounds="[0,100][1080,1800]">'
          f'<node package="{pilot.PACKAGE}" class="android.widget.EditText" resource-id="{pilot.READER_TAG_PREFIX}make" enabled="true" clickable="true" focusable="true" text="{make}" focused="{focused}" bounds="[48,200][1032,350]"/>'
          f'<node package="{pilot.PACKAGE}" class="android.widget.EditText" resource-id="{pilot.READER_TAG_PREFIX}model" enabled="true" clickable="true" focusable="true" text="Volvo FH4" focused="false" bounds="[48,500][1032,650]"/>'
          '</node></hierarchy>')

    def test_tab_precedes_any_tap_when_the_exact_make_has_focus(self):
        self.assertEqual(pilot.model_focus_action(self.tree(),"Volvo",(540,575)),("keyevent","KEYCODE_TAB"))
        self.assertEqual(pilot.model_focus_action(self.tree(focused="false"),"Volvo",(540,575)),("tap","540","575"))

    def test_rejects_correct_model_in_the_wrong_make_even_when_both_visible(self):
        bad=self.tree("Volvox ")
        with patch.object(pilot,"locate",return_value=(540,575)),patch.object(pilot,"hierarchy",return_value=(bad,b"")),patch.object(pilot,"adb") as adb:
            with self.assertRaises(RuntimeError):
                pilot.model_focus_action(bad,"Volvo",(540,575))
            with self.assertRaisesRegex(RuntimeError,"vehicle pair changed"):
                pilot.guarded_vehicle_pair("Volvo","Volvo FH4")
        adb.assert_not_called()
        with patch.object(pilot,"locate",return_value=(540,575)),patch.object(pilot,"hierarchy",return_value=(self.tree(),b"")):
            pilot.guarded_vehicle_pair("Volvo","Volvo FH4")
