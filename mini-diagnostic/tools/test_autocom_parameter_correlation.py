import json
import unittest
from autocom_parameter_correlation import Formula, compare


def session(raws, *, delay=1, multiplier=1, bias=0, index=16):
    return [(i*100, i*100+delay, f"*97 {index} {v//256} {v%256}\r".encode(),
             str(v*multiplier+bias)) for i,v in enumerate(raws)]


class ParameterCorrelationTest(unittest.TestCase):
    def review(self, sessions=None, formulas=None, **changes):
        opts=dict(index=16,index_base=10,byte_base=10,payload_length=2,
                  unit="rpm",reference_unit="rpm",tolerance="0.1",max_gap_ms=10,associated=True)
        opts.update(changes)
        r=compare(sessions if sessions is not None else [session([300,400,500,600]),session([700,800,900,1000])],
                  formulas if formulas is not None else [Formula(0,2,"big",False,"1","0")],**opts)
        self.assertFalse(r["scaling_verified"])
        self.assertFalse(r["live_read_allowed"])
        self.assertFalse(r["raw_payload_exported"])
        return r

    def test_exact_and_wrong_endian(self):
        r=self.review(formulas=[Formula(0,2,"big",False,"1","0"),Formula(0,2,"little",False,"1","0")])
        self.assertEqual([x["state"] for x in r["candidates"]],["MATCHING_CANDIDATE","REFERENCE_MISMATCH"])
        self.assertEqual(r["matching_candidates"],1)
        self.assertNotIn("1000",json.dumps(r))

    def test_ambiguity_is_retained(self):
        f=Formula(0,2,"big",False,"1","0")
        self.assertTrue(self.review(formulas=[f,f])["ambiguous"])

    def test_constant_and_duplicate_data(self):
        self.assertEqual(self.review([session([300]*4),session([400]*4)])["candidates"][0]["state"],"INSUFFICIENT_VARIATION")
        s=session([300,400,500,600])
        self.assertEqual(self.review([s,s])["state"],"DUPLICATE_OBSERVATIONS")

    def test_index_and_alignment(self):
        for second,state in [(session([300,400,500,600],index=17),"REPLY_INDEX_OR_LENGTH"),
                             (session([300,400,500,600],delay=11),"TIME_OR_ALIGNMENT")]:
            self.assertEqual(self.review([session([1,2,3,4]),second])["state"],state)

    def test_reserved_value(self):
        self.assertEqual(self.review(formulas=[Formula(0,2,"big",False,"1","0",(400,))])["candidates"][0]["state"],"INVALID_RAW_PRESENT")

    def test_signed_rational_scale(self):
        def signed_session(vals):
            return [(i*100,i*100,b"*97 16 "+str(v//256).encode()+b" "+str(v%256).encode()+b"\r",str((v-65536)//2-40)) for i,v in enumerate(vals)]
        r=self.review([signed_session([65520,65522,65524,65526]),signed_session([65528,65530,65532,65534])],
                      [Formula(0,2,"big",True,"1/2","-40")])
        self.assertEqual(r["matching_candidates"],1)

    def test_policy_and_units(self):
        for changes,state in [({"associated":False},"UNASSOCIATED"),({"reference_unit":"kPa"},"UNIT_MISMATCH"),
                              ({"tolerance":"0"},"INVALID_FORMULA_OR_TOLERANCE"),({"max_gap_ms":-1},"INVALID_POLICY")]:
            self.assertEqual(self.review(**changes)["state"],state)
        self.assertEqual(self.review(formulas=[Formula(0,2,"big",False,"1/0","0")])["state"],"INVALID_FORMULA_OR_TOLERANCE")

    def test_holdout_mismatch(self):
        r=self.review([session([300,400,500,600]),session([700,800,900,1000],bias=2)])
        self.assertEqual(r["candidates"][0]["state"],"REFERENCE_MISMATCH")
        self.assertEqual(r["candidates"][0]["outliers_before_stop"],4)


if __name__=="__main__":
    unittest.main()
