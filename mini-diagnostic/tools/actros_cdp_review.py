"""Private, offline CDP+ USBPcap review. No transport, pin selection or replay."""
import argparse
from collections import Counter
import json
from pathlib import Path
import struct

from extract_autocom_ftdi import Framer, MAX_CAPTURE, MAX_FRAMES, MAX_ROWS, MAX_TOTAL

USB = struct.Struct("<HQIHBHHBBI")
# Only the observed CDP+ USB layout. Other adapters must be reviewed separately.
CONFIG = bytes.fromhex("09022000010100a0310904000002ffffff020705810240000007050202400000")
PREFIX = {"*644": 2, "*64B": 2, "*608": 1, "*609": 3, "*607": 1}


def exact(stream, size):
    data = stream.read(size)
    if len(data) != size:
        raise ValueError("Truncated capture")
    return data


def packets(stream):
    header = exact(stream, 24)
    if header[:8] != bytes.fromhex("d4c3b2a102000400") or int.from_bytes(header[20:], "little") != 249:
        raise ValueError("Expected little-endian microsecond USBPcap .pcap")
    previous = start = None
    number = 0
    while record := stream.read(16):
        number += 1
        if number > MAX_ROWS or len(record) != 16:
            raise ValueError("Invalid packet count or record header")
        sec, usec, length, original = struct.unpack("<4I", record)
        if length != original or not USB.size <= length <= 65535 or usec >= 1000000:
            raise ValueError("Invalid or truncated USB packet")
        stamp = sec * 1000000 + usec
        if previous is not None and stamp < previous:
            raise ValueError("Non-monotonic capture")
        if start is None:
            start = stamp
        previous = stamp
        data = exact(stream, length)
        n, _, status, _, info, bus, dev, ep, kind, size = USB.unpack_from(data)
        if not USB.size <= n <= length or size != length - n:
            raise ValueError(f"Bad USB length at {number}")
        yield number, stamp - start, (bus, dev), ep, kind, info, status, data[n:]


def chunks(stream):
    devices = {}
    total = 0
    for frame, us, key, ep, kind, info, status, data in packets(stream):
        if kind == 2 and ep == 128 and info & 1 and not status:
            if data[:2] == b"\x12\x01" and len(data) == 18:
                devices.pop(key, None)
                if data[8:12] == bytes.fromhex("0304dad6"):
                    devices[key] = (frame, False)
            elif key in devices and data[:2] == b"\x09\x02":
                devices[key] = (devices[key][0], data == CONFIG)
            continue
        if key not in devices or kind != 3 or not data:
            continue
        generation, configured = devices[key]
        if not configured:
            raise ValueError("Unsupported or missing CDP+ configuration")
        if ep == 129 and info & 1:
            if status or len(data) % 64 == 1:
                raise ValueError("Invalid FTDI completion")
            # A single URB can contain several USB packets, each with status.
            data = b"".join(data[j+2:j+64] for j in range(0, len(data), 64))
            direction = "rx"
        elif ep == 2 and not info & 1:
            direction = "tx"
        else:
            raise ValueError("Unexpected USB endpoint or direction")
        if data:
            total += len(data)
            if total > MAX_TOTAL:
                raise ValueError("Payload limit exceeded")
            yield (*key, generation), direction, frame, us, data


def decode(request, reply):
    fields = request.split("_")
    index = PREFIX.get(fields[0])
    if index is None:
        return {"result": "other"}
    if ((index == 2 and fields[1:2] != ["07"]) or
            (index == 3 and fields[1:3] != ["114", "3"])):
        return {"result": "unknown_profile"}
    try:
        if any(len(x) != 2 or not x.isalnum() for x in fields[index:]):
            raise ValueError
        data = bytes.fromhex("".join(fields[index:]))
    except ValueError:
        return {"result": "invalid_header"}
    if len(data) < 4 or data[0] != 0x80 + len(data) - 3 or data[0] > 0xBF or data[2] != 0xF2:
        return {"result": "invalid_header"}
    sid = data[3]
    row = dict(target=f"{data[1]:02X}", service=f"{sid:02X}", prefix="_".join(fields[:index]),
               result="unclassified")
    if reply == "*!":
        return dict(row, result="adapter_error")
    if fields[0] in ("*644", "*64B", "*607"):
        return dict(row, result="adapter_status")
    try:
        values = reply[1:].split()
        if not reply.startswith("*") or not values or not all(v.isdigit() for v in values):
            raise ValueError
        raw = bytes(map(int, values))
    except ValueError:
        return dict(row, result="invalid_reply")
    if raw[0] == 0x7F and len(raw) >= 3 and raw[1] == sid:
        return dict(row, result="negative", nrc=raw[2])
    if fields[0] == "*609" and sid == 0xA1:
        if len(raw) < 6 or raw[0] != len(raw) or raw[1] != 0xE1 or (len(raw)-2) % 4:
            return dict(row, result="unverified_layout")
        groups = [raw[j:j+4] for j in range(2, len(raw), 4)]
        candidates = [f"{a:02d}{b:02d}" for a,b,_,_ in groups if a < 100 and b < 100]
        return dict(row, result="a1_hypothesis", candidates=candidates,
                    groups=[g.hex().upper() for g in groups])
    if fields[0] != "*608" or raw[0] != sid + 0x40:
        return row
    if sid == 0x18 and len(raw) >= 2 and len(raw) == 2 + raw[1]*3:
        return dict(row, result="dtc_list", records=[
            {"hex": raw[j:j+2].hex().upper(), "status": raw[j+2]}
            for j in range(2, len(raw), 3)])
    if sid == 0x14:
        return dict(row, result="clear_ack_only")
    echo = {0x21: 1, 0x22: 2}.get(sid)
    if echo and len(data) >= 4+echo and len(raw) > 1+echo and data[4:4+echo] == raw[1:1+echo]:
        return dict(row, result="data", identifier=data[4:4+echo].hex().upper())
    if sid == 0x17 and len(data) == 6 and len(raw) >= 5 and raw[1] == 1 and raw[2:4] == data[4:6]:
        return dict(row, result="dtc_detail", code=raw[2:4].hex().upper())
    return row


def sessions(rows):
    """Describe observed exchanges, never infer a route from a USB address."""
    result = []
    active = {}
    for row in rows:
        if "target" not in row:
            continue
        key = row["usb"]
        target = row["target"]
        prefix = row["prefix"]
        opening = prefix in ("*644_07", "*64B_07")
        if opening or key not in active or active[key]["target"] != target:
            item = dict(usb=key, target=target, start_us=row["time_us"],
                        first=row["tx_end"], init=prefix if opening else None,
                        close_seen=False, services=[], identifiers=[], errors=0)
            active[key] = item
            result.append(item)
        item = active[key]
        item["last"] = row["rx_end"]
        item["end_us"] = row["time_us"] + row["duration_us"]
        if row["service"] not in item["services"]:
            item["services"].append(row["service"])
        if row["result"] == "adapter_error":
            item["errors"] += 1
        if row.get("identifier") and row["identifier"] not in item["identifiers"]:
            item["identifiers"].append(row["identifier"])
        if row["result"] == "clear_ack_only":
            item["clear_ack_frame"] = row["rx_end"]
        if row["result"] == "a1_hypothesis":
            if "clear_ack_frame" in item and "before_a1" in item:
                item.setdefault("first_reread_unchanged", item["before_a1"] == row["groups"])
            elif "clear_ack_frame" not in item:
                item["before_a1"] = row["groups"]
        if prefix == "*607" and row["service"] == "82":
            item["close_seen"] = True
            del active[key]
    return result


def review(parts):
    streams, pending, rows = {}, {}, []
    for key, direction, frame, us, payload in parts:
        name = (key, direction)
        if name not in streams:
            if len(streams) >= 256:
                raise ValueError("Too many USB sessions")
            streams[name] = Framer()
        for start, end, packet, line in streams[name].feed(payload, us, frame):
            text = line.decode("ascii")
            if direction == "tx":
                if key in pending:
                    raise ValueError("Overlapping requests")
                pending[key] = (start, packet, text)
            else:
                if key not in pending or len(rows) >= MAX_FRAMES // 2:
                    raise ValueError("Orphan response or pair limit exceeded")
                when, tx_frame, request = pending.pop(key)
                rows.append(dict(usb=key, time_us=when, tx_end=tx_frame, rx_end=packet,
                                 duration_us=end-when, request=request, reply=text,
                                 **decode(request, text)))
    for framer in streams.values():
        framer.finish()
        if framer.issues:
            raise ValueError("Malformed or incomplete ASCII stream")
    if pending or not rows:
        raise ValueError("Incomplete or missing CDP+ exchange")
    return {"pairs": len(rows), "sessions": sessions(rows), "targets": dict(Counter(r["target"] for r in rows if "target" in r)),
            "results": dict(Counter(r["result"] for r in rows)), "exchanges": rows}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        if not args.capture.is_file() or args.capture.stat().st_size > MAX_CAPTURE:
            raise ValueError("Expected a regular file up to 256 MiB")
        with args.capture.open("rb") as stream:
            report = review(chunks(stream))
        args.output.mkdir(mode=0o700, parents=True, exist_ok=False)
        with (args.output / "private-review.json").open("x", encoding="utf-8") as out:
            json.dump(report, out, indent=2)
        print(report["pairs"], report["targets"], report["results"])
    except (ValueError, OSError) as exc:
        parser.exit(2, f"Review failed: {exc}\n")


if __name__ == "__main__":
    main()
