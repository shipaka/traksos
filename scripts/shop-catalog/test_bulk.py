import unittest
from bulk import erqo, eurosan, marshall


class BulkTests(unittest.TestCase):
    def test_multiple_oe_and_page_boundaries(self):
        page = """Trucks and trailers Steering
ARTICLE   NAME         FITS       OE NUMBERS
M000001   Tie rod      DAF        DAF 001234 DAF 009999
                                  Volvo 20 581 086
M000002   Bolt         Volvo      –
M000003   Bolt         Volvo      Volvo 5010163293-helper
"""
        self.assertEqual(list(marshall(page)), [
            ('M000001', 'Tie rod', None),
            ('M000001', 'Tie rod', ('DAF', '001234')),
            ('M000001', 'Tie rod', ('DAF', '009999')),
            ('M000001', 'Tie rod', ('Volvo', '20581086')),
            ('M000002', 'Bolt', None),
            ('M000003', 'Bolt', None)])
        self.assertEqual(list(marshall(page.replace('Trucks and trailers', 'Passenger cars'))), [])

    def test_scania_index_not_a_product(self):
        page = """Application  Description  Ref.   Erqo No.
   1337361     32     03.12107
   DSC 11 74/75   EN   Cylinder head     1337361    03.12107
                  RU   Головка блока
"""
        fit, comparison = erqo(page, 'source')
        self.assertEqual(fit[6:10], ('DSC 11 74/75', 'ERQO', '03.12107', 'Головка блока'))
        self.assertEqual(comparison, ('Scania','1337361','ERQO','03.12107','comparison','source'))

    def test_eurosan_references_and_model(self):
        page = """Eurosanparts No   Description        Replaces / Oem No    Suitable For
08.010.100593     Engine Mounting    81962100593          MAN
                  Motor Takozu                            TGS-TGX
08.010.100594     Engine Mounting    81962100594          MAN
"""
        rows = list(eurosan(page, 'source'))
        self.assertEqual([r[1] for r in rows if len(r)==11], ['TGX','TGS'])
        self.assertEqual([r[1] for r in rows if len(r)==6], ['81962100593','81962100594'])
        self.assertFalse(any(len(r)==5 for r in rows))


if __name__ == '__main__':
    unittest.main()
