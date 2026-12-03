import unittest
from autocom_checksum_audit import ALGORITHMS, audit, crc16

class ChecksumAuditTest(unittest.TestCase):
    def test_standard_check_vectors(self):
        expected = {"CRC16_ARC":0xBB3D, "CRC16_MODBUS":0x4B37,
                    "CRC16_CCITT_FALSE":0x29B1, "CRC16_XMODEM":0x31C3,
                    "CRC16_X25":0x906E, "CRC16_KERMIT":0x2189}
        for name, spec in ALGORITHMS.items():
            self.assertEqual(crc16(b"123456789", *spec), expected[name])

    def test_public_observation_no_ascii_match(self):
        r = audit(["*668_0_500_7E0_7E8_000_01C_02_3E_02_00_00_00_00_00_080_1A_87"])
        self.assertEqual(r["matches_per_sample"], [0])
        self.assertEqual(r["common_candidates"], [])
        self.assertFalse(r["checksum_established"])

    def test_synthetic_sum_is_not_proof(self):
        # Artificial sample, not a functional adapter command.
        r = audit(["*668_AA_01_01_F1"])
        self.assertFalse(r["vehicle_io"])
        self.assertFalse(r["checksum_established"])
        self.assertFalse(r["raw_payload_exported"])

    def test_reject_duplicate_and_incomplete(self):
        for samples in ([], ["*668_AA_01_02"]*2, ["*668_AA_1_2"], ["*607"], ["*668_AA_01_02\r"]):
            with self.assertRaises(ValueError):
                audit(samples)

if __name__ == "__main__":
    unittest.main()
