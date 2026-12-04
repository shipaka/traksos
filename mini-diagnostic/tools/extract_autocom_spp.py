#!/usr/bin/env python3
"""Offline extraction of one explicitly selected Bluetooth SPP connection.
Input is a private tshark TSV or an already isolated capture. No hardware I/O.
Output transcript uses the same schema as extract_autocom_ftdi.py.
"""
import argparse
from collections import Counter
from decimal import Decimal
import json
from pathlib import Path
import re
import subprocess
import tempfile
from extract_autocom_ftdi import Framer, MAX_CAPTURE, MAX_ROWS, MAX_TOTAL, MAX_FRAMES

FIELDS = ("frame.number", "frame.time_relative", "frame.cap_len", "frame.len",
          "bthci_acl.chandle", "bthci_acl.connect_in", "bthci_acl.src.bd_addr",
          "bthci_acl.dst.bd_addr", "btrfcomm.dlci", "btrfcomm.len", "btspp.data")
MAC = re.compile(r"[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2}){5}")

def uint(text, maximum):
    if not re.fullmatch(r"(?:[0-9]{1,12}|0[xX][0-9A-Fa-f]{1,8})", text):
        raise ValueError("invalid numeric field")
    value = int(text, 16 if text.lower().startswith("0x") else 10)
    if not 0 <= value <= maximum:
        raise ValueError("numeric limit")
    return value

def extract(rows, output, host, adapter, handle, connection, dlci):
    if not MAC.fullmatch(host) or not MAC.fullmatch(adapter) or host.lower() == adapter.lower():
        raise ValueError("distinct addresses required")
    if not 0 <= handle <= 0xEFF or not 1 <= connection <= 10**12 or not 2 <= dlci <= 61:
        raise ValueError("invalid selected connection")
    host, adapter = host.lower(), adapter.lower()
    streams = {d: Framer() for d in ("TX", "RX")}
    counts = Counter()
    total_bytes = previous = 0
    last_time = Decimal("-1")
    for line in rows:
        counts["rows"] += 1
        if counts["rows"] > MAX_ROWS:
            raise ValueError("row limit")
        fields = line.rstrip("\r\n").split("\t")
        if len(fields) != len(FIELDS):
            raise ValueError("invalid row")
        num, time, cap, length, h, start, src, dst, channel, declared, payload = fields
        number = uint(num, 10**12)
        if not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", time):
            raise ValueError("invalid time")
        now = Decimal(time)
        if number <= previous or now < last_time:
            raise ValueError("packet order")
        previous, last_time = number, now
        if uint(h, 0xEFF) != handle or uint(start, 10**12) != connection or number <= connection:
            raise ValueError("mixed or unverified connection epoch")
        if uint(channel, 63) != dlci:
            raise ValueError("mixed channel")
        pair = (src.lower(), dst.lower())
        if pair == (host, adapter):
            direction = "TX"
        elif pair == (adapter, host):
            direction = "RX"
        else:
            raise ValueError("unexpected endpoints")
        if uint(cap, MAX_CAPTURE) != uint(length, MAX_CAPTURE):
            raise ValueError("truncated packet")
        # Reject multiple field occurrences; their association is not established by flat TSV.
        if not re.fullmatch(r"(?:[0-9A-Fa-f]{2})+|[0-9A-Fa-f]{2}(?::[0-9A-Fa-f]{2})+", payload):
            raise ValueError("ambiguous or invalid payload")
        data = bytes.fromhex(payload.replace(":", ""))
        if len(data) != uint(declared, 65535):
            raise ValueError("SPP payload length mismatch")
        total_bytes += len(data)
        if total_bytes > MAX_TOTAL:
            raise ValueError("payload limit")
        counts[direction + "_packets"] += 1
        counts[direction + "_non_ascii_or_control_bytes"] += sum(b != 13 and not 32 <= b <= 126 for b in data)
        for begin, end, packet, frame in streams[direction].feed(data, time, number):
            counts[direction + "_frames"] += 1
            if counts["TX_frames"] + counts["RX_frames"] > MAX_FRAMES:
                raise ValueError("frame limit")
            output.write(json.dumps({"direction":direction, "start_s":begin,
                "end_s":end, "end_packet":packet, "ascii":frame.decode("ascii")}) + "\n")
    if not counts["rows"]:
        raise ValueError("no selected SPP payload")
    for direction, stream in streams.items():
        stream.finish()
        for issue, count in stream.issues.items():
            counts[direction + "_" + issue] += count
    return {"schema":1, "transport":"BLUETOOTH_SPP", "counts":dict(counts),
            "bytes":total_bytes, "complete_session_proven":False,
            "ecu_read_verified":False, "vehicle_io":False,
            "warning":"Text transcript is private and may omit binary or damaged data."}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", help="Private capture of exactly one selected connection")
    parser.add_argument("--host", required=True, help="Local Bluetooth address")
    parser.add_argument("--adapter", required=True, help="Selected VCI Bluetooth address")
    parser.add_argument("--handle", required=True, type=lambda s: uint(s, 0xEFF))
    parser.add_argument("--connection-frame", required=True, type=lambda s: uint(s, 10**12))
    parser.add_argument("--dlci", required=True, type=lambda s: uint(s, 63))
    parser.add_argument("--output", required=True)
    parser.add_argument("--tshark", default="tshark")
    args = parser.parse_args()
    transcript = None
    try:
        p = Path(args.capture).resolve(strict=True)
        if not p.is_file() or not 0 < p.stat().st_size <= MAX_CAPTURE:
            raise ValueError("capture limit")
        out = Path(args.output).resolve()
        out.mkdir(mode=0o700, parents=True, exist_ok=False)
        transcript = out / "private-transcript.jsonl"
        cmd = [args.tshark, "-n", "-r", str(p), "-Y", "btspp.data",
               "-T", "fields", "-E", "occurrence=a", "-E", "aggregator=,"]
        for field in FIELDS:
            cmd.extend(["-e", field])
        with tempfile.TemporaryFile(mode="w+t", encoding="utf-8") as rows:
            subprocess.run(cmd, check=True, stdout=rows, stderr=subprocess.DEVNULL, timeout=120)
            rows.seek(0)
            with transcript.open("x", encoding="utf-8") as output:
                result = extract(rows, output, args.host, args.adapter, args.handle,
                                 args.connection_frame, args.dlci)
        (out / "summary.json").write_text(json.dumps(result, indent=2)+"\n", encoding="utf-8")
    except (OSError, ValueError, subprocess.SubprocessError):
        if transcript is not None:
            transcript.unlink(missing_ok=True)
        parser.exit(2, "SPP extraction failed: check isolated capture, fields and connection selection\n")

if __name__ == "__main__":
    main()
