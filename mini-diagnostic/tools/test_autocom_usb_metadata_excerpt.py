import unittest
from analyze_autocom_usb import MetadataExcerpt, analyze

def rows(frames):
    return [str(i/100)+"\t"+(frame.encode().hex()+"\t" if direction=="TX" else "\t"+frame.encode().hex())
            for i,(direction,frame) in enumerate(frames)]

class MetadataExcerptTest(unittest.TestCase):
    def setUp(self):
        self.frames=[("TX","*20A\r"),("RX","*CDP+\r"),("TX","*200\r"),("RX","*123456789\r"),("TX","*201\r"),("RX","*1622\r")]
    def test_clean_and_private(self):
        e=MetadataExcerpt()
        summary=analyze(rows(self.frames),e.accept)
        self.assertIn("RX *123456789",e.finish(summary))
        self.assertNotIn("123456789",str(summary))
    def test_reject_other_or_duplicate(self):
        for extra in [[("TX","*999\r")],self.frames[:2]]:
            with self.assertRaises(ValueError):
                analyze(rows(self.frames+extra),MetadataExcerpt().accept)
    def test_incomplete(self):
        e=MetadataExcerpt()
        with self.assertRaises(ValueError):
            e.finish(analyze(rows(self.frames[:-1]),e.accept))
    def test_late(self):
        e=MetadataExcerpt()
        records=rows(self.frames)
        records[-1]="5"+records[-1][records[-1].index("\t"):]
        with self.assertRaises(ValueError):
            analyze(records,e.accept)
