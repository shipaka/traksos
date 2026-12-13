"""Read-only editorial checks; does not call the transmission or import a catalogue."""
import csv
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCOPE = ("Eaton Cummins", "Endurant HD", "TRTS0950", "2026-09-30")

def build_index():
    with (HERE / "index.tsv").open(encoding="utf-8") as f:
        rows = list(csv.DictReader(f, delimiter="\t"))
    by_fc, by_pair = {}, {}
    for row in rows:
        fc, spn, page = (int(row[k]) for k in ("fc", "spn", "section_print_page"))
        fmis = tuple(map(int, row["fmi_options"].split(",")))
        assert tuple(sorted(set(fmis))) == fmis and all(0 <= f <= 31 for f in fmis)
        entry = (fc, spn, fmis, row["group"], page)
        assert fc not in by_fc
        by_fc[fc] = entry
        for fmi in fmis:
            assert (spn, fmi) not in by_pair
            by_pair[(spn, fmi)] = entry
    return by_fc, by_pair

FC, PAIR = build_index()

def lookup(scope, *, fc=None, spn=None, fmi=None):
    if scope != SCOPE:
        return "scope_needed", ()
    if fc is not None:
        if type(fc) is not int or fc < 0 or spn is not None or fmi is not None:
            return "invalid_format", ()
        return ("fc_family", FC[fc]) if fc in FC else ("not_in_slice", ())
    if type(spn) is not int or spn < 0:
        return "invalid_format", ()
    if fmi is None:
        options = tuple(sorted(f for s, f in PAIR if s == spn))
        return ("needs_fmi", options) if options else ("not_in_slice", ())
    if type(fmi) is not int or not 0 <= fmi <= 31:
        return "invalid_format", ()
    return ("exact_locator", PAIR[(spn, fmi)]) if (spn, fmi) in PAIR else ("not_in_slice", ())

if __name__ == "__main__":
    assert len(FC) == 31 and len(PAIR) == 121
    assert len({v[1] for v in FC.values()}) == 31
    assert Counter(v[3] for v in FC.values()) == {
        "power-feed":4, "data-link":2, "automation-input":6, "cruise-input":3,
        "shift-input":6, "vehicle-brake-input":9, "tcm-settings":1,
    }
    assert list(v[4] for v in FC.values()) == sorted({v[4] for v in FC.values()})
    for fc, e in FC.items():
        assert lookup(SCOPE, fc=fc) == ("fc_family", e)
        assert lookup(SCOPE, spn=e[1]) == ("needs_fmi", e[2])
    for (spn, fmi), e in PAIR.items():
        assert lookup(SCOPE, spn=spn, fmi=fmi) == ("exact_locator", e)
    assert lookup(SCOPE, spn=168, fmi=4)[1][4] == 43
    assert lookup(SCOPE, spn=751, fmi=14)[1][4] == 116
    assert lookup(SCOPE, spn=2912, fmi=19)[1][4] == 165
    assert lookup(SCOPE, fc=215) == ("not_in_slice", ())
    assert lookup(SCOPE, spn=168, fmi=5) == ("not_in_slice", ())
    assert lookup(SCOPE, spn=999999) == ("not_in_slice", ())
    assert lookup(SCOPE, spn=168, fmi=32) == ("invalid_format", ())
    assert lookup(SCOPE, fc=100, fmi=4) == ("invalid_format", ())
    for other in (None, ("Eaton Cummins","Endurant XD","TRTS0950","2026-09-30"),
                  ("Eaton Cummins","Endurant HD","TRTS0950","unconfirmed")):
        assert lookup(other, spn=168, fmi=4) == ("scope_needed", ())
    print("31 FC, 121 unique SPN/FMI, 7 groups; 183 round trips; scope and page checks passed")
