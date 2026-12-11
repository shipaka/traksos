"""Reproduce the review-only index from a local manufacturer PDF and Mini archive."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys
import unittest

HERE = Path(__file__).resolve().parent
MINI = HERE.parents[2] / "mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/ReeferAlarmReference.kt"
PDF_SHA = "9cecdbf98bb91d0a9db9cf1c5e26f6356cd7b006c3d757a1ca73401331a87083"
SCOPES = {"advance": range(7, 11), "apx": range(14, 16)}
GROUPS = {
    "Driver Alarms": "driver", "Shutdown Alarms": "shutdown",
    "Startup / Engine Alarms": "startup-engine",
    "Warning / Status Alarms": "warning-status",
    "Electrical Alarms": "electrical", "Pretrip Alarms": "pretrip",
}
ROW = re.compile(r"^\s*(\d{5})(\*)? +(.+?)\s{2,}(\S.*)$")

def index(pdf):
    pdf = Path(pdf)
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != PDF_SHA:
        raise ValueError("Source edition/bytes mismatch; review the PDF before updating")
    pages = subprocess.check_output(["pdftotext", "-layout", str(pdf), "-"], text=True).split("\f")
    if len(pages) != 35 or not all(word in pages[n - 1] for n, word in
                                   ((7, "Advance Alarms"), (14, "APX Alarms"), (29, "Aspen Alarms"))):
        raise ValueError("Page/controller boundaries changed")
    archive = MINI.read_text(encoding="utf-8")
    rows, labels, source_only = [], {}, {}
    for family, scope in SCOPES.items():
        raw = archive.split(f"private val {family} = mapOf(", 1)[1].split("\n    )", 1)[0]
        codes = re.findall(r'^\s*"(\d{5})" to ', raw, re.M)
        assert len(set(codes)) == len(codes)
        observed = set()
        group = None
        for n in scope:
            for line in pages[n - 1].splitlines():
                if line.strip() in GROUPS:
                    group = GROUPS[line.strip()]
                match = ROW.match(line)
                if not match:
                    continue
                code, mark, label, _ = match.groups()
                assert group and code not in observed, (family, n, code)
                observed.add(code)
                labels[(family, code)] = " ".join(label.casefold().split())
                if code in codes:
                    rows.append({"controller": family, "display": code, "node": group,
                                 "printed": n - 4, "pdfPage": n, "printMarker": mark or None})
        assert set(codes) <= observed, (family, set(codes) - observed)
        source_only[family] = len(observed - set(codes))
    lookup = {(row["controller"], row["display"]) for row in rows}
    shared = sorted(code for family, code in lookup if family == "advance" and ("apx", code) in lookup)
    excluded = {}
    for family, scope in {"advance": range(11, 14), "apx": range(16, 29),
                          "aspen-apu": range(29, 33)}.items():
        codes = [m.group(1) for n in scope for line in pages[n - 1].splitlines()
                 if (m := ROW.match(line))]
        excluded[family] = {"pdfPages": [scope.start, scope.stop - 1],
                            "sourceRows": len(codes), "uniqueDisplays": len(set(codes))}
    return {
        "status": "review-only", "runtime": False, "source": {
            "id": "Carrier 62-12130 Rev D, May 2024",
            "url": "https://locator.ttdealers.carrier.com/upload/62-12130_D.pdf",
            "sha256": PDF_SHA,
        },
        "rows": sorted(rows, key=lambda row: (row["controller"], row["display"])),
        "sharedDisplayCodes": shared,
        "sharedWithDifferentPrintedLabels": [
            code for code in shared if labels[("advance", code)] != labels[("apx", code)]
        ],
        "sourceOnlyCountsWithinSelectedPages": source_only,
        "otherSourcePagesNotIndexed": excluded,
        "heldSourceOnly": [{"controller": "apx", "display": "14005", "printed": 20,
                            "pdfPage": 24, "reason": "two-different-compartments"}],
    }

if __name__ == "__main__":
    pdf = Path(sys.argv[1])
    expected = index(pdf)
    if "--generate" in sys.argv:
        rows = expected.pop("rows")
        header = json.dumps(expected, ensure_ascii=False, indent=2)[:-2]
        print(header + ',\n  "rows": [\n' + ",\n".join(
            "    " + json.dumps(row, ensure_ascii=False) for row in rows
        ) + "\n  ]\n}")
        sys.exit(0)

    class ReviewOnly(unittest.TestCase):
        def test_exact_snapshot(self):
            self.assertEqual(expected, json.loads((HERE / "index.json").read_text()))

        def test_coverage_and_no_aspen(self):
            self.assertEqual(Counter(r["controller"] for r in expected["rows"]),
                             {"advance": 127, "apx": 54})
            for row in expected["rows"]:
                self.assertIn(row["pdfPage"], SCOPES[row["controller"]])
                self.assertEqual(row["printed"], row["pdfPage"] - 4)
                self.assertRegex(row["display"], r"^\d{5}$")

        def test_one_display_can_be_two_controller_specific_rows(self):
            self.assertIn("00068", expected["sharedWithDifferentPrintedLabels"])
            hits = [r for r in expected["rows"] if r["display"] == "00068"]
            self.assertEqual([(r["controller"], r["printed"]) for r in hits],
                             [("advance", 4), ("apx", 11)])

        def test_apx_print_footnotes_are_not_alarms(self):
            self.assertEqual([r["display"] for r in expected["rows"] if r["printMarker"]],
                             ["00064", "00066", "00080"])
            self.assertFalse(expected["runtime"])

        def test_unindexed_page_boundaries_not_fitment_or_added_codes(self):
            self.assertEqual(expected["otherSourcePagesNotIndexed"]["advance"]["pdfPages"], [11, 13])
            self.assertEqual(expected["otherSourcePagesNotIndexed"]["apx"]["pdfPages"], [16, 28])
            self.assertEqual(expected["otherSourcePagesNotIndexed"]["aspen-apu"]["pdfPages"], [29, 32])
            self.assertEqual(expected["sourceOnlyCountsWithinSelectedPages"], {"advance": 0, "apx": 0})
            occurrences = [m.group(3).casefold() for line in subprocess.check_output(
                ["pdftotext", "-f", "24", "-l", "24", "-layout", str(pdf), "-"], text=True).splitlines()
                if (m := ROW.match(line)) and m.group(1) == "14005"]
            self.assertEqual(len(occurrences), 2)
            self.assertIn("compartment 2", occurrences[0])
            self.assertIn("compartment 3", occurrences[1])
            self.assertNotIn("14005", {r["display"] for r in expected["rows"]})

    unittest.main(argv=[sys.argv[0]])
