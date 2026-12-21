import tempfile
import unittest
from pathlib import Path

from autocom_firmware_relay_audit import RELAY_TEXT, SOURCE_TEXT, analyze, load_ihex


def record(address, kind, payload=b""):
    body = bytes([len(payload)]) + address.to_bytes(2, "big") + bytes([kind]) + payload
    return ":" + (body + bytes([-sum(body) & 0xFF])).hex().upper()


class FirmwareRelayAuditTest(unittest.TestCase):
    def test_structural_evidence_is_separate_from_dataflow(self):
        base = 0x080C0000
        image = bytearray(b"\xFF" * 0x900)
        image[:8] = (0x20010000).to_bytes(4, "little") + (base + 0x101).to_bytes(4, "little")
        before = (b"\x07\x2d\x0a\x2d\x10\x2f\x10\x2e" +
                  (0x40020000).to_bytes(4, "little") +
                  (0x40021400).to_bytes(4, "little") +
                  (0x40013000).to_bytes(4, "little"))
        image[0x180:0x180 + len(before)] = before
        image[0x300:0x300 + len(RELAY_TEXT)] = RELAY_TEXT
        image[0x500:0x500 + len(SOURCE_TEXT)] = SOURCE_TEXT
        image[0x600:0x600 + 14] = b"SAE J1939-21\0"
        image[0x620:0x620 + 14] = b"CAN: 500kbit\0"
        image[0x640:0x640 + 21] = b"ISO 14230-4 (KW2000)"
        result = analyze({base + i: value for i, value in enumerate(image)}, "x")
        self.assertTrue(result["relay_debug_signature"])
        self.assertTrue(all(result["nearby_thumb_comparisons"].values()))
        self.assertTrue(all(result["nearby_gpio_literals"].values()))
        self.assertFalse(result["command_to_relay_dataflow_verified"])
        self.assertFalse(result["pin_mapping_verified"])
        self.assertFalse(result["safe_to_flash"])
        self.assertFalse(result["live_use"])

    def test_minimal_intel_hex_loads(self):
        lines = [record(0, 4, b"\x08\x0c"), record(0, 0, b"1234"), record(0, 1)]
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "image.hex"
            path.write_text("\n".join(lines) + "\n", encoding="ascii")
            memory = load_ihex(path)
        self.assertEqual(bytes(memory[0x080C0000 + i] for i in range(4)), b"1234")

    def test_bad_checksum_rejected(self):
        with tempfile.TemporaryDirectory() as directory:
            path = Path(directory) / "bad.hex"
            path.write_text(":040000003132333400\n:00000001FF\n", encoding="ascii")
            with self.assertRaises(ValueError):
                load_ihex(path)

    def test_missing_relay_signature_rejected(self):
        with self.assertRaises(ValueError):
            analyze({0x080C0000 + i: 0 for i in range(64)})


if __name__ == "__main__":
    unittest.main()
