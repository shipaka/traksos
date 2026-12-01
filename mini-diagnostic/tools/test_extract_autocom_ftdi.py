import io
import json
import unittest

from extract_autocom_ftdi import Framer, extract, decode_hex

class AutocomFtdiExtractTest(unittest.TestCase):
    def test_fragmented_interleaved_and_concatenated(self):
        rows = ["1\t0.001\t2a3230\t\n",
                "2\t0.002\t410d\t\n",
                "3\t0.003\t\t2a4344",
                "4\t0.004\t\t502b0d,2a300d"]
        output = io.StringIO()
        result = extract(rows, output)
        frames = [json.loads(row) for row in output.getvalue().splitlines()]
        self.assertEqual([(r["direction"], r["ascii"]) for r in frames],
                         [("TX", "*20A"), ("RX", "*CDP+"), ("RX", "*0")])
        self.assertEqual(frames[0]["start_s"], "0.001")
        self.assertEqual(frames[0]["end_s"], "0.002")
        self.assertFalse(result["ecu_read_verified"])

    def test_invalid_frame_resynchronizes_after_cr(self):
        f = Framer()
        frames = f.feed(b"noise*fake\r*CDP+\r", "0", 1)
        self.assertEqual([x[-1] for x in frames], [b"*CDP+"])
        self.assertEqual(f.issues["invalid_prefix_or_byte"], 1)

    def test_partial_never_emitted(self):
        output = io.StringIO()
        result = extract(["1\t0.1\t\t2a4344"], output)
        self.assertEqual(output.getvalue(), "")
        self.assertEqual(result["counts"]["RX_unfinished_at_capture_end"], 1)

    def test_ambiguous_or_reversed_rows_rejected(self):
        for rows in (["1\t0\t2a\t2a"], ["2\t0\t2a\t", "1\t1\t0d\t"]):
            with self.assertRaises(ValueError):
                extract(rows, io.StringIO())

    def test_colon_and_multi_field_hex(self):
        self.assertEqual(decode_hex("2a:30,0d"), b"*0\r")
        for raw in ("2", "xyz", "2a,"):
            with self.assertRaises(ValueError):
                decode_hex(raw)

if __name__ == "__main__":
    unittest.main()
