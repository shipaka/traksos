#!/usr/bin/env python3
"""Offline candump excerpt preparation for TrakSOS Android.

Select one explicitly named bus and a time window relative to its first frame.
Keep DM1/DM2, address claims, and all classical TP.CM/TP.DT frames (including
other PGNs). No transmission, guessed adapter protocol, or capture certification.
"""
import argparse
from decimal import Decimal
import json
from pathlib import Path
import re

MAX_FILE = 64 * 1024 * 1024
MAX_ROWS = 1000000
MAX_LINE = 512
MAX_ANDROID_ROWS = 512
MAX_ANDROID_CHARS = 16384
ROW = re.compile(r"^\(([0-9]{1,12}(?:\.[0-9]{1,9})?)\)\s+([A-Za-z0-9_.:-]{1,32})\s+(\S+)$")
CLASSIC = re.compile(r"^([0-9a-fA-F]{3}|[0-9a-fA-F]{8})#([0-9a-fA-F]{2,16})$")
TIME = re.compile(r"^[0-9]{1,12}(?:\.[0-9]{1,9})?$")


def prepare(rows, bus, start, end):
    if not re.fullmatch(r"[A-Za-z0-9_.:-]{1,32}", bus):
        raise ValueError("BUS")
    if not 0 <= start < end <= Decimal("999999999999"):
        raise ValueError("WINDOW")
    first = previous = None
    selected = retained = 0
    output = []
    chars = 0
    for i, line in enumerate(rows, 1):
        if i > MAX_ROWS or len(line) > MAX_LINE:
            raise ValueError("INPUT_LIMIT")
        if not line.strip():
            continue
        match = ROW.fullmatch(line.strip())
        if not match:
            raise ValueError("LOG_FORMAT")
        stamp, iface, frame = match.groups()
        if iface != bus:
            continue
        now = Decimal(stamp)
        if previous is not None and now < previous:
            raise ValueError("TIME_ORDER")
        previous = now
        if first is None:
            first = now
        elapsed = now - first
        if not start <= elapsed <= end:
            continue
        selected += 1
        match = CLASSIC.fullmatch(frame)
        if not match:
            raise ValueError("UNSUPPORTED_FRAME_IN_WINDOW")
        ident, data = match.groups()
        if len(data) % 2:
            raise ValueError("PAYLOAD")
        numeric = int(ident, 16)
        if len(ident) == 3:
            if numeric > 0x7ff:
                raise ValueError("CAN_ID")
            continue
        if numeric > 0x1fffffff:
            raise ValueError("CAN_ID")
        pf = (numeric >> 16) & 255
        pgn = (numeric >> 8) & 0x3ffff
        # Keep every classic transport message, not just DM announcements:
        # another transfer may invalidate an earlier session.
        if pf not in (0xEB, 0xEC) and pgn not in (0xFECA, 0xFECB, 0xEEFF):
            continue
        millis = int((elapsed-start)*1000)
        row = f"{millis} {ident.upper()} " + " ".join(
            data[j:j+2].upper() for j in range(0,len(data),2))
        chars += len(row) + 1
        retained += 1
        if retained > MAX_ANDROID_ROWS or chars > MAX_ANDROID_CHARS:
            raise ValueError("ANDROID_LIMIT_NARROW_WINDOW")
        output.append(row)
    if first is None or not output:
        raise ValueError("NO_DIAGNOSTIC_FRAMES")
    return "\n".join(output)+"\n", {
        "selected_bus": bus, "window_start_s": str(start), "window_end_s": str(end),
        "selected_frames": selected, "retained_frames": retained,
        "filtered_frames": selected-retained, "complete_session_proven": False,
        "ecu_read_verified": False, "warning": "Window boundaries may omit earlier or later transport frames. Keep private."
    }


def seconds(value):
    if not TIME.fullmatch(value):
        raise argparse.ArgumentTypeError("Use nonnegative decimal seconds")
    return Decimal(value)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input",type=Path)
    parser.add_argument("--bus",required=True)
    parser.add_argument("--start",type=seconds,required=True)
    parser.add_argument("--end",type=seconds,required=True)
    parser.add_argument("--output",type=Path,required=True)
    args = parser.parse_args()
    try:
        if not args.input.is_file() or not 0 < args.input.stat().st_size <= MAX_FILE:
            raise ValueError("INPUT_SIZE")
        if args.input.resolve() == args.output.resolve():
            raise ValueError("OUTPUT_EQUALS_INPUT")
        with args.input.open(encoding="utf-8") as f:
            data, summary = prepare(f,args.bus,args.start,args.end)
        with args.output.open("x",encoding="utf-8") as f:
            f.write(data)
        print(json.dumps(summary,ensure_ascii=True))
    except (OSError,ValueError,UnicodeError) as exc:
        parser.exit(2,"Preparation failed: "+str(exc).splitlines()[0][:100]+"\n")


if __name__ == "__main__":
    main()
