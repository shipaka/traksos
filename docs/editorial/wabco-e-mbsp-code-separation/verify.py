"""Reproduce the two-document editorial partition; no catalog import."""
import csv, hashlib, re, subprocess, sys
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree

ROOT = Path(__file__).parent
E_HASH = "d11da9af6769e456a092f09ce369b90696a51b9609dd5bf88d4b17983c9fea9d"
M_HASH = "4021189dfc5fedcc869b36ebc6330ac7556ba2eb03212ac77ba7722dbe7abcde"
FIELDS = ["spn", "fmi", "e_locators", "mbsp_exact_pages", "mbsp_other_fmi", "routing"]


def pages(path, sha, lo, hi):
    assert hashlib.sha256(Path(path).read_bytes()).hexdigest() == sha
    parts = subprocess.check_output(
        ["pdftotext","-f",str(lo),"-l",str(hi),"-layout",path,"-"], text=True
    ).split("\f")
    assert len(parts) == hi - lo + 2 and not parts[-1].strip()
    return enumerate(parts[:-1], lo)


def build(e_pdf, m_pdf):
    e = defaultdict(list)
    m = defaultdict(list)
    for page, data in pages(e_pdf, E_HASH, 108, 121):
        header, = (line for line in data.splitlines() if re.match(r"^\s*SPN\s+SID\s+FMI\s+", line))
        si, fi = header.index("SID"), header.index("FMI")
        for line in data.splitlines():
            if len(line) > fi+4 and re.match(r"^\s*\d{2,6}\s+", line):
                a, b, c = line[:si].strip(), line[si:fi].strip(), line[fi:fi+4].strip()
                assert a.isdecimal() and (not b or b.isdecimal()) and c.isdecimal()
                e[int(a), int(c)].append(f"{page}:{b or '-'}")
    for page, data in pages(m_pdf, M_HASH, 32, 101):
        for spn, fmi in re.findall(r"^\s*(\d{3,6})\s*-\s*(\d{1,2})\s*=", data, re.M):
            m[int(spn), int(fmi)].append(page)
    assert len(m) == 420 and len(e) == 100
    rows = []
    for (spn, fmi), loc in sorted(e.items()):
        exact = m.get((spn, fmi), [])
        other = sorted(f for a, f in m if a == spn and f != fmi)
        rows.append({
            "spn": str(spn), "fmi": str(fmi),
            "e_locators": ",".join(loc), "mbsp_exact_pages": ",".join(map(str, exact)),
            "mbsp_other_fmi": ",".join(map(str, other)),
            "routing": ("both_numbers_keep_separate" if exact else
                        "spn_only_do_not_substitute" if other else "not_indexed_in_mbsp_slice")
        })
    return rows


def verify(args):
    with (ROOT / "routing.tsv").open(encoding="utf-8",newline="") as stream:
        r = csv.DictReader(stream, delimiter="\t")
        assert r.fieldnames == FIELDS
        rows = list(r)
    keys = [(int(r["spn"]), int(r["fmi"])) for r in rows]
    assert len(rows) == len(set(keys)) == 100 and keys == sorted(keys)
    assert Counter(r["routing"] for r in rows) == {
        "both_numbers_keep_separate":18, "spn_only_do_not_substitute":10, "not_indexed_in_mbsp_slice":72
    }
    assert sum(len(row["e_locators"].split(",")) for row in rows) == 102
    assert sum(loc.endswith(":-") for r in rows for loc in r["e_locators"].split(",")) == 31
    for row in rows:
        mode = row["routing"]
        assert bool(row["mbsp_exact_pages"]) == (mode == "both_numbers_keep_separate")
        if mode == "spn_only_do_not_substitute":
            assert row["mbsp_other_fmi"] and row["fmi"] not in row["mbsp_other_fmi"].split(",")
    by_key = dict(zip(keys, rows))
    for fmi in (3, 5):
        row = by_key[1045, fmi]
        assert row["e_locators"] == "110:16,113:55" and not row["mbsp_exact_pages"]
    assert by_key[1807,2]["e_locators"] == "116:89" and by_key[1807,2]["mbsp_exact_pages"] == "47,47"
    assert by_key[520210,10]["e_locators"] == "116:-" and by_key[520210,10]["mbsp_exact_pages"] == "53"
    assert ElementTree.parse(ROOT / "routing.svg").getroot().get("viewBox") == "0 0 320 440"
    if args:
        assert len(args) == 2 and rows == build(*args)
    print("100 E pairs: 18 exact numbers, 10 SPN-only, 72 no related SPN in this slice; 0 aliases")


if __name__ == "__main__":
    verify(sys.argv[1:])
