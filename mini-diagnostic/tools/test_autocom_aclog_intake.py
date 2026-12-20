"""Synthetic source fixtures only, not captured vehicle data."""
import tempfile
import unittest
import zipfile
from pathlib import Path

from autocom_aclog_intake import demo_archive, inspect, report
from test_autocom_hd_er_intake import anchor_and_queue, TRAILERS

A0=b"\xa0\x00\x00\x00"+b"fixtureopaque123"
# 4-byte header with exactly 16 following bytes.
A0=A0.ljust(20,b"!")
PAIR={"TRUCKS/01.aclog":A0,"TRUCKS/01.acp":b"fixture protocol"}
NAMES={"9hdfixture"}
LOG=b"2026-12-20 15:10:01,042 | 7 | DEBUG | ObdLogger | 9hdfixture private_value"


class NativeLogTest(unittest.TestCase):
    def setUp(self):
        self.temp=tempfile.TemporaryDirectory()
        self.root=Path(self.temp.name)
        self.archive=self.make_zip("demo.zip",PAIR)

    def tearDown(self):
        self.temp.cleanup()

    def make_zip(self,name,items):
        path=self.root/name
        with zipfile.ZipFile(path,"w") as z:
            for k,v in items.items():
                z.writestr(k,v)
        return path

    def examine(self,*logs,archives=None):
        a,q=anchor_and_queue()
        return report(a,q,TRAILERS,archives or [self.archive],logs)

    def save(self,name,content):
        p=self.root/name;p.write_bytes(content);return p

    def test_demo_pair_and_zero_verified(self):
        r=self.examine()
        self.assertEqual(r["demo_archives"][0]["truck_pairs"],1)
        self.assertEqual(len(r["demo_archives"][0]["members"]),2)
        self.assertEqual(r["demo_archives"][0]["members"][0]["shape"],"A0_ALIGNED_OPAQUE")
        self.assertFalse(r["live_authorization"])
        self.assertEqual(r["exact_oem_read_profiles_added"],0)
        self.assertEqual(r["exact_oem_erase_profiles_added"],0)

    def test_passenger_members_not_read(self):
        z=self.make_zip("both.zip",{**PAIR,"CARS/01.aclog":LOG})
        r=demo_archive(z,NAMES,TRAILERS)
        self.assertEqual(r["truck_pairs"],1)
        self.assertNotIn("9hdfixture",str(r))

    def test_missing_pair_and_bad_path(self):
        for items in ({"TRUCKS/01.aclog":A0},{**PAIR,"TRUCKS/../CARS/02.aclog":LOG}):
            z=self.make_zip("bad.zip",items)
            with self.assertRaises(ValueError):
                demo_archive(z,NAMES,TRAILERS)

    def test_demo_duplicate_loose_and_new_source(self):
        same=self.save("first.aclog",A0);other=self.save("candidate.aclog",LOG)
        r=self.examine(same,other)
        self.assertEqual(r["loose_origins"],{"MATCHES_DEMO_MEMBER":1,"UNKNOWN_NOT_DEMO_MATCHED":1})
        self.assertEqual(r["loose_candidates"][1]["shape"],"READABLE_LOG_LAYOUT_LEAD")
        self.assertEqual(r["loose_candidates"][1]["hd_name_leads"],["9hdfixture"])
        self.assertNotIn("private_value",str(r))
        self.assertNotIn("candidate.aclog",str(r))
        self.assertEqual(r["verified_trailer_variants_added"],0)

    def test_duplicate_archive_and_loose_digest(self):
        same=self.save("first.aclog",A0);again=self.save("second.aclog",A0)
        copied=self.save("copy.zip",self.archive.read_bytes())
        r=self.examine(same,again,archives=[self.archive,copied])
        self.assertEqual(len(r["demo_archives"]),1)
        self.assertEqual(r["unique_loose_candidates"],1)

    def test_unknown_binary_not_recognized_layout(self):
        r=inspect(b"\x00\xff\x00\xff",NAMES,TRAILERS,True)
        self.assertEqual(r["shape"],"UNKNOWN")

    def test_plain_name_is_only_lead(self):
        r=inspect(b"9hdfixture",NAMES,TRAILERS,True)
        self.assertEqual(r["shape"],"UNKNOWN")
        self.assertEqual(r["hd_name_leads"],["9hdfixture"])
        self.assertNotIn("recognized_layout_counts",r)

    def test_demo_never_recognized_as_physical(self):
        z=self.make_zip("text.zip",{**PAIR,"TRUCKS/01.aclog":LOG})
        p=self.save("copied.aclog",LOG)
        r=self.examine(p,archives=[z])
        self.assertEqual(r["loose_candidates"][0]["origin"],"MATCHES_DEMO_MEMBER")
        self.assertNotEqual(r["loose_candidates"][0]["shape"],"READABLE_LOG_LAYOUT_LEAD")

    def test_loose_suffix_required(self):
        with self.assertRaises(ValueError):
            self.examine(self.save("bad.txt",LOG))

    def test_literal_not_transport_command(self):
        r=inspect(b"prefix *608_ fixture",NAMES,TRAILERS,True)
        self.assertEqual(r["literal_host_markers"],["*608_"])
        self.assertEqual(r["shape"],"UNKNOWN")


if __name__=="__main__":
    unittest.main()
