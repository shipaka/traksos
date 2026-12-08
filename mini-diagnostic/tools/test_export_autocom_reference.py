import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from export_autocom_reference import iter_records, export_rows, select_address, export_capture

class ExportAutocomReferenceTest(unittest.TestCase):
    def test_fragmented_and_binary_payload_preserved(self):
        rows = ["0.000\t2a:36\t\n","0.001\t35:37:0d,00ff\t\n",
                "0.010\t\t2a:31:0d\n"]
        with tempfile.TemporaryDirectory() as tmp:
            out=Path(tmp)/"ref.jsonl"
            self.assertEqual(export_rows(rows,out,1,3),4)
            items=[json.loads(line) for line in out.read_text().splitlines()]
            self.assertFalse(items[0]["replay_allowed"])
            self.assertEqual([x["hex"] for x in items[1:]],["2A36","35370D","00FF","2A310D"])
            self.assertEqual([x["dir"] for x in items[1:]],["TX","TX","TX","RX"])
            with self.assertRaises(FileExistsError):
                export_rows(rows,out,1,3)
    def test_no_partial_output(self):
        for rows in (["1\t2a\t\n","0\t\t00\n"],
                     ["0\t2a\t\n"],["0\t2a\t00\n"],
                     ["0\t2a\t\n","1\t\tXX\n"]):
            with tempfile.TemporaryDirectory() as tmp:
                out=Path(tmp)/"ref.jsonl"
                with self.assertRaises(ValueError):
                    export_rows(rows,out,1,3)
                self.assertFalse(out.exists())
    def test_time_and_direction(self):
        records=list(iter_records(["0.001\t2A\t\n","0.001\t\t00\n"]))
        self.assertEqual(records[0]["t_s"],"0.001")
        self.assertEqual(records[1]["dir"],"RX")


class ReferenceSelectionTest(unittest.TestCase):
    def test_explicit_and_auto_are_exclusive(self):
        for auto, bus, device in [(True, 1, None), (True, None, 3),
                                  (False, 1, None), (False, None, 3),
                                  (False, None, None), (False, 1, 0)]:
            with self.subTest(auto=auto, bus=bus, device=device):
                with self.assertRaises(ValueError):
                    select_address("tshark", Path("read.pcapng"), auto, bus, device)

    def test_unique_candidate_and_no_fallback(self):
        with patch("export_autocom_reference.discover_address", return_value=(2, 4)):
            self.assertEqual(select_address("tshark", Path("read.pcapng"), True, None, None),
                             (2, 4, "descriptor_candidate"))
        with patch("export_autocom_reference.discover_address", side_effect=ValueError("ambiguous")):
            with self.assertRaises(ValueError):
                select_address("tshark", Path("read.pcapng"), True, None, None)
        self.assertEqual(select_address("tshark", Path("read.pcapng"), False, 1, 3),
                         (1, 3, "operator_selected"))

    def test_source_digest_and_selection_metadata(self):
        import hashlib
        with tempfile.TemporaryDirectory() as tmp:
            capture = Path(tmp) / "read.pcapng"
            capture.write_bytes(b"synthetic capture")
            out = Path(tmp) / "ref.jsonl"
            def dissect(*args, **kwargs):
                kwargs["stdout"].write(b"0.0\t2A\t\n0.1\t\t00\n")
            with patch("export_autocom_reference.subprocess.run", side_effect=dissect):
                self.assertEqual(export_capture("tshark", capture, out, bus=1, device=3), 2)
            meta = json.loads(out.read_text().splitlines()[0])
            self.assertEqual(meta["capture_sha256"], hashlib.sha256(capture.read_bytes()).hexdigest())
            self.assertEqual(meta["selection"], "operator_selected")
            self.assertFalse(meta["verified_ecu"])

    def test_changed_capture_never_exports(self):
        with tempfile.TemporaryDirectory() as tmp:
            capture = Path(tmp) / "read.pcapng"
            capture.write_bytes(b"before")
            out = Path(tmp) / "ref.jsonl"
            def dissect(*args, **kwargs):
                capture.write_bytes(b"after")
                kwargs["stdout"].write(b"0.0\t2A\t\n0.1\t\t00\n")
            with patch("export_autocom_reference.subprocess.run", side_effect=dissect):
                with self.assertRaisesRegex(ValueError, "changed"):
                    export_capture("tshark", capture, out, bus=1, device=3)
            self.assertFalse(out.exists())

if __name__=="__main__":
    unittest.main()
