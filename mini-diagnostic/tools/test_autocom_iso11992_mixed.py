import unittest
from autocom_iso11992_mixed import review

ID = 0x1CCE1234
AE = 0x56

def frame(t, raw, ident=ID, extended=True):
    return (t, ident, extended, bytes.fromhex(raw))

class MixedAddressTest(unittest.TestCase):
    def check(self, frames, ident=ID, ae=AE, gap=1000):
        r = review(frames, ident, ae, gap)
        self.assertFalse(r["route_verified"])
        self.assertFalse(r["live_read_allowed"])
        self.assertFalse(r["ecu_read_verified"])
        return r

    def test_single(self):
        r = self.check([frame(0,"560362F001")])
        self.assertEqual((r["state"],r["sid"],r["pdu_bytes"]),("PDU_CANDIDATE",0x62,3))

    def test_multi(self):
        f = [frame(0,"56100962F1974142"),frame(1,"562143444546")]
        self.assertEqual(self.check(f)["pdu_bytes"],9)
        self.assertEqual(self.check(f[:1])["state"],"INCOMPLETE")

    def test_address_extension_is_not_pci(self):
        self.assertEqual(self.check([frame(0,"570362F001")])["state"],"AE_MISMATCH")
        f=[frame(0,"56100962F1974142"),frame(1,"572143444546")]
        self.assertEqual(self.check(f)["state"],"AE_MISMATCH")

    def test_wrong_addressing_mode(self):
        for ident in (0x18CE1234,0x1CCD1234,0x1CDA1234):
            self.assertEqual(self.check([frame(0,"560362F001",ident)],ident)["state"],"UNSUPPORTED_PHYSICAL_ID")
        self.assertEqual(self.check([frame(0,"560362F001",extended=False)])["state"],"ADDRESS_MISMATCH")

    def test_bad_sequence_and_gap(self):
        first=frame(0,"56100962F1974142")
        self.assertEqual(self.check([first,frame(1,"562243444546")])["state"],"SEQUENCE_OR_LENGTH")
        self.assertEqual(self.check([first,frame(1001,"562143444546")])["state"],"TIME_OR_GAP")
        self.assertEqual(self.check([first,frame(1,"562143444546",ID+1)])["state"],"ADDRESS_MISMATCH")

    def test_extra_and_short(self):
        self.assertEqual(self.check([frame(0,"560762F001")])["state"],"INVALID_SINGLE_FRAME")
        self.assertEqual(self.check([frame(0,"56100962F1974142"),frame(1,"562143")])["state"],"SEQUENCE_OR_LENGTH")
        self.assertEqual(self.check([frame(0,"560362F001"),frame(1,"562143")])["state"],"INVALID_SINGLE_FRAME")

if __name__=="__main__":
    unittest.main()
