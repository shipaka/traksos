import io
import struct
import unittest

from actros_cdp_review import CONFIG, USB, chunks, decode, review

HEADER = struct.pack("<IHHIIII", 0xa1b2c3d4, 2, 4, 0, 0, 65535, 249)


def packet(ep, data, kind=3, device=5):
    body = USB.pack(27, 0, 0, 0, ep >> 7, 1, device, ep, kind, len(data)) + data
    return struct.pack("<IIII", 1, 0, len(body), len(body)) + body


def capture():
    descriptor = bytes.fromhex("12010002000000080304dad6000601020301")
    return HEADER + packet(128, descriptor, 2) + packet(128, CONFIG, 2)


class ActrosReview(unittest.TestCase):
    def test_multiframe_ftdi_and_status_only(self):
        message = b"*1 " + b"2 " * 34 + b"3"
        status = bytes([17, 96])
        data = (capture() + packet(2, b"*20") + packet(2, b"A\r")
                + packet(129, status) + packet(129, status + message[:62] + status + message[62:])
                + packet(129, status + b"\r"))
        row = review(chunks(io.BytesIO(data)))["exchanges"][0]
        self.assertEqual(row["request"], "*20A")
        self.assertEqual(row["reply"], message.decode())

    def test_reenumeration_cannot_join_responses(self):
        data = capture() + packet(2, b"*203\r") + capture()[24:] + packet(129, b"xx*0 1234\r")
        with self.assertRaises(ValueError):
            review(chunks(io.BytesIO(data)))

    def test_reject_incomplete(self):
        for data in (HEADER, capture()[:-1], capture() + packet(2, b"*203\r"),
                     capture() + packet(2, b"*203"), capture() + packet(129, b"x")):
            with self.assertRaises(ValueError):
                review(chunks(io.BytesIO(data)))

    def test_no_response_is_not_empty(self):
        q = "*608_84_BA_F2_18_02_FF_FF"
        self.assertEqual(decode(q, "*!")["result"], "adapter_error")
        self.assertEqual(decode(q, "*88 0")["records"], [])
        self.assertNotIn("records", decode(q, "*88 2 64 68 101"))
        self.assertEqual(decode(q, "*88 1 64 68 101")["records"], [{"hex":"4044","status":101}])
        self.assertEqual(decode(q, "*127 24 33")["nrc"], 33)

    def test_header_and_echo(self):
        q = "*608_83_AB_F2_22_01_02"
        self.assertEqual(decode(q, "*98 1 2 3")["target"], "AB")
        self.assertNotIn("identifier", decode(q, "*98 1 3 3"))
        for bad in (q.replace("83","82"), q.replace("F2","FF"), q.replace("AB","ZZ")):
            self.assertEqual(decode(bad, "*!")["result"], "invalid_header")

    def test_special_format_is_tentative(self):
        q = "*609_114_3_81_A8_F2_A1"
        self.assertEqual(decode(q, "*6 225 2 4 0 0")["candidates"], ["0204"])
        self.assertNotIn("candidates", decode(q, "*7 225 2 4 0 0"))
        self.assertNotIn("candidates", decode(q, "*6 225 256 4 0 0"))

    def test_ack_only_and_control_read(self):
        pair = (b"*609_114_3_81_A4_F2_A1\r", b"*6 225 43 40 66 0\r")
        data = capture()
        for tx, rx in [pair, (b"*608_81_A4_F2_14\r", b"*84\r"), pair]:
            data += packet(2, tx) + packet(129, b"xx" + rx)
        report = review(chunks(io.BytesIO(data)))
        self.assertEqual(report["results"]["clear_ack_only"], 1)
        self.assertTrue(report["sessions"][0]["first_reread_unchanged"])
        self.assertFalse(report["sessions"][0]["close_seen"])


if __name__ == "__main__":
    unittest.main()
