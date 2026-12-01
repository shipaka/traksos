#!/usr/bin/env python3
"""Offline Autocom FTDI transcript extraction from a filtered USB capture.

The input must be a private capture of one selected device and one session.
Requires Wireshark/tshark with the FTDI dissector. No hardware access or replay.
The local private output directory contains lossless dissector payload chunks
and a separate, non-authoritative ASCII frame candidate transcript.
"""
import argparse
from collections import Counter
from decimal import Decimal, InvalidOperation
import json
from pathlib import Path
import re
import subprocess
import tempfile

MAX_CAPTURE = 256 * 1024 * 1024
MAX_ROWS = 1000000
MAX_FRAME = 8192
MAX_TOTAL = 16 * 1024 * 1024
MAX_FRAMES = 50000

class Framer:
    def __init__(self):
        self.pending = bytearray()
        self.start = None
        self.discard = False
        self.issues = Counter()

    def feed(self, chunk, timestamp, frame_number):
        frames = []
        for b in chunk:
            if b == 13:
                if self.pending and not self.discard:
                    frames.append((self.start, timestamp, frame_number, bytes(self.pending)))
                elif not self.discard:
                    self.issues["empty_terminator"] += 1
                self.pending.clear()
                self.start = None
                self.discard = False
                continue
            if self.discard:
                continue
            if b < 32 or b > 126 or (not self.pending and b != 42):
                self.issues["invalid_prefix_or_byte"] += 1
                self.pending.clear()
                self.start = None
                self.discard = True
                continue
            if len(self.pending) >= MAX_FRAME:
                self.issues["oversized_frame"] += 1
                self.pending.clear()
                self.start = None
                self.discard = True
                continue
            if not self.pending:
                self.start = timestamp
            self.pending.append(b)
        return frames

    def finish(self):
        if self.pending or self.discard:
            self.issues["unfinished_at_capture_end"] += 1
        self.pending.clear()
        self.discard = False
        self.start = None

def decode_hex(text):
    # tshark emits hex bytes, sometimes colon-separated; multiple field
    # occurrences are separated by a comma and stay in dissector order.
    result = bytearray()
    for part in text.split(","):
        compact = part.replace(":", "")
        if not compact or len(compact) % 2 or not re.fullmatch(r"[0-9A-Fa-f]+", compact):
            raise ValueError("Invalid byte sequence in tshark export")
        result.extend(bytes.fromhex(compact))
    return bytes(result)

def extract(rows, output, raw_output=None):
    streams = {d: Framer() for d in ("TX", "RX")}
    counts = Counter()
    total_bytes = previous_frame = 0
    previous_time = Decimal("-1")
    for row_index, line in enumerate(rows, 1):
        if row_index > MAX_ROWS:
            raise ValueError("Row limit exceeded")
        fields = line.rstrip("\r\n").split("\t")
        if len(fields) != 4:
            raise ValueError("Invalid tshark row")
        num, time, tx, rx = fields
        if not re.fullmatch(r"[0-9]{1,12}", num) or not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", time):
            raise ValueError("Invalid frame number or relative time")
        number = int(num)
        try:
            now = Decimal(time)
        except InvalidOperation as exc:
            raise ValueError("Invalid time") from exc
        if number <= previous_frame or now < previous_time or (bool(tx) == bool(rx)):
            raise ValueError("Ambiguous direction or packet order")
        previous_frame, previous_time = number, now
        direction = "TX" if tx else "RX"
        data = decode_hex(tx or rx)
        total_bytes += len(data)
        if total_bytes > MAX_TOTAL:
            raise ValueError("Payload size limit exceeded")
        counts[direction + "_packets"] += 1
        if any(b < 32 or b > 126 for b in data if b != 13):
            counts[direction + "_non_ascii_chunks"] += 1
        if raw_output is not None:
            # Preserve the entire observed payload, not just CR-delimited text.
            # No assumption about binary headers or embedded CAN frames.
            raw_output.write(json.dumps({"direction": direction,
                "time_s": time, "packet": number, "hex": data.hex()},
                separators=(",", ":")) + "\n")
        for start, end, packet, frame in streams[direction].feed(data, time, number):
            counts[direction + "_frames"] += 1
            if counts["TX_frames"] + counts["RX_frames"] > MAX_FRAMES:
                raise ValueError("Frame count limit exceeded")
            output.write(json.dumps({"direction": direction, "start_s": start,
                "end_s": end, "end_packet": packet,
                "ascii": frame.decode("ascii")}, ensure_ascii=True) + "\n")
    for direction, stream in streams.items():
        stream.finish()
        for issue, count in stream.issues.items():
            counts[direction + "_" + issue] += count
    return {"counts": dict(counts), "bytes": total_bytes,
            "raw_chunks_preserved": raw_output is not None,
            "ascii_frames_are_candidates": True,
            "complete_session_proven": False, "ecu_read_verified": False}

def run(args):
    capture = Path(args.capture).resolve(strict=True)
    if not capture.is_file() or not 0 < capture.stat().st_size <= MAX_CAPTURE:
        raise ValueError("Capture must be nonempty and <= 256 MiB")
    out = Path(args.output).resolve()
    if out.exists():
        raise ValueError("Use a new private directory")
    out.mkdir(parents=True, mode=0o700)
    tx = "ftdi-ft.if_a_tx_payload"
    rx = "ftdi-ft.if_a_rx_payload"
    # The input must already have been filtered to a single USB device.
    command = [args.tshark, "-n", "-r", str(capture), "-Y", f"{tx} || {rx}",
               "-T", "fields", "-E", "occurrence=a", "-E", "aggregator=,",
               "-e", "frame.number", "-e", "frame.time_relative", "-e", tx, "-e", rx]
    transcript = out / "private-transcript.jsonl"
    raw_chunks = out / "private-payload-chunks.jsonl"
    try:
        with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as rows:
            subprocess.run(command, check=True, stdout=rows, timeout=120)
            rows.seek(0)
            with transcript.open("x", encoding="utf-8") as output, raw_chunks.open("x", encoding="utf-8") as raw:
                result = extract(rows, output, raw)
        if result["bytes"] == 0:
            raise ValueError("No FTDI channel A payload; check capture and Decode As")
        result["warning"] = "Private raw frames may contain vehicle identifiers. Do not publish. No replay or ECU compatibility inferred."
        (out / "summary.json").write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    except Exception:
        transcript.unlink(missing_ok=True)
        raw_chunks.unlink(missing_ok=True)
        raise
    print(out / "summary.json")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", help="Previously filtered single-device pcapng")
    parser.add_argument("--output", required=True)
    parser.add_argument("--tshark", default="tshark")
    args = parser.parse_args()
    try:
        run(args)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        parser.exit(2, f"Extraction failed: {type(exc).__name__}: {exc}\n")

if __name__ == "__main__":
    main()
