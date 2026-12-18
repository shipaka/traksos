"""Aggregate offline check of catalog address text. No device I/O or command generation."""
import argparse
import collections
import csv
import json
import re
from pathlib import Path

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 20000
HEX = re.compile(r"[0-9A-Fa-f]{1,16}\Z")
EXPLICIT = re.compile(r"6A_1_(250|500)_([0-9A-F]{8})_\*\Z")


def classify(text):
    """Width is evidence. Do not truncate suffixes or map byte labels to CAN IDs."""
    if not HEX.fullmatch(text):
        return "invalid_text"
    text = text.upper()
    if len(text) == 2:
        return "byte_label"
    if len(text) == 3:
        return "11bit_shape" if int(text, 16) <= 0x7FF else "3digit_outside_11bit"
    if len(text) == 8:
        if int(text, 16) > 0x1FFFFFFF:
            return "8digit_outside_29bit"
        if text[:4] == "18DA":
            return "18DA_shape"
        if text[:4] == "1CDA":
            return "1CDA_shape"
        return "other_29bit_shape"
    return "opaque_width"


def address_shape(text):
    if classify(text) not in {"18DA_shape", "1CDA_shape"}:
        return None
    t = text.upper()
    if t[4:6] == t[6:8]:
        return None
    return (t[:4], t[4:6], t[6:8])


def compare(system_id, explicit_id):
    """Compare two existing texts only, not a synthesized request."""
    b = address_shape(explicit_id)
    if b is None:
        return "unrecognized_explicit_shape"
    a = address_shape(system_id)
    if a is not None:
        if a[0] != b[0]:
            return "different_prefix"
        if a[1:] == (b[2], b[1]):
            return "swapped_pair"
        if a == b:
            return "same_direction"
        return "different_addresses"
    if classify(system_id) == "byte_label" and system_id.upper() == b[1]:
        return "short_label_matches_target"
    return "unresolved_system_id"


def audit(rows):
    counts, matches, prefixes, rates, dests = (
        collections.Counter() for _ in range(5)
    )
    distinct = collections.defaultdict(set)
    ids = set()
    codes_by_id = collections.defaultdict(set)
    codes_by_peer = collections.defaultdict(set)
    destinations_by_peer = collections.defaultdict(set)
    protocols_by_peer = collections.defaultdict(set)
    for row in rows:
        if len(ids) >= MAX_ROWS:
            raise ValueError("row limit")
        if row.get("evidence_status") != "source_catalog_only" or row.get("live_use") != "not_verified":
            raise ValueError("expected catalog-only status")
        key = row.get("source_record_id", "")
        if not key or key in ids:
            raise ValueError("missing/duplicate catalog row ID")
        ids.add(key)
        text = row["system_id_text"].upper()
        category = classify(text)
        counts[category] += 1
        distinct[category].add(text)
        if category in {"18DA_shape", "1CDA_shape", "other_29bit_shape"}:
            prefixes[text[:4]] += 1
            if category != "other_29bit_shape":
                dests[text[4:6]] += 1
                codes_by_id[text].add(row["brand_code"])
                peer = text[6:8]
                codes_by_peer[peer].add(row["brand_code"])
                destinations_by_peer[peer].add(text[4:6])
                protocols_by_peer[peer].add(row["protocol_name"])
        m = EXPLICIT.fullmatch(row["init_pattern_observed"])
        if m:
            matches[compare(text, m.group(2))] += 1
            rates[m.group(1)] += 1
    return {
        "rows": len(ids), "class_counts": dict(sorted(counts.items())),
        "unique_by_class": {k: len(v) for k, v in sorted(distinct.items())},
        "valid_eight_digit_prefix_counts": dict(sorted(prefixes.items())),
        "physical_shape_destination_counts": dict(sorted(dests.items())),
        "physical_shape_reuse": {
            "unique_full_ids": len(codes_by_id),
            "full_ids_in_multiple_catalog_groups": sum(len(v) > 1 for v in codes_by_id.values()),
            "unique_source_byte_shapes": len(codes_by_peer),
            "source_bytes_in_multiple_catalog_groups": sum(len(v) > 1 for v in codes_by_peer.values()),
            "source_bytes_with_multiple_destination_values": sum(len(v) > 1 for v in destinations_by_peer.values()),
            "source_bytes_with_multiple_protocol_labels": sum(len(v) > 1 for v in protocols_by_peer.values()),
        },
        "explicit_pattern_rows": sum(matches.values()),
        "explicit_rate_field_counts": dict(sorted(rates.items())),
        "relation_counts": dict(sorted(matches.items())),
        "installed_route_verified": False, "ecu_identity_verified": False,
        "live_use": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog", type=Path)
    args = parser.parse_args()
    if not args.catalog.is_file() or args.catalog.stat().st_size > MAX_BYTES:
        parser.error("invalid file or size limit")
    with args.catalog.open(encoding="utf-8-sig", newline="") as stream:
        reader = csv.DictReader(stream, delimiter=";")
        expected = {"source_record_id", "system_id_text", "init_pattern_observed",
                    "evidence_status", "live_use", "brand_code", "protocol_name"}
        if not reader.fieldnames or not expected.issubset(reader.fieldnames) or len(set(reader.fieldnames)) != len(reader.fieldnames):
            parser.error("invalid catalog columns")
        try:
            print(json.dumps(audit(reader), indent=2, ensure_ascii=False))
        except (ValueError, KeyError, TypeError, AttributeError) as exc:
            parser.error(str(exc))


if __name__ == "__main__":
    main()
