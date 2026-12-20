import unittest
from autocom_clear_dispatch_audit import classify,row_role


class DispatchAuditTest(unittest.TestCase):
    def test_separate_group_boundaries_and_body(self):
        self.assertEqual(row_role("E Sfixture payload"),("E_PRE",None))
        self.assertEqual(row_role("e Efixture payload"),("E_POST",None))
        self.assertEqual(row_role("R Sfixture payload"),("R_PRE",None))
        self.assertEqual(row_role("R Efixture payload"),("R_POST",None))
        self.assertEqual(row_role("R body fixture"),("R_BODY",None))
        self.assertEqual(row_role("E body fixture"),("E_BODY","OTHER_SELECTOR"))

    def test_boundary_only_is_not_erase_body(self):
        r=classify(["E Sfixture x","E Efixture x","R body x"])
        self.assertFalse(r["structural_erase_body_present"])
        self.assertIsNone(r["first_selected_erase_selector"])
        self.assertFalse(r["live_authorization"])

    def test_p73_is_exact_second_token_of_first_body(self):
        r=classify(["E Sfixture x","  e  P73  x","E body fixture"])
        self.assertEqual(r["first_selected_erase_selector"],"P73")
        self.assertTrue(r["mixed_erase_selectors"])
        self.assertEqual(row_role("E P73other x"),("E_BODY","OTHER_SELECTOR"))
        self.assertFalse(r["clear_rows_authorized"])

    def test_invalid_is_not_body(self):
        for row in (None,"E","E\tP73","R\nbody","E P73\x00","é E"):
            self.assertEqual(row_role(row),("MALFORMED",None))
        self.assertEqual(row_role("A body x"),("OTHER",None))

    def test_no_raw_output(self):
        r=classify(["E body private-fixture"])
        self.assertNotIn("private-fixture",str(r))
        self.assertTrue(r["structural_erase_body_present"])
        self.assertFalse(r["live_authorization"])


if __name__=="__main__":
    unittest.main()
