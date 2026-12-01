import copy
import unittest
from review_display_proposals import validate,batch_flags,strict_object,encoded_row

HEAD="a"*40
BASE={"schema":1,"kind":"DISPLAY_REFERENCE_PROPOSAL","publication":"REVIEW_ONLY",
      "baseCommit":HEAD,"group":{"edition":"VIE_101","target":"vie-tebs","code":"999/99","status":"NOT_FOUND"},
      "reviewRevision":1,"reviewEvidence":"Synthetic example",
      "candidate":{"component":"Test component","condition":"Test condition","sourceUrl":"https://example.org/manual",
                   "document":"Synthetic","locator":"Table 1"}}

class ProposalReviewTest(unittest.TestCase):
    def test_strict_scope(self):
        self.assertEqual(validate(BASE,HEAD),BASE)
        for key,value in (("baseCommit","b"*40),("publication","PUBLISH"),("reviewRevision",True),("schema",True)):
            with self.assertRaises(ValueError):
                validate(dict(BASE,**{key:value}),HEAD)
        with self.assertRaises(ValueError):
            strict_object([("key",1),("key",2)])
        self.assertEqual(len(encoded_row(BASE).split("\t")),5)

    def test_duplicate_and_conflict_by_lookup_key(self):
        other=copy.deepcopy(BASE)
        other["group"]["target"]="vie-tebs-subsystem"
        self.assertEqual(batch_flags([BASE,other]),{0:"BATCH_DUPLICATE",1:"BATCH_DUPLICATE"})
        other["candidate"]["condition"]="Different"
        self.assertEqual(batch_flags([BASE,other]),{0:"BATCH_CONFLICT",1:"BATCH_CONFLICT"})
        other["group"]["edition"]="WABCO_E"
        self.assertEqual(batch_flags([BASE,other]),{})

    def test_bad_code_or_source(self):
        for code in ("12345678901234567","abc","999/99\n"):
            p=copy.deepcopy(BASE);p["group"]["code"]=code
            with self.assertRaises(ValueError):validate(p,HEAD)
        p=copy.deepcopy(BASE);p["candidate"]["sourceUrl"]="https://a:b@example.org"
        with self.assertRaises(ValueError):validate(p,HEAD)
