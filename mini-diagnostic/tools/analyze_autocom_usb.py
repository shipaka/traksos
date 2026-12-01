"""Offline CDP+ capture analysis. Never opens a device or transmits bytes."""
import argparse
from collections import Counter
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import re
import shutil
import subprocess

MAX_CAPTURE = 128 * 1024 * 1024
MAX_TEXT = 16 * 1024 * 1024
MAX_FRAMES = 20000
MAX_FRAME = 4096
FIELDS = ("frame.time_relative", "ftdi-ft.if_a_tx_payload", "ftdi-ft.if_a_rx_payload")

def tshark_args(exe, capture, bus, device):
    if not 0 <= bus <= 65535 or not 1 <= device <= 127:
        raise ValueError("Invalid USB bus/device")
    # Require explicit device, FTDI channel A, and already dissected payload.
    # No automatic fallback to unrelated USB devices or unstripped raw USB bytes.
    display = (f"usb.bus_id == {bus} && usb.device_address == {device} && "
               "(ftdi-ft.if_a_tx_payload || ftdi-ft.if_a_rx_payload)")
    return [exe, "-n", "-r", str(capture), "-Y", display, "-T", "fields",
            "-E", "separator=/t", "-E", "occurrence=a", "-E", "aggregator=,"] + [
                item for field in FIELDS for item in ("-e", field)]

def analyze(rows):
    pending = {"TX": bytearray(), "RX": bytearray()}
    frames = Counter()
    unknown = Counter()
    issues = Counter()
    bytes_seen = Counter()
    count = 0
    previous = Decimal("-1")
    last_tx = None
    latencies = []
    # Summary deliberately contains no payload, serial number, VIN, or executable sequence.
    for row_number, row in enumerate(rows, 1):
        if row_number > MAX_FRAMES * 4:
            raise ValueError("Row limit exceeded")
        cols = row.rstrip("\r\n").split("\t")
        if len(cols) != 3:
            raise ValueError(f"Invalid columns at row {row_number}")
        try:
            now = Decimal(cols[0])
        except InvalidOperation as exc:
            raise ValueError(f"Invalid timestamp at row {row_number}") from exc
        if not now.is_finite() or now < 0 or now < previous or now > 86400:
            raise ValueError(f"Invalid time order at row {row_number}")
        previous = now
        if cols[1] and cols[2]:
            raise ValueError(f"Ambiguous direction at row {row_number}")
        for direction, field in zip(("TX", "RX"), cols[1:]):
            if not field:
                continue
            for part in field.split(","):
                if not re.fullmatch(r"(?:[0-9a-fA-F]{2}:)*[0-9a-fA-F]{2}|(?:[0-9a-fA-F]{2})+", part):
                    raise ValueError(f"Invalid FTDI HEX at row {row_number}")
                data = bytes.fromhex(part.replace(":", ""))
                bytes_seen[direction] += len(data)
                if sum(bytes_seen.values()) > MAX_TEXT:
                    raise ValueError("Payload limit exceeded")
                buf = pending[direction]
                for b in data:
                    if b == 42:
                        if buf:
                            issues["interrupted_frame"] += 1
                        buf.clear()
                        buf.append(b)
                    elif not buf:
                        issues["outside_frame_bytes"] += 1
                    elif b == 13:
                        count += 1
                        if count > MAX_FRAMES:
                            raise ValueError("Frame limit exceeded")
                        body = buf[1:].decode("ascii")
                        buf.clear()
                        frames[direction] += 1
                        if direction == "TX":
                            match = re.fullmatch(r"([0-9a-fA-F]{3})(?:_[ -~]*)?", body)
                            if match:
                                cmd = match.group(1).upper()
                                unknown[cmd] += 1
                            else:
                                issues["unrecognized_tx_envelope"] += 1
                            if last_tx is not None:
                                issues["tx_without_intervening_rx"] += 1
                            last_tx = now
                        elif last_tx is not None:
                            # Only first RX envelope after a TX; not a verified request/reply association.
                            latencies.append(int((now-last_tx)*1000))
                            last_tx = None
                        else:
                            issues["rx_without_preceding_tx"] += 1
                    elif 32 <= b <= 126 and len(buf) < MAX_FRAME:
                        buf.append(b)
                    else:
                        issues["invalid_or_oversized_frame"] += 1
                        buf.clear()
    for buf in pending.values():
        if buf:
            issues["incomplete_final_frame"] += 1
    if last_tx is not None:
        issues["tx_without_intervening_rx"] += 1
    return {"scope": "offline FTDI envelopes; not ECU responses or verified command semantics",
            "frames": dict(frames), "bytes": dict(bytes_seen),
            "tx_command_counts": dict(sorted(unknown.items())), "issues": dict(issues),
            "first_rx_after_tx_ms": {"count": len(latencies), "min": min(latencies, default=None),
                                     "max": max(latencies, default=None)},
            "evidence_complete": False,
            "note": "Check raw capture privately. USB evidence does not establish Bluetooth support."}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("--bus", required=True, type=int)
    parser.add_argument("--device", required=True, type=int)
    args = parser.parse_args()
    exe = shutil.which("tshark")
    if not exe:
        parser.error("TShark not found")
    if not args.capture.is_file() or args.capture.stat().st_size > MAX_CAPTURE:
        parser.error("Capture missing or exceeds 128 MiB")
    try:
        # Keep memory bounded; temp output remains local and is deleted.
        import tempfile
        with tempfile.TemporaryFile(mode="w+b") as output:
            result = subprocess.run(tshark_args(exe, args.capture, args.bus, args.device),
                                    stdout=output, stderr=subprocess.PIPE, timeout=60, check=True)
            if output.tell() > MAX_TEXT:
                raise ValueError("Dissected output exceeds limit")
            output.seek(0)
            report = analyze(line.decode("ascii") for line in output)
        if not report["frames"]:
            raise ValueError("No complete FTDI envelopes. Check device, Decode As FTDI, and capture.")
        print(json.dumps(report, indent=2, ensure_ascii=False))
    except (ValueError, UnicodeError, OSError, subprocess.SubprocessError) as exc:
        parser.error(f"Analysis failed: {type(exc).__name__}. Check capture and FTDI dissection.")

if __name__ == "__main__":
    main()
