import unittest
from series import families, grid, erqo, vtp


class SeriesTests(unittest.TestCase):
    def test_only_explicit_models(self):
        self.assertEqual(families('act','OM 501 LA'), ('Mercedes-Benz', []))
        self.assertEqual(families('act','Actros 1 950 / Axor 374')[1], ['ACTROS','AXOR'])
        self.assertEqual(families('e23','TGX except TGA')[1], [])
        self.assertEqual(families('fml','M/F 90, L/M/F 2000')[1],
                         ['F2000','F90','L2000','M2000','M90'])
        self.assertEqual(families('alp5','3/4 series')[1], ['4 (94-164)','3 (93-143)'])

    def test_compared_ref_not_oe(self):
        page = """Application    Description             Details     Ref.            Erqo No.
Actros 1       EN    Bushing            D 40       000 323 7985    02.13190
Axor           DE    Buchse

OM 501         EN    Cover                         541 011 0107    02.11186
"""
        rows = list(erqo('act',page,'source'))
        self.assertEqual([r[1] for r in rows if len(r)==11],['ACTROS','AXOR'])
        self.assertIn(('Mercedes-Benz','000 323 7985','ERQO','02.13190','comparison','source'),rows)
        self.assertFalse(any(len(r)==5 for r in rows))

    def test_column_isolation(self):
        page = """          Premium             Magnum
Oem No.             Oem No.
5010525313          5010525431
Description.        Description.
Brake Bracket       Cable
"""
        rows = list(grid('alp6',page,'source'))
        self.assertEqual([(r[1],r[8]) for r in rows if len(r)==11],
                         [('PREMIUM','5010525313'),('MAGNUM','5010525431')])

    def test_year_boundary_and_variants(self):
        page = """VTP Volvo Catalogue
    203152                 Alternatives; 203152OE
 420799
 Fuel Filter
 FH12:1994>Dec01 FM7:Jan99>Dec01 FH13:Jan06>Dec05
 Suffix Key"""
        rows = list(vtp('vtp',page,'source'))
        self.assertEqual([(r[1],r[4]) for r in rows if len(r)==11],
                         [('FH12','01/94 → 12/01'),('FM7','01/99 → 12/01')])
        self.assertFalse(any('203152OE' in r for r in rows))


if __name__ == '__main__':
    unittest.main()
