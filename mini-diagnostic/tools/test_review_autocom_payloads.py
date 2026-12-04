import json
import unittest

from review_autocom_payloads import index

def rows(*chunks):
    return [json.dumps({"direction": d, "time_s": str(i), "packet": i,
                        "hex": data.hex()})
            for i, (d, data) in enumerate(chunks, 1)]

class AutocomPayloadReviewTest(unittest.TestCase):
    def test_fragmented_metadata_and_unknown_binary(self):
        result = index(rows(("TX", b"*20"), ("TX", b"A\r"),
                            ("RX", b"*CD"), ("RX", b"P+\r"),
                            ("TX", b"*unknown\r"), ("RX", b"\x00\xef\r")))
        self.assertEqual(result["counts"], {"METADATA_SHAPE_CANDIDATE": 1,
                                             "UNKNOWN_EXCHANGE": 1})
        first, second = result["entries"]
        self.assertEqual(first["metadata_key"], "DEVICE")
        self.assertEqual(first["rx"]["chunks"], 2)
        self.assertEqual(first["observed_gap_s"], "1")
        self.assertTrue(second["rx"]["binary"])
        self.assertFalse(result["ecu_read_verified"])

    def test_serial_value_not_in_index_and_extra_bytes_not_accepted(self):
        result = index(rows(("TX", b"*200\r"), ("RX", b"*1 12345678\r"),
                            ("TX", b"*201\r"), ("RX", b"*1234\rextra")))
        self.assertEqual(result["counts"], {"METADATA_SHAPE_CANDIDATE": 1,
                                             "UNEXPECTED_METADATA_REPLY": 1})
        self.assertNotIn("12345678", json.dumps(result))
        self.assertFalse(result["raw_bytes_in_index"])

    def test_unmatched_and_invalid_voltage(self):
        result = index(rows(("RX", b"\x01"), ("TX", b"*203\r"),
                            ("RX", b"*1 9999\r"), ("TX", b"*20A\r")))
        self.assertEqual(result["counts"], {"UNSOLICITED_RX": 1,
                                             "UNEXPECTED_METADATA_REPLY": 1,
                                             "NO_OBSERVED_RX": 1})

    def test_order_and_schema_rejected(self):
        valid = rows(("TX", b"a"), ("RX", b"b"))
        for bad in ([], valid[::-1], [valid[0], valid[0]],
                    ['{"direction":"TX"}'],
                    [valid[0].replace('"hex": "61"', '"hex": "xyz"')]):
            with self.assertRaises(ValueError):
                index(bad)

if __name__ == "__main__":
    unittest.main()
