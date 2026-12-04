import unittest
from kamaz_abit_m240_reference import PROFILE, ROWS, GUIDE, lookup
from kamaz_j1939_observation import decode, enrich_m240


class M240ReferenceTests(unittest.TestCase):
    def lookup(self, **kw):
        return lookup(profile=PROFILE, source_bound=True, **kw)

    def test_table_integrity(self):
        self.assertEqual(len(ROWS), 80)
        self.assertEqual(len({r[3] for r in ROWS}), 80)
        self.assertTrue(all(r[4] in GUIDE for r in ROWS))

    def test_crank(self):
        r = self.lookup(spn=190, fmi=8)
        self.assertEqual(r["status"], "documented_candidate")
        self.assertEqual(r["candidates"][0]["pcode"], "P0336")
        self.assertFalse(r["candidates"][0]["vehicle_validated"])

    def test_cam(self):
        r = self.lookup(pcode="p0351")
        self.assertEqual(r["candidates"][0]["spn"], 723)

    def test_ambiguous_network(self):
        r = self.lookup(spn=639, fmi=19)
        self.assertEqual(r["status"], "ambiguous")
        self.assertEqual({x["pcode"] for x in r["candidates"]}, {"U0113", "P0863"})

    def test_disambiguate_network(self):
        self.assertEqual(self.lookup(spn=639,fmi=19,pcode="U0113")["status"], "documented_candidate")

    def test_pcode_collision(self):
        r = self.lookup(pcode="P1230")
        self.assertEqual(r["status"], "ambiguous")
        self.assertEqual(len(r["candidates"]), 3)

    def test_source_conflict(self):
        r = self.lookup(spn=110,fmi=18)
        self.assertEqual(r["status"], "source_conflict")

    def test_unknown_profile(self):
        self.assertEqual(lookup(profile="abit_m240",source_bound=True,pcode="P0336")["status"],"profile_not_bound")
        self.assertEqual(lookup(profile=PROFILE,source_bound=False,pcode="P0336")["status"],"profile_not_bound")

    def test_missing_and_unknown(self):
        self.assertEqual(self.lookup(spn=190)["status"], "insufficient_key")
        self.assertEqual(self.lookup(spn=190,fmi=31)["status"], "unknown")

    def test_source_isolation(self):
        for bus, source in [("can1",0),("can0",3),("can0",0)]:
            r = decode(0x18FECA00|source,bytes.fromhex("0000BE000801FFFF"),extended=True)
            enrich_m240(r,bus=bus,expected_bus="can0",expected_source=0)
            self.assertEqual("oem_reference" in r["faults"][0], bus=="can0" and source==0)

    def test_incomplete(self):
        r = {"source":0,"complete":False,"faults":[{"cm":0,"spn":190,"fmi":8}]}
        enrich_m240(r,bus="can0",expected_bus="can0",expected_source=0)
        self.assertNotIn("oem_reference",r["faults"][0])


if __name__ == "__main__":
    unittest.main()
