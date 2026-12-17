"""Audit explicitly named legacy MID candidates in an operator's local export.

No raw profile names or source record IDs are emitted. Agreement between
a decimal name token and a hex catalog ID is not a wire transport observation.
"""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re

COLUMNS = {"source_record_id", "brand_code", "system_id_text", "sim_index",
           "protocol_name", "init_pattern_observed", "evidence_status", "live_use"}
PREFIX = re.compile(r"^[89]hd(?:volvobus|volvo|renault|ren)(?=_|mid)", re.I)
MID_TOKEN = re.compile(r"mid([0-9]+)", re.I)
HEX_BYTE = re.compile(r"[0-9A-Fa-f]{2}")
MAX_SIZE = 16 * 1024 * 1024


def classify(name, system_id):
    """Treat only explicit delimiter-bounded MID tokens in known name families."""
    prefix = PREFIX.match(name)
    if not prefix:
        return "outside_name_family", None
    parts = name[prefix.end():].split("_")
    matches = [MID_TOKEN.fullmatch(part) for part in parts]
    nums = [m.group(1) for m in matches if m]
    if not nums:
        return "no_explicit_mid", None
    if len(nums) != 1:
        return "ambiguous_mid", None
    digits = nums[0]
    if len(digits) != 3 or not 128 <= int(digits) <= 255:
        return "invalid_mid", None
    mid = int(digits)
    if not HEX_BYTE.fullmatch(system_id):
        return "not_hex_byte", mid
    return ("equal" if int(system_id, 16) == mid else "different"), mid


def audit(path):
    if not path.is_file() or path.stat().st_size > MAX_SIZE:
        raise ValueError("Missing or oversized local export")
    counts = Counter()
    by_brand = defaultdict(Counter)
    explicit_mids = set()
    seen = set()
    with path.open(encoding="utf-8-sig", newline="") as src:
        reader = csv.DictReader(src, delimiter=";", strict=True)
        if not reader.fieldnames or len(reader.fieldnames) != len(COLUMNS) or set(reader.fieldnames) != COLUMNS:
            raise ValueError("Unexpected export schema")
        for idx, row in enumerate(reader, 2):
            if (idx > 100001 or None in row or any(v is None or not v or len(v) > 1024
                    or v != v.strip() or any(ord(c) < 32 or ord(c) == 127 for c in v)
                    for v in row.values())):
                raise ValueError(f"Malformed row {idx}")
            record = row["source_record_id"]
            brand = row["brand_code"]
            if (not re.fullmatch(r"[0-9]+", record) or record in seen
                    or not re.fullmatch(r"[0-9]{3}", brand)
                    or row["evidence_status"] != "source_catalog_only"
                    or row["live_use"] != "not_verified"):
                raise ValueError(f"Invalid record provenance at line {idx}")
            seen.add(record)
            state, mid = classify(row["protocol_name"], row["system_id_text"])
            counts[state] += 1
            by_brand[brand][state] += 1
            if mid is not None:
                explicit_mids.add(mid)
    if not seen:
        raise ValueError("Empty catalog export")
    return {"format": "TRAKSOS_MID_NAMESPACE_AUDIT_V1",
            "record_count": len(seen), "states": dict(counts),
            "by_brand_code": {b: dict(c) for b, c in sorted(by_brand.items())},
            "distinct_valid_explicit_mid_count": len(explicit_mids),
            "evidence": "catalog_text_only", "verified_wire_protocol": False,
            "verified_ecu": False, "route_authorized": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("export", type=Path)
    args = parser.parse_args()
    try:
        result = audit(args.export)
    except (OSError, UnicodeError, csv.Error, ValueError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
