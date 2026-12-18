"""Aggregate an owner-supplied Autocom truck-candidate CSV offline.

This tool classifies textual catalog namespaces. It does not identify a vehicle,
authorize a protocol, select pins, or emit executable commands/catalog rows.
"""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re

MAX_BYTES = 16 * 1024 * 1024
MAX_ROWS = 100_000
EXPECTED = {
    "source_record_id", "brand_code", "system_id_text", "sim_index",
    "protocol_name", "init_pattern_observed", "evidence_status", "live_use",
}


def namespace(name):
    match = re.fullmatch(r"[0-9]+hd([a-z]+)[a-z0-9_\-]*", name.lower())
    return match.group(1) if match else "unclassified"


def family(namespace_name):
    # Textual namespaces only. These labels are not verified OEM identities.
    for prefix, label in (("volvobus", "volvo_bus"), ("volvo", "volvo"),
                          ("renault", "renault"), ("ren", "renault"),
                          ("mbbus", "mercedes_bus"), ("mb", "mercedes"),
                          ("man", "man"), ("sca", "scania")):
        if namespace_name.startswith(prefix):
            return label
    return "other"


def load_rows(path):
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("input limit")
    with path.open(newline="", encoding="utf-8-sig") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        if set(reader.fieldnames or ()) != EXPECTED:
            raise ValueError("unexpected columns")
        rows = []
        for row in reader:
            if len(rows) >= MAX_ROWS:
                raise ValueError("row limit")
            if (not re.fullmatch(r"[0-9]{1,9}", row["source_record_id"]) or
                not re.fullmatch(r"[0-9]{3}", row["brand_code"]) or
                not re.fullmatch(r"[0-9]{1,9}", row["sim_index"]) or
                not row["system_id_text"] or len(row["system_id_text"]) > 64 or
                not row["protocol_name"] or len(row["protocol_name"]) > 256 or
                len(row["init_pattern_observed"]) > 256 or
                row["evidence_status"] != "source_catalog_only" or
                row["live_use"] != "not_verified"):
                raise ValueError("invalid row")
            rows.append(row)
    if not rows:
        raise ValueError("empty input")
    return rows


def audit(rows):
    by_code = defaultdict(list)
    signatures = defaultdict(set)
    protocol_codes = defaultdict(set)
    system_codes = defaultdict(set)
    for row in rows:
        code = row["brand_code"]
        by_code[code].append(row)
        signatures[code].add((row["system_id_text"], row["sim_index"],
                              row["protocol_name"], row["init_pattern_observed"]))
        protocol_codes[row["protocol_name"]].add(code)
        system_codes[row["system_id_text"]].add(code)

    partitions = []
    family_codes = defaultdict(list)
    for code, group in sorted(by_code.items()):
        families = Counter(family(namespace(row["protocol_name"])) for row in group)
        dominant, dominant_rows = families.most_common(1)[0]
        if dominant != "other":
            family_codes[dominant].append(code)
        partitions.append({
            "brand_code": code,
            "rows": len(group),
            "protocol_names": len({row["protocol_name"] for row in group}),
            "system_ids": len({row["system_id_text"] for row in group}),
            "dominant_text_family": dominant,
            "dominant_rows": dominant_rows,
            "dominant_ratio_ppm": dominant_rows * 1_000_000 // len(group),
            "other_family_rows": len(group) - dominant_rows,
        })

    same_family_overlaps = []
    dominant_by_code = {item["brand_code"]: item["dominant_text_family"]
                        for item in partitions}
    codes = sorted(by_code)
    for index, left in enumerate(codes):
        for right in codes[index + 1:]:
            if (dominant_by_code[left] == "other" or
                    dominant_by_code[left] != dominant_by_code[right]):
                continue
            shared = len(signatures[left] & signatures[right])
            if not shared:
                continue
            union = len(signatures[left] | signatures[right])
            same_family_overlaps.append({
                "left_code": left, "right_code": right,
                "text_family": dominant_by_code[left],
                "left_signatures": len(signatures[left]),
                "right_signatures": len(signatures[right]),
                "shared_signatures": shared,
                "overlap_ratio_ppm": shared * 1_000_000 // union,
                "exact_duplicate_partition": signatures[left] == signatures[right],
            })

    return {
        "rows": len(rows),
        "brand_codes": len(by_code),
        "protocol_names": len(protocol_codes),
        "system_ids": len(system_codes),
        "protocol_names_in_multiple_codes": sum(len(v) > 1 for v in protocol_codes.values()),
        "system_ids_in_multiple_codes": sum(len(v) > 1 for v in system_codes.values()),
        "text_families_in_multiple_codes": sum(len(v) > 1 for v in family_codes.values()),
        "multi_code_text_families": [
            {"text_family": key, "brand_code_count": len(value), "brand_codes": value}
            for key, value in sorted(family_codes.items()) if len(value) > 1
        ],
        "same_family_partition_overlaps": same_family_overlaps,
        "partitions": partitions,
        "brand_code_is_verified_oem_id": False,
        "route_verified": False,
        "live_use": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog_csv", type=Path)
    args = parser.parse_args()
    try:
        result = audit(load_rows(args.catalog_csv))
    except (OSError, ValueError, csv.Error):
        parser.exit(2, "Invalid or unsupported catalog input\n")
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
