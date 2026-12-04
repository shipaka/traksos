import unittest
from kamaz_capture_session import Session
from kamaz_compare_sessions import compare

def report(raw, provenance="synthetic"):
    s=Session(provenance=provenance)
    s.feed(dict(bus="can0",timestamp=0,can_id="18FEEE00",data=raw+"FF"*7,extended=True))
    return s.export()

class ComparisonTests(unittest.TestCase):
    def compare(self,a,b,**overrides):
        opts=dict(before_key=("can0",0,0),after_key=("can0",0,0),
                  same_vehicle=True,same_ecu=True,same_regime=True)
        opts.update(overrides)
        return compare(a,b,**opts)

    def test_difference(self):
        r=self.compare(report("50"),report("64"))
        v=next(x for x in r["comparisons"] if x["spn"]==110)
        self.assertEqual(v["delta_mean"],20)
        self.assertEqual(v["delta_mean_percent"],50)
        self.assertFalse(r["vehicle_validated"])

    def test_missing_value(self):
        r=self.compare(report("50"),report("FF"))
        v=next(x for x in r["comparisons"] if x["spn"]==110)
        self.assertEqual(v["status"],"insufficient_valid_data")

    def test_zero_baseline(self):
        r=self.compare(report("28"),report("32"))
        v=next(x for x in r["comparisons"] if x["spn"]==110)
        self.assertIsNone(v["delta_mean_percent"])

    def test_explicit_context(self):
        for key in ("same_vehicle","same_ecu","same_regime"):
            with self.assertRaises(ValueError):
                self.compare(report("50"),report("64"),**{key:False})

    def test_provenance(self):
        with self.assertRaises(ValueError):
            self.compare(report("50"),report("64","operator_capture"))

    def test_invalidated_binding(self):
        a=report("50")
        a["binding_invalidated"]=True
        with self.assertRaises(ValueError):
            self.compare(a,report("64"))

    def test_bad_stats(self):
        a=report("50")
        next(x for x in a["series"] if x["spn"]==110)["mean"]=999
        with self.assertRaises(ValueError):
            self.compare(a,report("64"))

if __name__=="__main__":
    unittest.main()
