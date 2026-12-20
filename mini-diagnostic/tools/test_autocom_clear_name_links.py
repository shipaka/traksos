import hashlib
import tempfile
import unittest
from pathlib import Path
import zipfile

from autocom_clear_name_links import (
    archive_links, bounded_names, coverage, init_triage, metadata_links, streams, us_value,
)


class ClearNameLinksTest(unittest.TestCase):
    def test_user_string_exact(self):
        value = "9hd_test_1"
        b = value.encode("utf-16le")
        self.assertEqual(value, us_value(b"\0" + bytes([len(b)+1]) + b + b"\0", 1))

    def test_user_string_two_byte_length(self):
        b = ("a"*70).encode("utf-16le")
        self.assertEqual("a"*70, us_value(b"\0\x80" + bytes([len(b)+1]) + b + b"\0", 1))

    def test_reject_bad_heap_records(self):
        for heap in (b"\0\xff", b"\0\x03a", b"\0\x02a\0", b"\0\x80\x01\0",
                     b"\0\x03a\0\x02"):
            with self.subTest(heap=heap), self.assertRaises(ValueError):
                us_value(heap, 1)
        with self.assertRaises(ValueError):
            us_value(b"\0", 0)

    def test_exact_metadata_and_real_ldstr_only(self):
        class Image:
            heaps = {"#Strings": b"\0" + b"9hd_test_1\0prefix9hd_other_1\0",
                     "#US": b"\0\x15" + "9hd_test_1".encode("utf-16le") + b"\0"}
            methods = {1:("T", "erase", 1), 2:("T","not_ldstr",2),
                       3:("T","truncated",3), 4:("T","abstract",0)}
            def code(self, rva):
                token = b"\x01\x00\x00\x70"
                return {1:b"\x72"+token+b"\x2a", 2:b"\x20"+token+b"\x2a",
                        3:b"\x72"+token+b"\x72"}[rva]
        ids, links, counts = metadata_links(Image(), {"9hd_test_1","9hd_other_1"})
        self.assertEqual({"9hd_test_1"}, ids)
        self.assertEqual({"9hd_test_1": {(1,"T.erase")}}, links)
        self.assertEqual({"method_bodies":3,"parsed_bodies":2,"unparsed_bodies":1}, counts)

    def test_archive_strict_name_boundaries(self):
        with tempfile.TemporaryDirectory() as d:
            p = Path(d)/"a.zip"
            with zipfile.ZipFile(p, "w") as z:
                for n in ("sub/9a_1.acp","9a_1_more.html","9a_10.html","x9a_1.txt","9A_1.txt"):
                    z.writestr(n, "")
            exact, prefix, count = archive_links(p, {"9a_1"})
            self.assertEqual(5,count)
            self.assertEqual({"9a_1":{"sub/9a_1.acp"}}, exact)
            self.assertEqual({"9a_1":{"9a_1_more.html"}}, prefix)

    def test_raw_matches_both_encodings_and_comma(self):
        names = {"9one_1", "8two_1", "9third,0_1"}
        data = (b"\0" + b"9one_1\0not9third,0_1\0\0" +
                "8two_1".encode("utf-16le") + b"\0\0" +
                b"9third,0_10\0" + b"9third,0_1\0")
        a,u = bounded_names(data,names)
        self.assertEqual({"9one_1", "9third,0_1"}, a)
        self.assertEqual({"8two_1"}, u)

    def test_raw_not_partial_or_casefolded(self):
        a,u = bounded_names(b"9a_10\0x9a_1\0" + "x9a_1".encode("utf-16le"),
                            {"9a_1","9A_1"})
        self.assertEqual((set(),set()), (a,u))

    def test_coverage_counts_variants_not_names(self):
        rows = [{"protocol":"9a_1","catalog_scope":"HD_PREFIX"},
                {"protocol":"9a_1","catalog_scope":"HD_PREFIX"},
                {"protocol":"9b_1","catalog_scope":"OTHER_CATALOG"}]
        self.assertEqual({"names":1,"profiles":2,"scope":{"HD_PREFIX":2}},
                         coverage(rows, {"9a_1"}))

    def test_init_group_is_not_clear_group(self):
        def row(name, init, sim="1"):
            return {"protocol":name, "init_sha256":hashlib.sha256(init).hexdigest(),
                    "sim":sim, "catalog_system_id":"A"}
        r=init_triage([row("9a_1",b"*"),row("9b_1",b"*"),row("9a_1",b"same"),
                       row("9b_1",b"same"),row("9c_1",b"same","2")])
        self.assertEqual(2,r["placeholder_profiles"])
        self.assertEqual(3,r["other_init_profiles"])
        self.assertEqual(3,r["init_hash"]["profiles_sharing_with_other_names"])
        self.assertEqual(2,r["init_hash_sim_id"]["profiles_sharing_with_other_names"])
        self.assertNotIn("clear_rows",r)

    def test_bad_metadata_root(self):
        with self.assertRaises(ValueError):
            streams(b"NOPE")


if __name__ == "__main__":
    unittest.main()
