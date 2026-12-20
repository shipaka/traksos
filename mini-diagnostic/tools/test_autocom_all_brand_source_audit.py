"""Synthetic source attribution fixtures; no vehicle or OEM wire evidence."""
import tempfile
import unittest
from pathlib import Path
import zipfile

from autocom_all_brand_source_audit import (profile_label, help_label, trailer_maker_clue,
    mapped_keys, help_inventory, plug_inventory, registry_makes, build_summary, profiles, Visible, mention, READ, ERASE)
from test_autocom_hd_er_intake import anchor_and_queue


class BrandSourcesTest(unittest.TestCase):
    def test_exact_hd_anchor_and_no_promotion(self):
        a,q=anchor_and_queue()
        rows=profiles(a,q)
        self.assertEqual(len(rows),2)
        self.assertEqual(sum(r["anchor_rows"] for r in rows),3)
        self.assertTrue(all(not r["live_authorization"] and r["exact_read_state"]=="NO_EXPORT" for r in rows))

    def test_prefix_bus_and_supplier_separation(self):
        self.assertEqual(profile_label("9hdvolvobusmid128_x"),("Volvo","EXPLICIT_BUS_NAME"))
        self.assertEqual(profile_label("8hdmb_cpc"),("Mercedes-Benz","TRUCK_FAMILY_NAME_CLUE"))
        self.assertEqual(profile_label("9hdzf_astronic2_man")[0],"UNASSIGNED_SUPPLIER_OR_OTHER")
        with self.assertRaises(ValueError):profile_label("9mazda_cx5")

    def test_help_aliases_no_passenger(self):
        self.assertEqual(help_label("hd_ivecoeurocargo_suspension_calibration")[0],"IVECO")
        self.assertEqual(help_label("hd_isuzu_regenerering_5488")[0],"Isuzu")
        self.assertEqual(help_label("hd_mitsu_x")[0],"Mitsubishi Fuso")
        self.assertEqual(help_label("hyundai_santa_fe")[0],"UNASSIGNED_HD_HELP")
        self.assertEqual(help_label("hd_scaniabus_x")[1],"EXPLICIT_BUS_NAME")
        self.assertEqual(trailer_maker_clue("hd_tr_read_from_ecu_knorr_g2"),"Knorr-Bremse")
        self.assertIsNone(trailer_maker_clue("hd_manecas_wabco"))

    def test_visible_text_only_and_dtc_not_adaptation(self):
        v=Visible()
        v.feed("<title>Считывание кода ошибки</title><p>Удалите коды неисправностей.</p><script>read DTC</script>")
        title,body=v.texts()
        self.assertTrue(mention(title,READ))
        self.assertTrue(mention(body,ERASE))
        self.assertFalse(mention(body,READ))
        self.assertFalse(mention("Clear adaptive data.",ERASE))
        self.assertFalse(mention("Read sensor. Fault codes",READ))

    def test_resource_map_and_exact_html(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);map_path=root/"map.txt"
            map_path.write_text("HD_DAF_a=91\npassenger_a=92\nhd_knorr_a18_faultcodes=93=4\n")
            m=mapped_keys(map_path);self.assertEqual(m,{"hd_daf_a":"91","hd_knorr_a18_faultcodes":"93"})
            z=root/"help.zip"
            with zipfile.ZipFile(z,"w") as a:
                a.writestr("hd_daf_a.html","<p>Clear fault codes</p>")
                a.writestr("hd_knorr_a18_faultcodes.html","<title>Read fault codes</title>")
                a.writestr("passenger_a.html",b"\xff") # never decoded
            h=help_inventory(z,m)
            self.assertEqual(len(h),2)
            self.assertEqual([r["resource_id"] for r in h],["91","93"])
            self.assertTrue(h[0]["erase_body"])
            self.assertFalse(h[0]["wire_procedure"])
            self.assertTrue(h[1]["read_title"])

    def test_bad_selected_help_or_mapping_fails(self):
        with tempfile.TemporaryDirectory() as d:
            root=Path(d);p=root/"map.txt"
            p.write_text("hd_daf_a=1\nHD_DAF_A=2\n")
            with self.assertRaises(ValueError):mapped_keys(p)
            p.write_text("hd_daf_a=bad")
            with self.assertRaises(ValueError):mapped_keys(p)
            z=root/"help.zip"
            with zipfile.ZipFile(z,"w") as a:a.writestr("hd_daf_a.html",b"\xff")
            with self.assertRaises(UnicodeDecodeError):help_inventory(z,{})

    def test_duplicate_selected_help_rejected(self):
        with tempfile.TemporaryDirectory() as d:
            z=Path(d)/"help.zip"
            with zipfile.ZipFile(z,"w") as a:
                a.writestr("hd_daf_A.html","x");a.writestr("HD_DAF_a.html","y")
            with self.assertRaises(ValueError):help_inventory(z,{})

    def test_commercial_plug_names_only_and_size_copies(self):
        with tempfile.TemporaryDirectory() as d:
            z=Path(d)/"plugs.zip"
            with zipfile.ZipFile(z,"w") as a:
                for n in ("Plugs/iveco_daily_o1.acb","Large_Plugs/iveco_daily_o1.acb",
                          "Plugs/isuzu_f_n_f1.acb","Plugs/isuzu_dmax_f1.acb",
                          "Plugs/hyundai_santa_fe_f1.acb","Plugs/nissan_cabstar_f1.acb"):
                    a.writestr(n,b"opaque")
            self.assertEqual(plug_inventory(z),{"IVECO":["iveco_daily_o1.acb"],
                "Isuzu":["isuzu_f_n_f1.acb"],"Nissan":["nissan_cabstar_f1.acb"]})

    def test_all_registry_names_retained_without_class_assumption(self):
        with tempfile.TemporaryDirectory() as d:
            files=[]
            for n,names in enumerate((("Volvo",),("Volvo","DAF"),("DAF","Other"))):
                p=Path(d)/str(n);p.write_text("\n".join(f'TruckCandidate("{name}", listOf("x"))' for name in names));files.append(p)
            self.assertEqual(registry_makes(files),({"Volvo","DAF"},{"Volvo","DAF","Other"}))

    def test_summary_separates_module_and_supplier_clues(self):
        h=[{"file":"hd_knorr_a18_faultcodes.html","make_clue":"TRAILER:Knorr-Bremse","resource_id":"123",
            "read_title":True,"erase_title":False,"read_body":True,"erase_body":False,
            "dtc_name_clue":True,"trailer_maker_clue":"Knorr-Bremse"}]
        r=build_summary({"DAF"},{"DAF","Other"},[],h,{"DAF":["daf_lf_o1.acb"]},
                        {"kb-a18":{"maker":"Knorr-Bremse","module":"A18"},
                         "kb-g21":{"maker":"Knorr-Bremse","module":"G2.1"}},{"hd_knorr_a18_faultcodes":"123"})
        self.assertEqual(r["makes_with_any_name_clue"],1)
        self.assertEqual(r["direct_trailer_module_help_names"],1)
        self.assertEqual(r["make_rows"][1]["registry_scope"],"EXTERNAL_LABEL_ONLY")
        self.assertFalse(r["trailer_rows"][0]["exact_read_variant"])
        self.assertIsNone(r["trailer_rows"][1]["direct_module_help_filename"])
        self.assertEqual(r["trailer_rows"][1]["supplier_help_files_not_module_binding"],1)

if __name__=="__main__":
    unittest.main()
