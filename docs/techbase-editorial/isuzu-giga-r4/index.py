"""Generate a non-publishable editorial map from exact archived IDs."""
import argparse
from collections import Counter, defaultdict
import json
from pathlib import Path

HERE = Path(__file__).resolve().parent
ARCHIVE = HERE.parents[2] / "mini-diagnostic/docs/research-data/isuzu-giga-6wg1-6uz1-r4-20261207.json"

def project(src):
    groups = defaultdict(list)
    flashes = defaultdict(list)
    for row in src["code_pointers"]:
        assert row["source"] == "manual" and row["verification"] == "toc_pointer_only"
        groups["6wg1-manual", row["card"]].append(row["id"])
        if row.get("flash"):
            flashes[row["flash"]].append(row["id"])
    variants = {"giga6wg": "6wg1-coverage", "giga6uz": "6uz1-coverage", "gigae6": "euro6-coverage"}
    for row in src["system_pointers"]:
        assert row["verification"] == "coverage_label_only"
        groups[variants[row["source"]], row["system"]].append(row["id"])
    ids = [ref for refs in groups.values() for ref in refs]
    if len(set(ids)) != len(ids):
        raise ValueError("Non-unique archive IDs")
    return {
        "publication": "blocked",
        "scope": "editorial archive lookup only; no model years or ECU aliases inferred",
        "archive": "mini-diagnostic/docs/research-data/isuzu-giga-6wg1-6uz1-r4-20261207.json",
        "counts": dict(sorted(Counter({v: sum(len(refs) for (key, _), refs in groups.items() if key == v) for v, _ in groups}).items())),
        "groups": [{"branch": b, "node": n, "archiveIds": sorted(refs)} for (b, n), refs in sorted(groups.items())],
        "ambiguousManualFlash": {f: sorted(refs) for f, refs in sorted(flashes.items()) if len(refs) > 1}
    }

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    args = parser.parse_args()
    formatted = json.dumps(project(json.loads(ARCHIVE.read_text())), ensure_ascii=False, indent=2) + "\n"
    target = HERE / "index.json"
    if args.check:
        if target.read_text() != formatted:
            raise SystemExit("Index does not match the archive")
    else:
        target.write_text(formatted)

if __name__ == "__main__":
    main()
