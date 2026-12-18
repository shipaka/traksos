"""Correlate sanitized MP3 capture sessions without constructing commands."""
import argparse
from collections import defaultdict
import json
from pathlib import Path
import re

MAX_BYTES = 2 * 1024 * 1024
MAX_SESSIONS = 1000
KNOWN = {0xA4: "BS", 0xBA: "GM", 0x02: "FR"}
OBSERVED_ONLY = {0xA8: "MR"}


def load(path):
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("input limit")
    value = json.loads(path.read_text(encoding="utf-8"))
    if not isinstance(value, list) or not value or len(value) > MAX_SESSIONS:
        raise ValueError("invalid session list")
    required = {"device", "target", "route", "init_opcode", "records", "services"}
    for row in value:
        if not isinstance(row, dict) or set(row) != required:
            raise ValueError("unexpected session schema")
        if (not isinstance(row["device"], int) or not 0 <= row["device"] <= 255 or
                not isinstance(row["target"], int) or not 0 <= row["target"] <= 255 or
                not re.fullmatch(r"[0-9A-F]{2}", row["route"]) or
                not re.fullmatch(r"\*[0-9A-F]{3}", row["init_opcode"]) or
                not isinstance(row["records"], list) or not row["records"] or
                not all(isinstance(item, int) and item >= 0 for item in row["records"]) or
                not isinstance(row["services"], dict)):
            raise ValueError("invalid session")
    return value


def audit(rows):
    route_targets = defaultdict(set)
    target_routes = defaultdict(set)
    target_inits = defaultdict(set)
    target_devices = defaultdict(set)
    init_targets = defaultdict(set)
    for row in rows:
        target = row["target"]
        route_targets[row["route"]].add(target)
        target_routes[target].add(row["route"])
        target_inits[target].add(row["init_opcode"])
        target_devices[target].add(row["device"])
        init_targets[row["init_opcode"]].add(target)

    target_summary = []
    for target in sorted(target_routes):
        module = KNOWN.get(target) or OBSERVED_ONLY.get(target)
        source = "autocom_internal_help" if target in KNOWN else "operator_context_only"
        target_summary.append({
            "target_hex": f"{target:02X}", "module": module,
            "module_evidence": source,
            "routes": sorted(target_routes[target]),
            "init_groups": sorted(target_inits[target]),
            "devices": sorted(target_devices[target]),
            "session_count": sum(row["target"] == target for row in rows),
        })

    return {
        "sessions": len(rows),
        "routes": [{"route": route, "targets": [f"{v:02X}" for v in sorted(targets)]}
                   for route, targets in sorted(route_targets.items())],
        "targets": target_summary,
        "init_groups": [{"init_group": group,
                         "targets": [f"{v:02X}" for v in sorted(targets)]}
                        for group, targets in sorted(init_targets.items())],
        "route_is_unique_ecu_identifier": all(len(v) == 1 for v in route_targets.values()),
        "target_is_unique_physical_line": False,
        "init_group_meaning_verified": False,
        "transport_verified": False,
        "live_use": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("observed_catalog", type=Path)
    args = parser.parse_args()
    try:
        result = audit(load(args.observed_catalog))
    except (OSError, UnicodeError, ValueError, json.JSONDecodeError):
        parser.exit(2, "Invalid or unsupported observed catalog\n")
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
