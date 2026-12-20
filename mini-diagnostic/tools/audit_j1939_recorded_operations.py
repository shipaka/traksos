"""Offline diagnostic-operation audit of existing heavy-vehicle text captures.

Counts observed requests, messages, announcements and narrowly associated ACKs.
Does not generate messages, replay captures, identify controllers, or open CAN.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re

DM = {0xFECA: "DM1", 0xFECB: "DM2", 0xFECC: "DM3", 0xFED3: "DM11"}
CLEAR = {0xFECC, 0xFED3}
LIST = {0xFECA, 0xFECB}
MAX_BYTES = 1024**3
MAX_OPERATIONS = 100000
MAX_LINE = 128

# The first format is the exact notation found in the International source.
# Eight hexadecimal ID digits are width evidence, not separately recorded IDE.
CSV = re.compile(rb"(\d{1,12})\.(\d{1,9}),t([0-9A-Fa-f]{8})([0-9A-Fa-f]{0,16})")
CANDUMP = re.compile(rb"\((\d{1,12})\.(\d{1,9})\) ([A-Za-z0-9_.-]{1,32}) ([0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})#([0-9A-Fa-f]{0,16})")


def parse(line, source_format):
    line = line.rstrip(b"\r\n")
    if source_format == "international":
        m = CSV.fullmatch(line)
        if not m:
            raise ValueError("invalid International frame")
        seconds, fraction, raw_id, raw_data = m.groups()
        bus = "undeclared-single-source"
    elif source_format == "candump":
        m = CANDUMP.fullmatch(line)
        if not m:
            raise ValueError("invalid candump frame")
        seconds, fraction, bus, raw_id, raw_data = m.groups()
        bus = bus.decode("ascii")
    else:
        raise ValueError("unsupported format")
    ident = int(raw_id, 16)
    extended = len(raw_id) == 8
    if ident > (0x1FFFFFFF if extended else 0x7FF) or len(raw_data) % 2:
        raise ValueError("invalid ID or DLC")
    stamp = int(seconds)*10**9 + int(fraction.ljust(9, b"0"))
    return stamp, bus, ident, extended, bytes.fromhex(raw_data.decode("ascii"))


def fields(ident):
    pf = (ident >> 16) & 255
    pgn = (ident >> 8) & 0x3FFFF
    da = (ident >> 8) & 255 if pf < 240 else 255
    return (pgn & 0x3FF00 if pf < 240 else pgn), ident & 255, da


def audit(stream, source_format, *, window_ms=1000):
    """Review one ordered capture. Window is an offline association policy."""
    if type(window_ms) is not int or not 1 <= window_ms <= 10000:
        raise ValueError("review window")
    pgns, frames, requests, messages, announcements, acknowledgments = (Counter() for _ in range(6))
    operations = []
    pending = {}
    last = -1
    total_bytes = 0
    digest = hashlib.sha256()
    first = None
    ref = 0
    while True:
        line = stream.readline(MAX_LINE+1)
        if not line:
            break
        ref += 1
        total_bytes += len(line)
        if len(line) > MAX_LINE or total_bytes > MAX_BYTES:
            raise ValueError(f"input limit at line {ref}")
        digest.update(line)
        try:
            now, bus, ident, extended, data = parse(line, source_format)
        except ValueError as exc:
            raise ValueError(f"line {ref}: {exc}") from exc
        if now < last:
            raise ValueError(f"timestamp reversal at line {ref}")
        if first is None:
            first = now
        last = now
        frames[(bus, "extended_width" if extended else "standard_width")] += 1
        if not extended:
            continue
        pgn, sa, da = fields(ident)
        pgns[pgn] += 1
        if pgn in LIST:
            # A direct DM frame may be spontaneous. Never label it as a
            # targeted response, even when a read request occurs nearby.
            messages[(bus, DM[pgn], sa, "direct_frame")] += 1
        elif pgn in CLEAR:
            messages[(bus, DM[pgn], sa, "direct_pgn_not_request")] += 1
        elif pgn == 0xEC00 and len(data) == 8 and data[0] in (0x10, 0x20):
            target = int.from_bytes(data[5:8], "little")
            if target in DM:
                announcements[(bus, DM[target], sa, da)] += 1
        elif pgn == 0xEA00 and len(data) == 3:
            target = int.from_bytes(data, "little")
            if target not in DM:
                continue
            requests[(bus, DM[target], sa, da)] += 1
            if target not in CLEAR:
                continue
            if len(operations) >= MAX_OPERATIONS:
                raise ValueError("operation limit")
            item = dict(request_ref=ref, bus=bus, operation=DM[target],
                        requester=sa, destination=da, state="NO_MATCHED_ACK")
            operations.append(item)
            if da == 255:
                item["state"] = "GLOBAL_REQUEST_NO_ASSOCIATION"
                for key, (start, candidate) in list(pending.items()):
                    if (key[0] == bus and key[1] == sa and key[3] == target
                            and now-start <= window_ms*10**6):
                        candidate["state"] = "OVERLAPPING_GLOBAL_REQUEST"
                        pending.pop(key)
                continue
            if sa > 253 or da > 253 or sa == da:
                item["state"] = "INVALID_PEER"
                continue
            key = (bus, sa, da, target)
            previous = pending.get(key)
            if previous is not None and now-previous[0] <= window_ms*10**6:
                previous[1]["state"] = item["state"] = "OVERLAPPING_REQUESTS"
            pending[key] = (now, item)
        elif pgn == 0xEE00:
            # A new claim in the interval removes a same-address inference.
            if len(data) == 8:
                for key, (start, item) in list(pending.items()):
                    if (key[0] == bus and sa in key[1:3]
                            and now-start <= window_ms*10**6):
                        item["state"] = "ADDRESS_CLAIM_INTERRUPTION"
                        pending.pop(key)
        elif pgn == 0xE800 and len(data) == 8:
            target = int.from_bytes(data[5:8], "little")
            if target not in CLEAR:
                continue
            acknowledgments[(bus, DM[target], sa, da, data[0])] += 1
            # Narrow documented global ACK form, including the original
            # requester in byte 5. No matching from SA alone or a CAN mask.
            if (da != 255 or data[0] > 3 or data[1:4] != b"\xff\xff\xff"
                    or data[4] > 253):
                continue
            key = (bus, data[4], sa, target)
            entry = pending.pop(key, None)
            if entry is None:
                continue
            start, item = entry
            if now-start > window_ms*10**6 or item["state"] != "NO_MATCHED_ACK":
                continue
            item.update(ack_ref=ref, ack_control=data[0],
                        state=("POSITIVE_ACK_CANDIDATE" if data[0] == 0 else
                               "NONPOSITIVE_ACK_CANDIDATE"))
    if first is None:
        raise ValueError("empty capture")
    def rows(counter, headers):
        return [dict(zip(headers + ["count"], [*key, count]))
                for key, count in sorted(counter.items())]
    return dict(input_sha256=digest.hexdigest(), source_format=source_format,
                total_frames=ref, span_ns=last-first,
                frame_counts=rows(frames, ["bus", "width"]),
                pgn_counts=[dict(pgn=f"{n:05X}", count=c) for n, c in sorted(pgns.items())],
                diagnostic_requests=rows(requests, ["bus", "operation", "source", "destination"]),
                diagnostic_messages=rows(messages, ["bus", "operation", "source", "shape"]),
                tp_announcements=rows(announcements, ["bus", "operation", "source", "destination"]),
                clear_ack_frames=rows(acknowledgments, ["bus", "operation", "source", "destination", "control"]),
                clear_request_candidates=operations,
                controller_identity_verified=False, read_response_verified=False,
                clear_verified=False, profile_binding_allowed=False,
                live_read_allowed=False, live_clear_allowed=False)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path)
    parser.add_argument("--format", choices=("international", "candump"), required=True)
    parser.add_argument("--window-ms", type=int, default=1000)
    args = parser.parse_args()
    try:
        if not 0 < args.input.stat().st_size <= MAX_BYTES:
            raise ValueError("input size")
        with args.input.open("rb") as source:
            result = audit(source, args.format, window_ms=args.window_ms)
    except (OSError, ValueError) as exc:
        print(json.dumps(dict(state="INPUT_REJECTED", reason=str(exc))))
        return 2
    print(json.dumps(result, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
