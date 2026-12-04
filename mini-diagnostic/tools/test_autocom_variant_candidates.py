import unittest
from autocom_variant_candidates import match_profiles

BASE = {"F187":"4142", "F18A":"4344", "F191":"3031", "F188":"5357", "F189":"3031"}

class VariantCandidatesTest(unittest.TestCase):
    def match(self, obs, profiles, consistent=True):
        r = match_profiles(obs, profiles, consistent=consistent)
        self.assertFalse(r["identity_verified"])
        self.assertFalse(r["live_read_allowed"])
        return r["state"]

    def test_exact_and_sw_change(self):
        other = dict(BASE,F189="3032")
        self.assertEqual(self.match(BASE,[BASE,other]),"SINGLE_EXACT_CANDIDATE")
        self.assertEqual(self.match(dict(BASE,F189="3033"),[BASE,other]),"NO_MATCH")

    def test_missing_and_namespace(self):
        obs = dict(BASE)
        del obs["F191"]
        obs["F192"]="3031"
        self.assertEqual(self.match(obs,[BASE]),"MORE_IDENTITY_FIELDS_NEEDED")

    def test_exact_does_not_hide_unresolved(self):
        other = dict(BASE,F193="41")
        self.assertEqual(self.match(BASE,[BASE,other]),"EXACT_WITH_UNRESOLVED_ALTERNATIVES")
        self.assertEqual(self.match(other,[BASE,other]),"MULTIPLE_EXACT_CANDIDATES")

    def test_conflict_and_invalid(self):
        self.assertEqual(self.match(BASE,[BASE],False),"INCONSISTENT_OR_UNCORRELATED")
        self.assertEqual(self.match(dict(BASE,F189="zz"),[BASE]),"INVALID_INPUT")
        self.assertEqual(self.match(BASE,[dict(BASE,F189="")]),"INVALID_PROFILE")

    def test_profiles_need_distinct_version_and_number(self):
        partial = dict(BASE)
        del partial["F188"]
        self.assertEqual(self.match(BASE,[partial]),"INSUFFICIENT_PROFILE_CRITERIA")
        self.assertEqual(self.match(BASE,[BASE,BASE]),"DUPLICATE_PROFILE_CRITERIA")

    def test_raw_padding_not_normalized(self):
        self.assertEqual(self.match(dict(BASE,F187="414200"),[BASE]),"NO_MATCH")

if __name__ == "__main__":
    unittest.main()
