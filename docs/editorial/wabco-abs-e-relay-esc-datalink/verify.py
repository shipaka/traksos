"""Verify editor-only references to WABCO MM0112 PDF pages 108–121."""
from collections import Counter
import csv
from hashlib import sha256
from pathlib import Path
import re
import subprocess
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).parent
DIGEST = "d11da9af6769e456a092f09ce369b90696a51b9609dd5bf88d4b17983c9fea9d"
NODES = {
    "relay-supply-control": range(108, 114),
    "eap-and-sensors": range(114, 115),
    "stability-sas-and-monitors": range(115, 118),
    "j1939-and-ecu": range(118, 120),
    "ecu-abs-monitors": range(120, 122),
}
EXPECTED = [9, 10, 7, 8, 8, 7, 8, 7, 8, 9, 7, 5, 5, 4]
COLUMNS = ["spn", "sid_as_printed", "fmi", "system_node", "pdf_page", "editorial_status"]


def source_rows(pdf):
    assert sha256(pdf.read_bytes()).hexdigest() == DIGEST, "wrong PDF edition"
    output = subprocess.check_output(
        ["pdftotext", "-f", "108", "-l", "121", "-layout", str(pdf), "-"], text=True
    ).split("\f")
    assert len(output) == 15 and not output[-1].strip()
    rows = []
    for page, page_text in enumerate(output[:-1], 108):
        lines = page_text.splitlines()
        header, = (line for line in lines if re.match(r"^\s*SPN\s+SID\s+FMI\s+", line))
        sid, fmi = (header.index(word) for word in ("SID", "FMI"))
        for line in lines:
            if len(line) > fmi + 4 and re.match(r"^\s*\d{2,6}\s+", line):
                spn, printed_sid, failure = (line[:sid].strip(), line[sid:fmi].strip(), line[fmi:fmi + 4].strip())
                assert spn.isdecimal() and (not printed_sid or printed_sid.isdecimal()) and failure.isdecimal(), (page, spn, printed_sid, failure)
                rows.append((spn, printed_sid, failure, page))
    return rows


def verify(pdf=None):
    with (ROOT / "index.tsv").open(encoding="utf-8", newline="") as stream:
        read = csv.DictReader(stream, delimiter="\t")
        assert read.fieldnames == COLUMNS
        records = list(read)
    by_page = Counter()
    pairs = Counter()
    identity = []
    for r in records:
        spn, sid, fmi, node, page, status = (r[key] for key in COLUMNS)
        assert spn.isdecimal() and (not sid or sid.isdecimal()) and fmi.isdecimal() and 0 <= int(fmi) <= 31
        assert int(page) in NODES[node]
        by_page[int(page)] += 1
        pairs[(spn, fmi)] += 1
        assert status == ("variant_review" if (spn, fmi) in {("1045", "3"), ("1045", "5")}
                          else "sid_not_printed" if not sid else "scope_review")
        identity.append((spn, sid, fmi, int(page)))
    assert list(by_page) == list(range(108, 122))
    assert list(by_page.values()) == EXPECTED
    assert len({i[:3] for i in identity}) == len(identity) == 102
    assert len(pairs) == 100 and {k for k, v in pairs.items() if v != 1} == {("1045", "3"), ("1045", "5")}
    assert {(sid, page) for spn, sid, fmi, page in identity if spn == "1045" and fmi in {"3", "5"}} == {("16", 110), ("55", 113)}
    assert Counter(r["editorial_status"] for r in records) == {"scope_review": 67, "sid_not_printed": 31, "variant_review": 4}
    if pdf:
        assert source_rows(pdf) == identity, "source rows or order changed"
    root = ET.parse(ROOT / "locator.svg").getroot()
    assert root.attrib["viewBox"] == "0 0 320 482"
    print("102 unique triples / 100 pairs / 31 SID not printed / 4 variant rows; no import")


if __name__ == "__main__":
    assert len(sys.argv) <= 2
    verify(Path(sys.argv[1]) if len(sys.argv) == 2 else None)
