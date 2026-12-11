"""Read-only editorial checks; does not call the transmission or import a catalogue."""
import csv, hashlib, sys
from collections import Counter
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCOPE = ("Eaton Cummins", "Endurant HD", "TRTS0950", "2026-09-30")

def build_index(path=HERE / "index.tsv"):
    with path.open(encoding="utf-8") as f:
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
    assert len(FC) == 36 and len(PAIR) == 118
    assert len({v[1] for v in FC.values()}) == 36
    assert Counter(v[3] for v in FC.values()) == {
        "vehicle-brake-input":11, "accelerator-input":3, "vehicle-speed-input":5,
        "engine-input":11, "cruise-input":1, "driveline-status":1, "tcm-operation":3,
        "transmission-oil":1,
    }
    assert list(v[4] for v in FC.values()) == sorted({v[4] for v in FC.values()})
    for fc, e in FC.items():
        assert lookup(SCOPE, fc=fc) == ("fc_family", e)
        assert lookup(SCOPE, spn=e[1]) == ("needs_fmi", e[2])
    for (spn, fmi), e in PAIR.items():
        assert lookup(SCOPE, spn=spn, fmi=fmi) == ("exact_locator", e)
    assert lookup(SCOPE, spn=70, fmi=9)[1][4] == 167
    assert lookup(SCOPE, spn=629, fmi=21)[1][4] == 251
    assert lookup(SCOPE, spn=127, fmi=18)[1][4] == 264
    assert lookup(SCOPE, fc=215) == ("not_in_slice", ())
    assert lookup(SCOPE, spn=629, fmi=32) == ("invalid_format", ())
    assert lookup(SCOPE, spn=629, fmi=2) == ("not_in_slice", ())
    assert lookup(SCOPE, spn=999999) == ("not_in_slice", ())
    assert lookup(SCOPE, fc=155, fmi=9) == ("invalid_format", ())
    for other in (None, ("Eaton Cummins","Endurant XD","TRTS0950","2026-09-30"),
                  ("Eaton Cummins","Endurant HD","TRTS0950","unconfirmed")):
        assert lookup(other, spn=70, fmi=9) == ("scope_needed", ())
    print("36 FC, 118 unique SPN/FMI, 8 groups; 190 round trips; scope and page checks passed")
    if len(sys.argv)==2:
        path=Path(sys.argv[1])
        assert hashlib.sha256(path.read_bytes()).hexdigest()=="d388e2286cf5b941c976d173737baa53218534d217bf7ebb809ad7edc59b9fdc"
        fc1,pair1=build_index(path)
        assert max(fc1)==154 and min(FC)==155 and len(fc1|FC)==67
        assert not (fc1.keys() & FC.keys()) and not (pair1.keys() & PAIR.keys())
        assert len(pair1|PAIR)==239
        print("Verified exact part I snapshot; combined 67 FC / 239 SPN-FMI with no collisions")
