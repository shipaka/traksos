import unittest
from kamaz_j1939_bam import BamAssembler
from kamaz_j1939_dtc import decode_dm_payload, describe_dtc, decode_dtc, FMI
from kamaz_j1939_observation import decode

BODY = bytes.fromhex("10FF6E00000364000101")
ANNOUNCE = bytes.fromhex("200A0002FFCAFE00")
PACKET1 = bytes([1]) + BODY[:7]
PACKET2 = bytes([2]) + BODY[7:] + bytes([255])*4


class BamTests(unittest.TestCase):
    def setUp(self):
        self.a = BamAssembler()

    def feed(self, data, t, source=0, bus="can0", cm=False, dest=255):
        return self.a.feed((0x1CEC0000 if cm else 0x1CEB0000)|(dest<<8)|source,
                           data, bus=bus, timestamp=t, extended=True)

    def test_two_codes(self):
        self.assertEqual(self.feed(ANNOUNCE, 0, cm=True), [])
        self.assertEqual(self.feed(PACKET1, .05), [])
        r, = self.feed(PACKET2, .1)
        self.assertTrue(r["complete"])
        self.assertEqual([x["spn"] for x in r["faults"]], [110, 100])
        self.assertEqual(r["lamps"]["red_stop"]["status"], "on")
        self.assertEqual(r["raw"], BODY.hex())
        self.assertFalse(r["faults"][0]["oem_confirmed"])

    def test_two_sources(self):
        for sa in (0, 3):
            self.feed(ANNOUNCE, 0, source=sa, cm=True)
        for sa in (3, 0):
            self.feed(PACKET1, .05, source=sa)
        for sa in (0, 3):
            r, = self.feed(PACKET2, .1, source=sa)
            self.assertEqual(r["source"], sa)

    def test_bus_isolation(self):
        self.feed(ANNOUNCE, 0, cm=True)
        self.assertEqual(self.feed(PACKET1, .05, bus="can1")[0]["transport_state"], "orphan_packet")
        self.feed(PACKET1, .05)
        self.assertTrue(self.feed(PACKET2, .1)[0]["complete"])

    def test_missing_and_duplicate(self):
        self.feed(ANNOUNCE, 0, cm=True)
        self.assertEqual(self.feed(PACKET2, .05)[0]["transport_state"], "sequence_error")
        self.assertEqual(self.feed(PACKET1, .1)[0]["transport_state"], "orphan_packet")
        self.feed(ANNOUNCE, .15, cm=True)
        self.feed(PACKET1, .2)
        self.assertEqual(self.feed(PACKET1, .25)[0]["transport_state"], "sequence_error")

    def test_timeout_and_eof(self):
        self.feed(ANNOUNCE, 0, cm=True)
        self.feed(PACKET1, .05)
        states = [r["transport_state"] for r in self.feed(PACKET2, 1)]
        self.assertEqual(states, ["timeout", "orphan_packet"])
        self.feed(ANNOUNCE, 1.1, cm=True)
        self.assertEqual(self.a.finish()[0]["transport_state"], "incomplete_at_eof")
        self.assertEqual(self.a.finish(), [])

    def test_reversal_and_restart(self):
        self.feed(ANNOUNCE, .1, cm=True)
        self.feed(PACKET1, .2)
        states = [r["transport_state"] for r in self.feed(PACKET2, .15)]
        self.assertEqual(states, ["time_reversal", "invalid_timestamp"])
        self.feed(ANNOUNCE, .3, cm=True)
        self.assertEqual(self.feed(ANNOUNCE, .4, cm=True)[0]["transport_state"], "superseded")

    def test_invalid_length(self):
        invalid = bytes.fromhex("200A0003FFCAFE00")
        self.assertEqual(self.feed(invalid, 0, cm=True)[0]["transport_state"], "invalid_announcement")

    def test_padding(self):
        self.feed(ANNOUNCE, 0, cm=True)
        self.feed(PACKET1, .05)
        self.assertEqual(self.feed(PACKET2[:-1]+b"\x00", .1)[0]["transport_state"], "invalid_padding")

    def test_directed_not_assembled(self):
        self.feed(ANNOUNCE, 0, cm=True, dest=249)
        self.assertEqual(self.feed(PACKET1, .05, dest=249), [])
        self.assertEqual(self.a.finish(), [])

    def test_malformed_dm(self):
        with self.assertRaises(ValueError):
            decode_dm_payload(65226, bytes(9))
        with self.assertRaises(ValueError):
            decode_dm_payload(65226, b"\xff"*6)

    def test_empty_vs_unavailable(self):
        good = decode(0x18FECA00, bytes.fromhex("000000000000FFFF"), extended=True)
        self.assertEqual(good["state"], "no_codes_reported")
        self.assertEqual(good["faults"], [])
        bad = decode(0x18FECA00, bytes.fromhex("FFFFFFFFFFFFFFFF"), extended=True)
        self.assertFalse(bad["complete"])
        self.assertNotIn("faults", bad)

    def test_fmi_distinctions(self):
        low = describe_dtc(decode_dtc(bytes.fromhex("64000101")))
        volts = describe_dtc(decode_dtc(bytes.fromhex("64000401")))
        self.assertEqual(low["category"], "physical_low")
        self.assertEqual(volts["category"], "electrical")
        self.assertNotEqual(low["checks"], volts["checks"])
        self.assertEqual(len(FMI), 23)

    def test_legacy_and_unknown(self):
        old = describe_dtc(decode_dtc(bytes.fromhex("64000481")))
        self.assertIsNone(old["spn"])
        unknown = describe_dtc(decode_dtc(bytes.fromhex("FFFF9F7F")))
        self.assertIsNone(unknown["component"])
        self.assertIsNone(unknown["occurrence_count"])

    def test_dm2_distinct(self):
        r = decode_dm_payload(65227, BODY)
        self.assertEqual(r["diagnostic_message"], "DM2")
        self.assertEqual(len(r["faults"]), 2)


if __name__ == "__main__":
    unittest.main()
