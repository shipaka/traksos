import io
import json
import unittest

from extract_autocom_ftdi import Framer, extract, decode_hex, single_device_rows, validate_address, run
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch
import tempfile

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

    def test_binary_chunks_are_preserved_even_if_ascii_framer_rejects_them(self):
        chunks = [("1", "0.001", "TX", "2a3230410d"),
                  ("2", "0.002", "RX", "002109ef2a00"),
                  ("3", "0.003", "RX", "2a393720313020310d"),
                  ("4", "0.004", "RX", "2a4344502b0d")]
        rows = [f"{n}\t{t}\t{h if d == 'TX' else ''}\t{h if d == 'RX' else ''}" for n, t, d, h in chunks]
        candidates, raw = io.StringIO(), io.StringIO()
        report = extract(rows, candidates, raw)
        observed = [json.loads(row) for row in raw.getvalue().splitlines()]
        self.assertEqual([(str(r["packet"]), r["time_s"], r["direction"], r["hex"]) for r in observed], chunks)
        self.assertEqual(1, report["counts"]["RX_non_ascii_chunks"])
        self.assertTrue(report["raw_chunks_preserved"])
        self.assertTrue(report["ascii_frames_are_candidates"])
        self.assertFalse(report["ecu_read_verified"])
        self.assertFalse(report["complete_session_proven"])
        self.assertEqual(["*20A", "*CDP+"], [json.loads(row)["ascii"] for row in candidates.getvalue().splitlines()])

    def test_colon_and_multi_field_hex(self):
        self.assertEqual(decode_hex("2a:30,0d"), b"*0\r")
        for raw in ("2", "xyz", "2a,"):
            with self.assertRaises(ValueError):
                decode_hex(raw)


class UsbDeviceIsolationTest(unittest.TestCase):
    def test_one_address_preserves_existing_payload_rows(self):
        rows = ["1\t4\t1\t0.001\t2a3230410d\t\n",
                "1\t4\t2\t0.002\t\t2a4344502b0d\n"]
        output = io.StringIO()
        result = extract(single_device_rows(rows), output)
        self.assertEqual(result["counts"]["TX_frames"], 1)
        self.assertEqual(result["counts"]["RX_frames"], 1)

    def test_rejects_mixed_missing_and_invalid_addresses(self):
        first = "1\t4\t1\t0.001\t2a\t\n"
        for second in ("1\t5\t2\t0.002\t\t0d\n",
                       "2\t4\t2\t0.002\t\t0d\n",
                       "\t4\t2\t0.002\t\t0d\n",
                       "1\t0\t2\t0.002\t\t0d\n",
                       "1\t4,5\t2\t0.002\t\t0d\n"):
            with self.subTest(second=second):
                with self.assertRaises(ValueError):
                    list(single_device_rows([first, second]))
        with self.assertRaises(ValueError):
            list(single_device_rows([first], (1, 5)))
        with self.assertRaises(ValueError):
            validate_address(65536, 1)

    def test_explicit_filter_and_cleanup_after_mixed_rows(self):
        with tempfile.TemporaryDirectory() as tmp:
            capture = Path(tmp) / "read.pcapng"
            capture.write_bytes(b"synthetic capture")
            out = Path(tmp) / "output"
            args = SimpleNamespace(capture=str(capture), output=str(out),
                                   tshark="tshark", bus=1, device=4)
            def dissect(cmd, **kwargs):
                self.assertIn("usb.bus_id == 1 && usb.device_address == 4", cmd[cmd.index("-Y")+1])
                kwargs["stdout"].write("1\t4\t1\t0.001\t2a3230410d\t\n"
                                       "1\t5\t2\t0.002\t\t2a4344502b0d\n")
            with patch("extract_autocom_ftdi.subprocess.run", side_effect=dissect):
                with self.assertRaises(ValueError):
                    run(args)
            self.assertFalse((out / "private-transcript.jsonl").exists())
            self.assertFalse((out / "private-payload-chunks.jsonl").exists())
            self.assertFalse((out / "summary.json").exists())

    def test_partial_selector_rejected_before_output(self):
        with tempfile.TemporaryDirectory() as tmp:
            capture = Path(tmp) / "read.pcapng"
            capture.write_bytes(b"synthetic capture")
            out = Path(tmp) / "output"
            args = SimpleNamespace(capture=str(capture), output=str(out),
                                   tshark="tshark", bus=1, device=None)
            with self.assertRaises(ValueError):
                run(args)
            self.assertFalse(out.exists())

if __name__ == "__main__":
    unittest.main()
