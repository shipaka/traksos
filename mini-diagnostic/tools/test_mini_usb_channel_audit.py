import io
import struct
import unittest

from mini_usb_channel_audit import PREP, audit


def stream(*items):
    out = bytearray(struct.pack("<IHHIIII", 0xa1b2c3d4, 2, 4, 0, 0, 65535, 249))
    for dev, incoming, data in items:
        header = bytearray(27)
        header[0], header[19], header[21], header[22] = 27, dev, 129 if incoming else 2, 3
        packet = header + (b"\x01\x60" if incoming else b"") + data
        out.extend(struct.pack("<IIII", 0, 0, len(packet), len(packet)) + packet)
    return io.BytesIO(out)


class UsbAuditTest(unittest.TestCase):
    def test_common_and_addressed(self):
        items = [(1, False, x + b"\r") for x in PREP]
        items += [(1, False, b"*66A_1_250_ABC\r"), (1, True, b"*256\r"),
                  (1, False, b"*608_17_FF_FF\r"), (1, True, b"*87 "), (1, True, b"0\r"),
                  (1, False, b"*608_17_FF_FF\r"), (1, True, b"*87 1\r")]
        self.assertEqual(audit(stream(*items)), {"common preparation": 1,
                         "66A/1/250 open TX": 1, "66A/1/250 S6 list frame": 1})

    def test_other_device_and_close(self):
        counts = audit(stream((1, False, b"*66A_1_500_X\r"), (1, False, b"*608_1A_80\r"),
                              (2, True, b"*! 0x02\r"), (1, True, b"*! 0x02\r"),
                              (1, False, b"*607\r"), (1, False, b"*608_1A_80\r"),
                              (1, True, b"*! 0x02\r")))
        self.assertEqual(counts, {"66A/1/500 open TX": 1, "66A/1/500 identity error 02": 1})

    def test_truncated(self):
        with self.assertRaises(ValueError):
            audit(io.BytesIO(stream((1, False, b"*203\r")).getvalue()[:-1]))
