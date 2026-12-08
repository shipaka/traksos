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

if __name__=="__main__":
    unittest.main()
