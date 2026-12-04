#!/usr/bin/env python3
"""Index observed FTDI payload runs. No hardware I/O or protocol replay.

Adjacent same-direction chunks are grouped for inspection, not presumed to
be protocol frames. Only exact known metadata request/reply shapes are
labeled as candidates. Raw bytes remain in the original private input.
"""
import argparse
from collections import Counter
from decimal import Decimal
import json
from pathlib import Path
import re

MAX_BYTES = 16 * 1024 * 1024
MAX_FILE = 256 * 1024 * 1024
MAX_ROWS = 1000000
MAX_RUNS = 50000
PREFIX_LIMIT = 65
META = {b"*20A\r": "DEVICE", b"*200\r": "SERIAL",
        b"*201\r": "FIRMWARE", b"*203\r": "VOLTAGE"}

def runs(rows):
    previous_packet = 0
    previous_time = Decimal("-1")
    total = 0
    run = None
    emitted = 0
    for i, line in enumerate(rows, 1):
        if i > MAX_ROWS:
            raise ValueError("ROW_LIMIT")
        row = json.loads(line)
        if not isinstance(row, dict) or set(row) != {"direction", "time_s", "packet", "hex"}:
            raise ValueError("ROW_SCHEMA")
        d, t, n, h = (row[k] for k in ("direction", "time_s", "packet", "hex"))
        if d not in ("TX", "RX") or type(n) is not int or not previous_packet < n <= 999999999999:
            raise ValueError("DIRECTION_OR_PACKET")
        if not isinstance(t, str) or not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", t):
            raise ValueError("TIMESTAMP")
        now = Decimal(t)
        if now < previous_time:
            raise ValueError("TIME_ORDER")
        if not isinstance(h, str) or not h or len(h) % 2 or len(h) > 2 * (MAX_BYTES-total) or not re.fullmatch(r"[0-9a-fA-F]+", h):
            raise ValueError("PAYLOAD_OR_LIMIT")
        data = bytes.fromhex(h)
        total += len(data)
        previous_packet, previous_time = n, now
        if run is not None and run["direction"] != d:
            emitted += 1
            if emitted >= MAX_RUNS:
                raise ValueError("RUN_LIMIT")
            yield run
            run = None
        if run is None:
            run = {"direction": d, "first_packet": n, "start_s": t,
                   "chunks": 0, "bytes": 0, "binary": False, "_prefix": b""}
        run["last_packet"], run["end_s"] = n, t
        run["chunks"] += 1
        run["bytes"] += len(data)
        run["binary"] |= any(b != 13 and not 32 <= b <= 126 for b in data)
        run["_prefix"] += data[:PREFIX_LIMIT-len(run["_prefix"])]
    if run is not None:
        yield run

def exact(run):
    return run["_prefix"] if run["bytes"] <= PREFIX_LIMIT else None

def reply_matches(key, data):
    if data is None:
        return False
    if key == "DEVICE":
        return data == b"*CDP+\r"
    if key in ("SERIAL", "FIRMWARE") and re.fullmatch(rb"\*[0-9]{1,12}\r", data):
        return True
    match = re.fullmatch(rb"\*[01] ([0-9]{1,12})\r", data)
    if not match:
        return False
    value = match.group(1)
    return key != "VOLTAGE" or (len(value) <= 4 and int(value) <= 6000)

def index(rows):
    counts = Counter()
    entries = []
    pending = None
    def add(tx, rx):
        key = META.get(exact(tx)) if tx else None
        if tx is None:
            label = "UNSOLICITED_RX"
        elif rx is None:
            label = "NO_OBSERVED_RX"
        elif key and reply_matches(key, exact(rx)):
            label = "METADATA_SHAPE_CANDIDATE"
        elif key:
            label = "UNEXPECTED_METADATA_REPLY"
        else:
            label = "UNKNOWN_EXCHANGE"
        counts[label] += 1
        entry = {"classification": label, "metadata_key": key}
        for name, run in (("tx", tx), ("rx", rx)):
            if run is not None:
                entry[name] = {k: v for k, v in run.items() if k != "_prefix"}
        if tx is not None and rx is not None:
            entry["observed_gap_s"] = str(Decimal(rx["start_s"])-Decimal(tx["end_s"]))
        entries.append(entry)
    for run in runs(rows):
        if run["direction"] == "TX":
            if pending is not None:
                add(pending, None)
            pending = run
        else:
            add(pending, run)
            pending = None
    if pending is not None:
        add(pending, None)
    if not entries:
        raise ValueError("EMPTY_CAPTURE")
    return {"schema": "traksos.autocom-payload-index.v1", "counts": dict(counts),
            "entries": entries, "raw_bytes_in_index": False,
            "complete_session_proven": False, "ecu_read_verified": False,
            "warning": "Direction runs are not verified protocol transactions. Keep locally."}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args()
    try:
        if not args.input.is_file() or not 0 < args.input.stat().st_size <= MAX_FILE:
            raise ValueError("INPUT_SIZE")
        if args.input.resolve() == args.output.resolve():
            raise ValueError("OUTPUT_EQUALS_INPUT")
        with args.input.open(encoding="utf-8") as source:
            result = index(source)
        with args.output.open("x", encoding="utf-8") as dest:
            json.dump(result, dest, indent=2)
            dest.write("\n")
    except (OSError, ValueError, UnicodeError) as exc:
        # Never echo input data or serial numbers in an error.
        parser.exit(2, "Index failed: " + type(exc).__name__ + "\n")

if __name__ == "__main__":
    main()
