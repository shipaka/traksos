import unittest
from live_j1939_dm1 import validate_link, decode, FRAME, EFF, RTR, normalized_row

class LiveDm1Tests(unittest.TestCase):
    def link(self):
        return [{"ifname":"can0","flags":["UP"],"linkinfo":{"info_kind":"can","info_data":{"ctrlmode":["LISTEN-ONLY"],"state":"ERROR-ACTIVE","bittiming":{"bitrate":250000}}}}]
    def test_require_listen_only(self):
        self.assertEqual(validate_link(self.link(),"can0"),250000)
        for mode in ([],["LOOPBACK","LISTEN-ONLY"]):
            rows=self.link()
            rows[0]["linkinfo"]["info_data"]["ctrlmode"]=mode
            with self.assertRaises(ValueError):
                validate_link(rows,"can0")
    def test_decode_spn(self):
        raw=FRAME.pack(EFF|0x18FECA00,8,bytes.fromhex("00FF64000102FFFF"))
        result=decode(raw)
        self.assertEqual((result["spn"],result["fmi"],result["occurrence"]),(100,1,2))
    def test_zero_and_unknown(self):
        self.assertEqual(decode(FRAME.pack(EFF|0x18FECA00,8,bytes.fromhex("00FF00000000FFFF")))["status"],"zero_records_in_this_frame")
        self.assertIsNone(decode(FRAME.pack(EFF|0x18FECA00,8,bytes.fromhex("00FFFFFFFFFFFFFF"))))
    def test_legacy_and_filters(self):
        raw=bytes.fromhex("00FF64000182FFFF")
        self.assertIsNone(decode(FRAME.pack(EFF|0x18FECA00|RTR,8,raw)))
        self.assertIsNone(decode(FRAME.pack(EFF|0x18FECB00,8,raw)))
        self.assertIsNone(decode(FRAME.pack(EFF|0x18FECA00,8,raw))["spn"])

    def test_android_row(self):
        raw=FRAME.pack(EFF|0x18FECA00,8,bytes.fromhex("00FF64000102FFFF"))
        self.assertEqual(normalized_row(raw,15),"15 18FECA00 00 FF 64 00 01 02 FF FF")
        self.assertIsNone(normalized_row(FRAME.pack(EFF|0x18FECB00,8,bytes.fromhex("00FF64000102FFFF")),15))
