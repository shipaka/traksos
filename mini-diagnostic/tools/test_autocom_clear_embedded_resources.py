import gzip
import io
import struct
import unittest
import warnings
import zipfile

from autocom_clear_embedded_resources import manifest_table,embedded_rows,Probe,kind


class EmbeddedResourceTest(unittest.TestCase):
    def test_exact_manifest_table_and_offset(self):
        class Image:
            heaps={"#Strings":b"\0fixture\0",
                   "#~":struct.pack("<IBBBBQQI",0,2,0,0,1,1<<40,0,1)+struct.pack("<IIHH",4,1,1,0)}
        rows=manifest_table(Image())
        self.assertEqual(rows,[("fixture",4,0)])
        self.assertEqual(embedded_rows(rows,b"pad!"+struct.pack("<I",3)+b"abc"),[("fixture",b"abc")])

    def test_bounds_duplicate_and_overlap(self):
        for rows,data in (([("a",0,0)],b"\x05\0\0\0ab"),
                          ([("a",0,0),("a",6,0)],b"\x02\0\0\0ab\0\0\0\0"),
                          ([("a",0,0),("b",0,0)],b"\x02\0\0\0ab")):
            with self.subTest(rows=rows),self.assertRaises(ValueError):
                embedded_rows(rows,data)

    def test_external_not_interpreted_as_embedded(self):
        self.assertEqual(embedded_rows([("a",999,5)],b""),[("a",None)])

    def test_gzip_and_exact_dedup(self):
        p=Probe({"9hd_test_1"})
        data=gzip.compress(b"\0"+"9hd_test_1".encode("ascii")+b"\0")
        a=p.probe(data)
        self.assertEqual(a["kind"],"GZIP")
        self.assertEqual(a["decoded"]["exact_profile_names"],1)
        self.assertEqual({"9hd_test_1"},p.hits)
        self.assertTrue(p.probe(data)["duplicate"])

    def test_zip_entry_and_filename(self):
        p=Probe({"9hd_test_1","9hd_test_2"})
        b=io.BytesIO()
        with zipfile.ZipFile(b,"w") as z:
            z.writestr("a.txt",b"\0"+b"9hd_test_1"+b"\0")
            z.writestr("9hd_test_2/file.txt",b"other")
        x=p.probe(b.getvalue())
        self.assertEqual(x["member_count"],2)
        self.assertEqual(p.hits,{"9hd_test_1","9hd_test_2"})

    def test_duplicate_zip_name_is_unparsed_not_invented(self):
        b=io.BytesIO()
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            with zipfile.ZipFile(b,"w") as z:
                z.writestr("a.txt",b"a")
                z.writestr("a.txt",b"b")
        self.assertIn("unparsed",Probe({"9hd_test_1"}).probe(b.getvalue()))

    def test_length_prefixed_pe_only_when_length_exact(self):
        raw=b"MZ"+b"a"*30
        self.assertEqual(kind(struct.pack("<I",len(raw))+raw),"LENGTH_PREFIXED_PE")
        self.assertEqual(kind(struct.pack("<I",len(raw)+1)+raw),"OTHER")

    def test_bad_gzip_stays_unparsed(self):
        x=Probe({"9hd_test_1"}).probe(b"\x1f\x8b\x00\x00")
        self.assertIn("unparsed",x)


if __name__=="__main__":
    unittest.main()
