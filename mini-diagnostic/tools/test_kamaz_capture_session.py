import unittest
from kamaz_capture_session import Session, decode_name
from kamaz_j1939_observation import decode_record

def record(t,pgn,raw,sa=0,bus="can0"):
    ident=0x18000000|(pgn<<8)|sa
    if pgn==60928:
        ident|=255<<8
    return dict(timestamp=t,bus=bus,can_id=f"{ident:08X}",data=raw,extended=True)

def find_series(report,spn,sa=0,bus="can0",epoch=0):
    return next(x for x in report["series"] if
                (x["spn"],x["source"],x["bus"],x["epoch"])==(spn,sa,bus,epoch))


class SessionTests(unittest.TestCase):
    def test_graph_statistics_and_invalid_gap(self):
        s=Session(points=2,provenance="synthetic")
        for t,raw in enumerate(("50","64","FF","78")):
            s.feed(record(t,65262,raw+"FF"*7))
        r=s.export()
        v=find_series(r,110)
        self.assertEqual((v["count"],v["valid"],v["min"],v["max"],v["mean"]),(4,3,40,80,60))
        self.assertEqual(v["max_valid_gap_seconds"],2)
        self.assertEqual(v["points"],[[2,None,"unavailable"],[3,80,"valid"]])
        self.assertTrue(v["points_truncated"])
        self.assertFalse(r["vehicle_validated"])

    def test_same_spn_separate_ecu_and_bus(self):
        s=Session()
        for bus,sa,raw in (("can0",0,"50"),("can0",1,"60"),("can1",0,"70")):
            s.feed(record(0,65262,raw+"FF"*7,sa,bus))
        r=s.export()
        self.assertEqual(find_series(r,110)["mean"],40)
        self.assertEqual(find_series(r,110,1)["mean"],56)
        self.assertEqual(find_series(r,110,0,"can1")["mean"],72)

    def test_norm_binding(self):
        s=Session(engine_profile="kamaz_740.10",regime="warm_low_idle",
                  expected_bus="can0",expected_source=0)
        for bus,sa in (("can0",0),("can0",1),("can1",0)):
            s.feed(record(0,65263,"FFFFFF14FFFFFFFF",sa,bus))
        r=s.export()
        self.assertEqual(find_series(r,100)["reference_counts"],{"below_reference":1})
        self.assertEqual(find_series(r,100,1)["reference_counts"],{"no_applicable_spec":1})
        self.assertEqual(find_series(r,100,0,"can1")["reference_counts"],{"no_applicable_spec":1})

    def test_old_call_not_bound(self):
        r=decode_record(record(0,65263,"FFFFFF14FFFFFFFF"),
                        profile="kamaz_740.10",regime="warm_low_idle")
        v=next(x for x in r["values"] if x["spn"]==100)
        self.assertEqual(v["interpretation"]["status"],"no_applicable_spec")

    def test_address_change(self):
        s=Session(engine_profile="kamaz_740.10",regime="warm_low_idle",
                  expected_bus="can0",expected_source=0)
        s.feed(record(0,60928,"0100200000000080"))
        s.feed(record(1,65263,"FFFFFF14FFFFFFFF"))
        s.feed(record(2,60928,"0200200000000080"))
        s.feed(record(3,65263,"FFFFFF32FFFFFFFF"))
        r=s.export()
        self.assertTrue(r["binding_invalidated"])
        self.assertEqual(find_series(r,100,epoch=0)["mean"],80)
        self.assertEqual(find_series(r,100,epoch=1)["reference_counts"],{"no_applicable_spec":1})
        self.assertNotIn("claim",r["sources"][0]["name"])

    def test_name_metadata(self):
        raw=((13<<21)|(3<<32)|(7<<35)|(12<<40)|(6<<49)|(1<<60)|(1<<63)|123).to_bytes(8,"little")
        d=decode_name(raw)
        self.assertEqual(d["manufacturer_code"],13)
        self.assertEqual(d["ecu_instance"],3)
        self.assertEqual(d["function"],12)
        self.assertNotIn("identity_number",d)

    def test_time_reversal_revokes_norm(self):
        s=Session(engine_profile="kamaz_740.10",regime="warm_low_idle",
                  expected_bus="can0",expected_source=0)
        s.feed(record(5,65263,"FFFFFF14FFFFFFFF"))
        s.feed(record(4,65263,"FFFFFF32FFFFFFFF"))
        s.feed(record(6,65263,"FFFFFF14FFFFFFFF"))
        r=s.export()
        self.assertEqual(find_series(r,100)["reference_counts"],{"below_reference":1,"no_applicable_spec":1})
        self.assertEqual(r["counts"]["rejected"],1)

    def test_unknown_data_not_in_export(self):
        s=Session()
        s.feed(record(0,65260,"3132333435363738"))
        r=s.export()
        self.assertEqual(r["counts"]["non_parameter_frames"],1)
        self.assertNotIn("3132333435363738",str(r))
        self.assertEqual(r["series"],[])

    def test_invalid_metadata(self):
        s=Session()
        s.feed(dict(can_id="18FEEE00",data="78"+"FF"*7,extended=True))
        s.feed(record(float("inf"),65262,"78"+"FF"*7))
        s.feed(None)
        self.assertEqual(s.export()["counts"]["rejected"],3)

    def test_invalid_configuration(self):
        with self.assertRaises(ValueError):
            Session(engine_profile="kamaz_740.10",regime="warm_low_idle")
        with self.assertRaises(ValueError):
            Session(points=0)

    def test_single_dtc_event(self):
        s=Session()
        s.feed(record(0,65226,"00006E000503FFFF"))
        event=s.export()["events"][0]
        self.assertEqual(event["kind"],"diagnostic")
        self.assertEqual(event["faults"][0]["spn"],110)
        self.assertTrue(event["complete"])

    def test_age(self):
        s=Session()
        s.feed(record(1,65262,"78"+"FF"*7))
        s.feed(record(3,65260,"3132333435363738"))
        self.assertEqual(find_series(s.export(),110)["last_valid_age_seconds"],2)


if __name__=="__main__":
    unittest.main()
