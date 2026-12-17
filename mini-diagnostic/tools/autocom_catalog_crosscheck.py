"""Offline cross-check of operator-owned catalog exports and resource indexes.

Only aggregate evidence is emitted; catalog identifiers are not wire addresses.
No extraction, decryption, vehicle I/O, route selection or replay.
"""
import argparse
from collections import Counter, defaultdict
import csv
from itertools import combinations
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

HEADER = ("source_record_id", "brand_code", "system_id_text", "sim_index",
          "protocol_name", "init_pattern_observed", "evidence_status", "live_use")
MAX_TEXT = 16 * 1024 * 1024
MAX_ROWS = 100_000
MAX_ZIP = 1024 * 1024 * 1024
MAX_ARCHIVE_MEMBERS = 100_000
MAX_FIELD = 1024


def check_file(path, limit):
    if not path.is_file() or path.stat().st_size > limit:
        raise ValueError("Missing or oversized local input")


def checked_rows(path):
    check_file(path, MAX_TEXT)
    with path.open(encoding="utf-8-sig", newline="") as src:
        reader = csv.reader(src, delimiter=";", strict=True)
        if tuple(next(reader, ())) != HEADER:
            raise ValueError("Unexpected export schema")
        seen = set()
        for index, row in enumerate(reader, 2):
            if index > MAX_ROWS + 1 or len(row) != len(HEADER):
                raise ValueError(f"Invalid record shape at line {index}")
            if any(not v or len(v) > MAX_FIELD or v.strip() != v
                   or any(ord(c) < 32 or ord(c) == 127 for c in v) for v in row):
                raise ValueError(f"Invalid field at line {index}")
            record, brand, system, sim, name, init, evidence, live = row
            if (not re.fullmatch(r"[0-9]+", record)
                    or not re.fullmatch(r"[0-9]{3}", brand)
                    or not re.fullmatch(r"[0-9]+", sim)
                    or record in seen
                    or (evidence, live) != ("source_catalog_only", "not_verified")):
                raise ValueError(f"Invalid identity/evidence at line {index}")
            seen.add(record)
            yield brand, system, sim, name, init
        if not seen:
            raise ValueError("Empty catalog export")


def catalog_summary(path, tokens=()):
    profiles = defaultdict(set)
    counts, ids = Counter(), Counter()
    token_counts = {token: Counter() for token in sorted(set(tokens))}
    for brand, system, sim, name, init in checked_rows(path):
        # Keep all fields literal: e.g. '080' != '80', '01' != '1'.
        profiles[brand].add((system, sim, name, init))
        counts[brand] += 1
        ids[system] += 1
        if system in token_counts:
            token_counts[system][brand] += 1
    overlap = []
    for a, b in combinations(sorted(profiles), 2):
        left, right = profiles[a], profiles[b]
        shared = len(left & right)
        if shared:
            overlap.append({"left_brand_code": a, "right_brand_code": b,
                            "left_unique": len(left), "right_unique": len(right),
                            "shared_unique": shared, "equal_sets": left == right})
    return {"record_count": sum(counts.values()), "distinct_system_id_text": len(ids),
            "brand_counts": {b: {"records": counts[b], "unique_profiles": len(profiles[b])}
                             for b in sorted(counts)},
            "profile_overlap": overlap,
            "system_id_text_exact_matches": {t: {"records": sum(c.values()),
                                                  "by_brand_code": dict(sorted(c.items()))}
                                             for t, c in token_counts.items()}}


def mapping_rows(path):
    check_file(path, MAX_TEXT)
    output = []
    with path.open(encoding="utf-8-sig") as src:
        for index, line in enumerate(src, 1):
            if index > MAX_ROWS:
                raise ValueError("Mapping row limit exceeded")
            parts = line.rstrip("\r\n").split("=")
            if (len(parts) not in (2, 3) or not parts[0]
                    or any(len(v) > MAX_FIELD or v.strip() != v for v in parts)
                    or not re.fullmatch(r"[A-Za-z0-9_.+-]+", parts[0])
                    or not all(re.fullmatch(r"[0-9]+", p) for p in parts[1:])):
                raise ValueError(f"Invalid mapping at line {index}")
            output.append((parts[0].casefold(), tuple(parts[1:])))
    if not output:
        raise ValueError("Empty resource mapping")
    return output


def archive_inventory(path):
    check_file(path, MAX_ZIP)
    with zipfile.ZipFile(path) as src:
        infos = src.infolist()
        if len(infos) > MAX_ARCHIVE_MEMBERS:
            raise ValueError("Archive member limit exceeded")
        names = defaultdict(list)
        counts = Counter()
        for item in infos:
            raw = item.filename
            p = PurePosixPath(raw)
            if (not raw or len(raw) > MAX_FIELD or p.is_absolute()
                    or "\\" in raw or ":" in raw
                    or ".." in p.parts or any(ord(c) < 32 for c in raw)):
                raise ValueError("Unsafe member name")
            if item.is_dir():
                continue
            ext = p.suffix.casefold()
            counts[ext] += 1
            if ext in (".html", ".htm"):
                names[p.stem.casefold()].append(raw)
        return {"members": len(infos), "file_extensions": dict(sorted(counts.items()))}, names


def resource_summary(mapping_path, archive_path):
    mappings = mapping_rows(mapping_path)
    archive, names = archive_inventory(archive_path)
    mapped = defaultdict(list)
    for name, ids in mappings:
        mapped[name].append(ids)
    missing = sum(len(rows) for name, rows in mapped.items() if not names.get(name))
    ambiguous_archive = sum(len(rows) for name, rows in mapped.items() if len(names.get(name, [])) > 1)
    matched = sum(len(rows) for name, rows in mapped.items() if len(names.get(name, [])) == 1)
    # Duplicate map names and archive stems are separate from "has a match".
    return {"mapping_rows": len(mappings), "mapping_arity": dict(Counter(len(ids)+1 for _, ids in mappings)),
            "unique_mapping_names": len(mapped), "rows_with_unique_archive_member": matched,
            "rows_with_no_archive_member": missing, "rows_with_ambiguous_archive_member": ambiguous_archive,
            "matched_unique_names": sum(len(names.get(name, [])) == 1 for name in mapped),
            "duplicate_mapping_names": sum(len(rows) > 1 for rows in mapped.values()),
            "conflicting_mapping_names": sum(len(set(rows)) > 1 for rows in mapped.values()),
            "duplicate_archive_stems": sum(len(rows) > 1 for rows in names.values()),
            "unmapped_html_files": sum(len(rows) for name, rows in names.items() if name not in mapped),
            "archive": archive}


def protocol_resource_summary(catalog_path, mapping_path):
    protocols = {name.casefold() for _, _, _, name, _ in checked_rows(catalog_path)}
    resources = {name for name, _ in mapping_rows(mapping_path)}
    return {"unique_protocol_names_casefolded": len(protocols),
            "exact_name_matches": len(protocols & resources),
            "identity_join_verified": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--system-id-text", action="append", default=[])
    parser.add_argument("--resource-index", type=Path)
    parser.add_argument("--help-zip", type=Path)
    parser.add_argument("--plugs-zip", type=Path)
    args = parser.parse_args()
    if bool(args.resource_index) != bool(args.help_zip):
        parser.error("Provide both resource-index and help-zip")
    if len(args.system_id_text) > 100 or any(not re.fullmatch(r"[A-Za-z0-9]{1,32}", t)
                                             for t in args.system_id_text):
        parser.error("Invalid system-id-text query")
    try:
        result = {"format": "TRAKSOS_AUTOCOM_CATALOG_AUDIT_V1",
                  "evidence": "source_catalog_only", "verified_ecu": False,
                  "route_authorized": False, "replay_allowed": False,
                  "catalog": catalog_summary(args.catalog, args.system_id_text)}
        if args.resource_index:
            result["resources"] = resource_summary(args.resource_index, args.help_zip)
            result["protocol_resource_names"] = protocol_resource_summary(args.catalog, args.resource_index)
        if args.plugs_zip:
            result["plugs"] = archive_inventory(args.plugs_zip)[0]
        print(json.dumps(result, indent=2, sort_keys=True))
    except (ValueError, UnicodeError, OSError, csv.Error, zipfile.BadZipFile) as exc:
        parser.error(f"Catalog audit failed: {type(exc).__name__}: {exc}")


if __name__ == "__main__":
    main()
