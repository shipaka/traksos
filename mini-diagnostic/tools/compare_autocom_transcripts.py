#!/usr/bin/env python3
"""Compare two private Autocom ASCII transcripts without replay or raw export.
Windows describe recorded ordering only, not verified request/response pairing.
"""
import argparse
from collections import Counter
from decimal import Decimal
import json
from pathlib import Path
import re
from autocom_command_census import tx_family, rx_family, MAX_BYTES, MAX_ROWS

def load(lines):
    frames = []
    used = 0
    prev_packet = 0
    prev_end = Decimal("-1")
    for line in lines:
        used += len(line.encode("utf-8"))
        if len(frames) >= MAX_ROWS or used > MAX_BYTES:
            raise ValueError("input limit")
        row = json.loads(line)
        if not isinstance(row, dict):
            raise ValueError("invalid row")
        d, raw, packet, start, end = (row.get(k) for k in
            ("direction", "ascii", "end_packet", "start_s", "end_s"))
        if d not in ("TX", "RX") or not isinstance(raw, str) or not re.fullmatch(r"\*[ -~]{1,8191}", raw):
            raise ValueError("invalid frame")
        if type(packet) is not int or packet < 1:
            raise ValueError("invalid packet")
        if not all(isinstance(t, str) and re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", t) for t in (start, end)):
            raise ValueError("invalid time")
        start, end = Decimal(start), Decimal(end)
        if start > end or packet < prev_packet or end < prev_end:
            raise ValueError("invalid order")
        prev_packet, prev_end = packet, end
        frames.append((d, raw, start, end))
    if not frames:
        raise ValueError("empty transcript")
    return frames

def windows(frames):
    result = []
    flags = Counter()
    current = None
    prior_end = None
    for direction, raw, start, end in frames:
        if prior_end is not None and start < prior_end:
            flags["overlapping_frame_intervals"] += 1
        prior_end = end
        if direction == "TX":
            if current is not None:
                result.append(current)
            current = {"tx":raw, "end":end, "rx":[]}
        elif current is None:
            flags["rx_before_first_tx"] += 1
        else:
            current["rx"].append((raw, start, end))
            if start < current["end"]:
                flags["rx_started_before_tx_completed"] += 1
    if current is not None:
        result.append(current)
    if not result:
        flags["no_tx"] += 1
    flags["windows_without_rx"] = sum(not w["rx"] for w in result)
    flags["windows_with_multiple_rx"] = sum(len(w["rx"]) > 1 for w in result)
    return result, dict(flags)

def latency(windows):
    # Not ECU latency: first observed RX frame start minus TX frame end.
    values = sorted((w["rx"][0][1] - w["end"]) * 1000 for w in windows
                    if w["rx"] and w["rx"][0][1] >= w["end"])
    if not values:
        return None
    n = len(values)
    median = values[n//2] if n%2 else (values[n//2-1] + values[n//2])/2
    return {"samples":n, "min_ms":float(values[0]), "median_ms":float(median),
            "max_ms":float(values[-1])}

def compare(usb_lines, spp_lines):
    usb, uflags = windows(load(usb_lines))
    spp, sflags = windows(load(spp_lines))
    ua = [tx_family(w["tx"]) for w in usb]
    sa = [tx_family(w["tx"]) for w in spp]
    same_order = bool(ua) and ua == sa
    rows = Counter()
    if same_order:
        for a,b in zip(usb,spp):
            rows["paired_by_position_only"] += 1
            rows["exact_tx_equal"] += a["tx"] == b["tx"]
            ar,br = [r[0] for r in a["rx"]], [r[0] for r in b["rx"]]
            rows["rx_shape_equal"] += [rx_family(r) for r in ar] == [rx_family(r) for r in br]
            rows["nonempty_exact_rx_equal"] += bool(ar) and ar == br
    def summary(w, families, flags):
        return {"tx_windows":len(w), "tx_families":dict(Counter(families)),
                "flags":flags, "observed_first_rx_gap":latency(w)}
    return {"schema":1,"usb":summary(usb,ua,uflags),"spp":summary(spp,sa,sflags),
            "same_tx_family_order":same_order,"position_comparison":dict(rows),
            "comparison_scope":"recorded_order_only",
            "same_device_proven":False,"complete_session_proven":False,
            "ecu_read_verified":False,"vehicle_io":False,"raw_payload_exported":False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("usb")
    parser.add_argument("spp")
    args = parser.parse_args()
    try:
        paths = [Path(args.usb), Path(args.spp)]
        if any(not p.is_file() or not 0 < p.stat().st_size <= MAX_BYTES for p in paths):
            raise ValueError("input size")
        if paths[0].samefile(paths[1]):
            raise ValueError("independent files required")
        with paths[0].open(encoding="utf-8") as usb, paths[1].open(encoding="utf-8") as spp:
            print(json.dumps(compare(usb,spp),indent=2))
    except (OSError,ValueError):
        parser.exit(2,"Comparison failed: invalid or unreadable independent transcripts\n")

if __name__ == "__main__":
    main()
