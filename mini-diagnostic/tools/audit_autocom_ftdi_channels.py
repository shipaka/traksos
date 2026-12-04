#!/usr/bin/env python3
"""Aggregate-only offline FTDI capture audit for a single selected USB device.

Complements extract_autocom_ftdi.py. Never combines channels or interprets a
binary byte as an ECU response. No device I/O, replay or raw-payload output.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
import subprocess
import tempfile

from extract_autocom_ftdi import decode_hex, MAX_CAPTURE, MAX_ROWS, MAX_TOTAL

STREAMS = tuple(f"{channel}_{direction}" for channel in "ABCD" for direction in ("TX", "RX"))
PAYLOAD_FIELDS = tuple(f"ftdi-ft.if_{s[0].lower()}_{s[2:].lower()}_payload" for s in STREAMS)
STATUS_FIELDS = tuple(f"ftdi-ft.line_status.b{n}" for n in range(1, 5))
STATUS_NAMES = ("receive_overflow", "parity_error", "framing_error", "break_received")
FIELDS = ("frame.number", "frame.cap_len", "frame.len") + PAYLOAD_FIELDS + STATUS_FIELDS

def audit(rows):
    streams = {s: Counter() for s in STREAMS}
    counts = Counter()
    line_status = Counter()
    total_bytes = previous = 0
    for line in rows:
        counts["rows"] += 1
        if counts["rows"] > MAX_ROWS:
            raise ValueError("row limit")
        fields = line.rstrip("\r\n").split("\t")
        if len(fields) != len(FIELDS):
            raise ValueError("invalid field count")
        if any(not re.fullmatch(r"[0-9]{1,12}", t) for t in fields[:3]):
            raise ValueError("invalid frame metadata")
        number, captured, original = map(int, fields[:3])
        if number <= previous or not 0 <= captured <= original:
            raise ValueError("frame order or length")
        previous = number
        if captured < original:
            counts["truncated_packets"] += 1
        present = 0
        for stream, field in zip(STREAMS, fields[3:3+len(STREAMS)]):
            if not field:
                continue
            present += 1
            payload = decode_hex(field)
            total_bytes += len(payload)
            if total_bytes > MAX_TOTAL:
                raise ValueError("payload limit")
            c = streams[stream]
            c["packets"] += 1
            c["bytes"] += len(payload)
            c["cr_bytes"] += payload.count(b"\r")
            # This is byte classification, not a frame count or proof of binary protocol.
            c["non_ascii_or_control_bytes"] += sum(b != 13 and not 32 <= b <= 126 for b in payload)
            c["truncated_packets"] += int(captured < original)
        if present > 1:
            counts["multiple_payload_fields"] += 1
        if present == 0:
            counts["without_payload_fields"] += 1
        for name, value in zip(STATUS_NAMES, fields[3+len(STREAMS):]):
            if not value:
                continue
            flags = value.split(",")
            if any(f not in ("0", "1") for f in flags):
                raise ValueError("invalid status flag")
            if "1" in flags:
                line_status[name + "_packets"] += 1
    if not counts["rows"]:
        raise ValueError("no FTDI packets")
    active = {s: dict(c) for s, c in streams.items() if c}
    return {
        "schema": 1, "counts": dict(counts), "streams": active,
        "line_status": dict(line_status), "payload_bytes": total_bytes,
        "channel_a_only_extraction_excludes_observed_payload": any(not s.startswith("A_") for s in active),
        "ascii_only_extraction_may_exclude_bytes": any(c["non_ascii_or_control_bytes"] for c in streams.values()),
        "complete_session_proven": False, "ecu_read_verified": False,
        "vehicle_io": False, "raw_payload_exported": False
    }

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", help="Private pcapng already filtered to one USB device")
    parser.add_argument("--tshark", default="tshark")
    args = parser.parse_args()
    try:
        p = Path(args.capture).resolve(strict=True)
        if not p.is_file() or not 0 < p.stat().st_size <= MAX_CAPTURE:
            raise ValueError("capture limit")
        cmd = [args.tshark, "-n", "-r", str(p), "-Y", "ftdi-ft", "-T", "fields",
               "-E", "occurrence=a", "-E", "aggregator=,"]
        for field in FIELDS:
            cmd.extend(["-e", field])
        with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as rows:
            subprocess.run(cmd, check=True, stdout=rows, stderr=subprocess.DEVNULL, timeout=120)
            rows.seek(0)
            result = audit(rows)
        print(json.dumps(result, indent=2))
    except (OSError, ValueError, subprocess.SubprocessError):
        parser.exit(2, "FTDI audit failed: check capture, Decode As and tshark field support\n")

if __name__ == "__main__":
    main()
