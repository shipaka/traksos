"""Export selected FTDI payloads from a successful Autocom USB capture.

Local, read-only analysis. No adapter access, command replay, or network.
Output contains private raw bytes (potential VIN/serial); never publish it.
Unknown binary bytes are retained, unlike ASCII-only envelope summaries.
"""
import argparse
from decimal import Decimal, InvalidOperation
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from analyze_autocom_usb import MAX_CAPTURE, MAX_TEXT, MAX_FRAMES, tshark_args
from autocom_capture_wizard import find_tshark
from autocom_usb_evidence_review import digest, discover_address, selector

MAX_ROWS = MAX_FRAMES * 4
MAX_CHUNK = 65536

def iter_records(rows):
    previous = Decimal("-1")
    total = 0
    for index, row in enumerate(rows, 1):
        if index > MAX_ROWS:
            raise ValueError("Row limit exceeded")
        cols = row.rstrip("\r\n").split("\t")
        if len(cols) != 3 or bool(cols[1]) == bool(cols[2]):
            raise ValueError(f"Missing/ambiguous direction at row {index}")
        try:
            now = Decimal(cols[0])
        except InvalidOperation as exc:
            raise ValueError(f"Invalid timestamp at row {index}") from exc
        if not now.is_finite() or not 0 <= now <= 86400 or now < previous:
            raise ValueError("Invalid time order")
        previous = now
        direction, field = ("TX", cols[1]) if cols[1] else ("RX", cols[2])
        for chunk in field.split(","):
            if not re.fullmatch(r"(?:[0-9A-Fa-f]{2}:)*[0-9A-Fa-f]{2}|(?:[0-9A-Fa-f]{2})+", chunk):
                raise ValueError("Invalid payload")
            data = bytes.fromhex(chunk.replace(":", ""))
            total += len(data)
            if not 0 < len(data) <= MAX_CHUNK or total > MAX_TEXT:
                raise ValueError("Payload limit exceeded")
            yield {"row": index, "t_s": str(now), "dir": direction, "hex": data.hex().upper()}

def export_rows(rows, target, bus, device, *, selection=None, capture_sha256=None):
    # Stage the whole result before writing the final file: do not leave a
    # misleading complete-looking transcript after parse or size errors.
    seen = set()
    count = 0
    with tempfile.TemporaryFile(mode="w+b") as staged:
        for record in iter_records(rows):
            seen.add(record["dir"])
            count += 1
            staged.write((json.dumps(record, separators=(",", ":"))+"\n").encode("ascii"))
            if staged.tell() > 3 * MAX_TEXT:
                raise ValueError("Export limit exceeded")
        if seen != {"TX", "RX"}:
            raise ValueError("Both TX and RX required")
        staged.seek(0)
        fd = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        try:
            with os.fdopen(fd, "wb") as out:
                meta = {"format":"TRAKSOS_CDP_USB_REFERENCE_V1", "bus":bus, "device":device,
                        "records":count, "source":"FTDI channel A dissected payload",
                        "verified_ecu":False, "replay_allowed":False}
                if selection is not None:
                    meta["selection"] = selection
                if capture_sha256 is not None:
                    meta["capture_sha256"] = capture_sha256
                out.write((json.dumps(meta, separators=(",", ":"))+"\n").encode("ascii"))
                while block := staged.read(65536):
                    out.write(block)
        except BaseException:
            Path(target).unlink(missing_ok=True)
            raise
    return count

def select_address(exe, capture, auto, bus, device):
    if auto:
        if bus is not None or device is not None:
            raise ValueError("Choose automatic or explicit USB selection, not both")
        return (*discover_address(exe, capture), "descriptor_candidate")
    if bus is None or device is None:
        raise ValueError("Specify both bus and device, or use --auto")
    selector(bus, device)
    return bus, device, "operator_selected"

def export_capture(exe, capture, target, *, auto=False, bus=None, device=None):
    original = digest(capture)
    bus, device, mode = select_address(exe, capture, auto, bus, device)
    with tempfile.TemporaryFile(mode="w+b") as rows:
        subprocess.run(tshark_args(exe, capture, bus, device),
                       stdout=rows, stderr=subprocess.PIPE, timeout=60, check=True)
        if rows.tell() > MAX_TEXT:
            raise ValueError("Input limit exceeded")
        if digest(capture) != original:
            raise ValueError("Capture changed during analysis")
        rows.seek(0)
        return export_rows((line.decode("ascii") for line in rows), target, bus, device,
                           selection=mode, capture_sha256=original.hex())

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("--bus", type=int)
    parser.add_argument("--device", type=int)
    parser.add_argument("--auto", action="store_true", help="Require a unique CDP+ USB descriptor candidate")
    parser.add_argument("--output", required=True, type=Path)
    args = parser.parse_args()
    exe = find_tshark()
    if not exe:
        parser.error("TShark not found")
    if not args.capture.is_file() or args.capture.stat().st_size > MAX_CAPTURE:
        parser.error("Capture missing or exceeds limit")
    if args.output.suffix.lower() != ".jsonl" or args.output.exists():
        parser.error("Choose a new private .jsonl file")
    try:
        count = export_capture(exe, args.capture, args.output, auto=args.auto,
                               bus=args.bus, device=args.device)
        print(f"Private reference exported: {count} payload chunks. Not a verified protocol or replay script.")
    except (ValueError, UnicodeError, OSError, subprocess.SubprocessError) as exc:
        parser.error(f"Reference export failed: {type(exc).__name__}")

if __name__ == "__main__":
    main()
