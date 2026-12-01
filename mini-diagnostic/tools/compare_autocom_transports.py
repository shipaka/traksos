#!/usr/bin/env python3
"""Compare private, isolated Autocom metadata excerpts across USB and Bluetooth.

No hardware access. A matching result does not authenticate a device, prove
transport equivalence, or authorize ECU traffic. No raw bytes or values in output.
"""
import argparse
from decimal import Decimal
import json
from pathlib import Path
import re

from review_autocom_payloads import META, runs, exact, reply_matches

HEADER = "Bluetooth TX/RX · время от начала, мс · тайм-аут 2200 мс"
FOOTER = "Конец записи. Метки отражают время обработки на телефоне, не время CAN-кадров."
REQUIRED = ("DEVICE", "SERIAL", "FIRMWARE")

def bluetooth_rows(report):
    if len(report) > 32768:
        raise ValueError("REPORT_LIMIT")
    lines = report.splitlines()
    starts = [i for i, line in enumerate(lines) if line == HEADER]
    ends = [i for i, line in enumerate(lines) if line == FOOTER]
    if len(starts) != 1 or len(ends) != 1 or ends[0] <= starts[0] + 1:
        raise ValueError("REPORT_BOUNDARY")
    body = lines[starts[0]+1:ends[0]]
    if len(body) > 128:
        raise ValueError("ROW_LIMIT")
    previous = -1
    first = None
    for i, line in enumerate(body, 1):
        p = line.split()
        if not 3 <= len(p) <= 67 or not re.fullmatch(r"[0-9]{1,15}", p[0]) or p[1] not in ("TX", "RX"):
            raise ValueError("INVALID_OR_TRUNCATED_REPORT")
        now = int(p[0])
        if first is None:
            first = now
        if now < previous or now-first > 120000:
            raise ValueError("REPORT_TIME")
        previous = now
        if any(not re.fullmatch(r"[0-9a-fA-F]{2}", h) for h in p[2:]):
            raise ValueError("REPORT_HEX")
        yield json.dumps({"direction": p[1], "time_s": str(Decimal(now)/1000),
                          "packet": i, "hex": "".join(p[2:])})

def observe(rows, timeout):
    found = {}
    pending = None
    issues = 0
    for run in runs(rows):
        if run["direction"] == "TX":
            if pending is not None:
                issues += 1
            pending = run
            continue
        if pending is None:
            issues += 1
            continue
        key = META.get(exact(pending))
        data = exact(run)
        duration = Decimal(run["end_s"])-Decimal(pending["start_s"])
        pending = None
        if key is None or not reply_matches(key, data) or not 0 <= duration < timeout:
            issues += 1
            continue
        # Exact response bytes kept only in memory. Different prefixes and
        # formats remain visible as conflicts; no normalization of serials.
        found.setdefault(key, set()).add(data)
    if pending is not None:
        issues += 1
    return found, issues

def compare(usb_rows, bluetooth_report):
    usb, usb_issues = observe(usb_rows, Decimal("10"))
    bt, bt_issues = observe(bluetooth_rows(bluetooth_report), Decimal("2.2"))
    fields = {}
    for key in REQUIRED:
        a, b = usb.get(key, set()), bt.get(key, set())
        if len(a) > 1 or len(b) > 1 or (a and b and a != b):
            fields[key] = "CONFLICT"
        elif not a or not b:
            fields[key] = "MISSING"
        else:
            fields[key] = "MATCHING_SHAPE_AND_VALUE"
    if "CONFLICT" in fields.values():
        outcome = "CONFLICT"
    elif usb_issues or bt_issues or "MISSING" in fields.values():
        outcome = "INCOMPLETE"
    else:
        outcome = "MATCHING_OBSERVATIONS"
    return {"schema": "traksos.autocom-transport-comparison.v1",
            "outcome": outcome, "fields": fields,
            "usb_unresolved_runs": usb_issues,
            "bluetooth_unresolved_runs": bt_issues,
            "usb_observation_timeout_s": 10, "bluetooth_probe_timeout_ms": 2200,
            "voltage_compared": False, "authenticated": False,
            "transport_equivalence_proven": False, "ecu_read_verified": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("usb", type=Path)
    parser.add_argument("bluetooth", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        # Only metadata excerpts are expected, not whole vehicle sessions.
        for path, limit in ((args.usb, 4*1024*1024), (args.bluetooth, 131072)):
            if not path.is_file() or not 0 < path.stat().st_size <= limit:
                raise ValueError("INPUT_SIZE")
            if path.resolve() == args.output.resolve():
                raise ValueError("OUTPUT_EQUALS_INPUT")
        with args.usb.open(encoding="utf-8") as source:
            result = compare(source, args.bluetooth.read_text(encoding="utf-8"))
        with args.output.open("x", encoding="utf-8") as dest:
            json.dump(result, dest, indent=2)
            dest.write("\n")
    except (OSError, ValueError, UnicodeError) as exc:
        parser.exit(2, "Comparison failed: "+type(exc).__name__+"\n")

if __name__ == "__main__":
    main()
