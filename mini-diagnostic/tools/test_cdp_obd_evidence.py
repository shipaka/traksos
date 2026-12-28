import unittest

from cdp_obd_evidence import anchors, audit, decode


class EvidenceTest(unittest.TestCase):
    def test_masks(self):
        self.assertEqual(decode('*608 02 09 00','*01 49 00 50 00 00 00'),
                         ('mask_09_00',['02','04']))
        self.assertEqual(decode('*608 02 01 40','*01 41 40 80 08 00 00')[1],['41','4D'])

    def test_mode09(self):
        ids=b'98276622'.ljust(16,b'\0')+b'LAB'.ljust(16,b'\0')
        r='*01 49 04 02 '+ids.hex(' ')
        self.assertEqual(decode('*608 02 09 04',r)[1],['98276622','LAB'])
        self.assertEqual(anchors()['98276622']['unit'],'DCU')
        self.assertEqual(anchors()['98357584']['unit'],'ECM')
        self.assertEqual(len(anchors()),18)
        with self.assertRaises(ValueError):
            decode('*608 02 09 04',r[:-3])
        self.assertEqual(decode('*608 02 09 06','*01 49 06 01 01 02 03 04')[1],['01020304'])
        name=b'ECM\0-ENGINE'.ljust(20,b'\0').hex(' ')
        self.assertEqual(decode('*608 02 09 0A','*01 49 0A 01 '+name)[1],['ECM -ENGINE'])

    def test_list(self):
        self.assertEqual(decode('*608 01 03','*01 43 02 06 50 C0 01')[1],['P0650','U0001'])
        self.assertEqual(decode('*608 01 07','*01 47 00'),('pending',[]))
        self.assertEqual(decode('*608 01 0A','*FF')[0],'unavailable')
        for r in ['*01 43 01 00 00','*02 43 00','*01 47 00','*01 43 02 06 50','*01 43 00 00']:
            with self.assertRaises(ValueError):
                decode('*608 01 03',r)

    def test_isolation(self):
        mil=('a',0,'*608 02 01 01','*01 41 01 89 06 01 01')
        stored=('a',1,'*608 01 03','*01 43 00')
        self.assertFalse(audit([mil,stored])['summaries'][0]['comparisons'][0]['equal'])
        for boundary in [('a',1,'*608 01 04',''),('b',1,'*608 01 03','*01 43 00')]:
            self.assertFalse(any(s['comparisons'] for s in audit([mil,boundary,stored])['summaries']))
        self.assertEqual(audit([('a',1,'*608 02 09 02','private')])['sessions'],[])

    def test_speed(self):
        self.assertEqual(decode('*608 02 01 0C','*01 41 0C 0C 81'),('rpm',800.25))
        with self.assertRaises(ValueError):
            decode('*608 02 01 0C','*01 41 0D 0C 81')


if __name__=='__main__':
    unittest.main()
