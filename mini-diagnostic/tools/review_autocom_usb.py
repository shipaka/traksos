#!/usr/bin/env python3
"""Offline review of a user-owned USBPcap/usbmon recording.

Requires tshark. Reads files only; does not open a serial port, attach to
hardware, transmit, decode relay settings or generate a replay script.
The filtered capture stays local. The JSON summary contains counts only.
"""
import argparse
import collections
import hashlib
import json
from pathlib import Path
import re
import subprocess
import tempfile

MAX_CAPTURE = 256 * 1024 * 1024
MAX_ROWS = 1000000

def bounded_int(value, low, high):
    if not re.fullmatch(r"[0-9]{1,5}", value):
        raise ValueError("Expected decimal bus/device address")
    number = int(value)
    if not low <= number <= high:
        raise ValueError("Address outside range")
    return number

def fields_command(tshark, capture, selector):
    return [tshark, "-n", "-r", str(capture), "-Y", selector,
            "-T", "fields", "-E", "occurrence=f", "-e", "frame.number",
            "-e", "usb.endpoint_address", "-e", "usb.transfer_type",
            "-e", "frame.cap_len", "-e", "frame.len"]

def summarize(lines):
    endpoints = collections.Counter()
    transfer_types = collections.Counter()
    truncated = invalid = total = 0
    for line in lines:
        total += 1
        if total > MAX_ROWS:
            raise ValueError("Too many packets")
        row = line.rstrip("\r\n").split("\t")
        if len(row) != 5:
            invalid += 1
            continue
        _, endpoint, kind, captured, original = row
        try:
            ep = int(endpoint, 16) if endpoint.lower().startswith("0x") else int(endpoint)
            typ = int(kind, 16) if kind.lower().startswith("0x") else int(kind)
            cap, length = int(captured), int(original)
            if not (0 <= ep <= 255 and 0 <= typ <= 255 and 0 <= cap <= length):
                raise ValueError
        except ValueError:
            invalid += 1
            continue
        endpoints[f"0x{ep:02x}"] += 1
        transfer_types[f"0x{typ:02x}"] += 1
        truncated += int(cap < length)
    return {"packets": total, "endpoints": dict(sorted(endpoints.items())),
            "transfer_types": dict(sorted(transfer_types.items())),
            "truncated_frames": truncated, "unclassified_rows": invalid,
            "complete_session_proven": False}

def digest(path):
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(1024 * 1024), b""):
            h.update(chunk)
    return h.hexdigest()

def run(args):
    capture = Path(args.capture).resolve(strict=True)
    if not capture.is_file() or not 0 < capture.stat().st_size <= MAX_CAPTURE:
        raise ValueError("Capture must be a nonempty file <= 256 MiB")
    bus = bounded_int(args.bus, 0, 65535)
    device = bounded_int(args.device, 1, 127)
    selector = f"usb.bus_id == {bus} && usb.device_address == {device}"
    out = Path(args.output).resolve()
    if out.exists() or out == capture:
        raise ValueError("Use a new output directory")
    out.mkdir(parents=True, mode=0o700)
    # No shell interpolation. Only numeric display-filter arguments.
    filtered = out / "autocom-private.pcapng"
    subprocess.run([args.tshark, "-n", "-r", str(capture), "-Y", selector,
                    "-w", str(filtered), "-F", "pcapng"],
                   check=True, stdout=subprocess.DEVNULL, timeout=120)
    with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as rows:
        subprocess.run(fields_command(args.tshark, filtered, selector),
                       check=True, stdout=rows, timeout=120)
        rows.seek(0)
        result = summarize(rows)
    if result["packets"] == 0:
        filtered.unlink(missing_ok=True)
        raise ValueError("No matching USB packets; check bus and device address")
    result.update({"schema": 1, "origin": "USER_SELECTED_USB_CAPTURE",
                   "bus": bus, "device": device,
                   "filtered_sha256": digest(filtered),
                   "vehicle_io": False,
                   "warning": "Not ECU identification or proof of a complete session. "
                              "The local filtered capture may still contain vehicle identifiers. "
                              "Do not publish it; review privately before sharing."})
    summary = out / "summary.json"
    summary.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    print(summary)
    return 0

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture")
    parser.add_argument("--bus", required=True, help="USB bus ID in decimal")
    parser.add_argument("--device", required=True, help="USB device address in decimal")
    parser.add_argument("--output", required=True, help="New private output directory")
    parser.add_argument("--tshark", default="tshark")
    args = parser.parse_args()
    try:
        return run(args)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        # Never report raw packet payloads.
        parser.exit(2, f"Capture review failed: {type(exc).__name__}: {exc}\n")

if __name__ == "__main__":
    raise SystemExit(main())
