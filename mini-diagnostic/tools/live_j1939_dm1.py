"""Live receive-only J1939 single-frame DM1 monitor using a Linux SocketCAN adapter."""
import argparse
import json
import re
import socket
import struct
import subprocess
import time
from pathlib import Path

EFF = 0x80000000
RTR = 0x40000000
ERR = 0x20000000
DM1 = 0x00FECA00
FRAME = struct.Struct("=IB3x8s")

def validate_link(rows, interface):
    if not isinstance(rows, list) or len(rows) != 1:
        raise ValueError("Expected one real CAN interface")
    row = rows[0]
    info = row.get("linkinfo", {})
    data = info.get("info_data", {})
    if (row.get("ifname") != interface or info.get("info_kind") != "can"
            or "UP" not in row.get("flags", [])
            or "LISTEN-ONLY" not in data.get("ctrlmode", [])
            or "LOOPBACK" in data.get("ctrlmode", [])
            or data.get("state") in ("BUS-OFF", "STOPPED", "SLEEPING")):
        raise ValueError("Require a real UP CAN interface explicitly in LISTEN-ONLY mode")
    return data.get("bittiming", {}).get("bitrate")

def check_link(interface):
    if not re.fullmatch(r"[A-Za-z0-9_.-]{1,15}", interface) or interface.startswith("-"):
        raise ValueError("Invalid interface")
    result = subprocess.run(["ip", "-details", "-json", "link", "show", "dev", interface],
                            capture_output=True, text=True, timeout=5, check=True)
    return validate_link(json.loads(result.stdout), interface)

def decode(raw):
    if len(raw) != FRAME.size:
        return None
    ident, dlc, data = FRAME.unpack(raw)
    if not ident & EFF or ident & (RTR | ERR) or ident & 0x03FFFF00 != DM1:
        return None
    source = ident & 255
    if source > 253 or dlc not in (6, 8):
        return None
    if dlc == 8 and data[6:8] != b"\xff\xff":
        return None
    fault = data[2:6]
    result = {"source_address": source, "lamp_bytes": data[:2].hex().upper(),
              "raw_dtc": fault.hex().upper()}
    if fault == b"\x00" * 4:
        return dict(result, status="zero_records_in_this_frame")
    if fault == b"\xff" * 4:
        return None
    a,b,c,d = fault
    return dict(result, status="one_reported_record", spn=None if d & 128 else a | b<<8 | (c&224)<<11,
                fmi=c&31, occurrence=None if d&127==127 else d&127,
                legacy_conversion=bool(d&128))

def normalized_row(raw, elapsed_ms):
    report = decode(raw)
    if report is None:
        return None
    ident, dlc, data = FRAME.unpack(raw)
    return f'{elapsed_ms} {ident & 0x1FFFFFFF:08X} ' + ' '.join(f'{b:02X}' for b in data[:dlc])

def monitor(interface, seconds, output=None):
    bitrate = check_link(interface)
    if bitrate not in (250000, 500000):
        raise ValueError("Expected verified J1939 bitrate 250 or 500 kbit/s")
    # No send methods. Do not configure interface, scan bitrates or change wiring.
    with socket.socket(socket.AF_CAN, socket.SOCK_RAW, socket.CAN_RAW) as sock:
        sock.setsockopt(socket.SOL_CAN_RAW, socket.CAN_RAW_FILTER,
                        struct.pack("=II", EFF | DM1, EFF | RTR | ERR | 0x03FFFF00))
        sock.bind((interface,))
        sock.settimeout(0.5)
        started = time.monotonic()
        deadline = started + seconds
        export_rows = []
        export_bytes = 0
        last_check = time.monotonic()
        latest = {}
        total = 0
        while time.monotonic() < deadline:
            if time.monotonic()-last_check >= 1:
                if check_link(interface) != bitrate:
                    raise ValueError("CAN link configuration changed")
                last_check = time.monotonic()
            try:
                raw = sock.recv(72)
            except socket.timeout:
                continue
            total += 1
            if total > 10000:
                raise ValueError("Frame limit exceeded")
            report = decode(raw)
            if report is None:
                continue
            source = report["source_address"]
            if latest.get(source) != report:
                latest[source] = report
                print(json.dumps(report), flush=True)
                if output is not None:
                    row = normalized_row(raw, int((time.monotonic()-started)*1000))
                    if row is not None:
                        export_bytes += len(row)+1
                        if len(export_rows)>=512 or export_bytes>16384:
                            raise ValueError("Android export limit exceeded; no file written")
                        export_rows.append(row)
        print(json.dumps({"observed_sources": len(latest), "received_frames": total,
                          "scope": "single-frame DM1 only; multi-packet DM1, DM2 and other ECUs not assessed",
                          "vehicle_health": "unknown", "bitrate": bitrate}), flush=True)
        if output is not None:
            if not export_rows:
                raise ValueError("No decoded DM1 observations; no file written")
            with output.open("x", encoding="ascii", newline="\\n") as file:
                file.write("\\n".join(export_rows)+"\\n")

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--interface", required=True)
    parser.add_argument("--seconds", type=int, default=20)
    parser.add_argument("--confirmed-stationary-wiring", action="store_true",
                        help="Confirm stationary setup, verified pinout and rated CAN adapter")
    parser.add_argument("--android-output", type=Path, help="New .txt file of selected changed single-frame DM1 observations")
    args = parser.parse_args()
    if args.android_output is not None and (args.android_output.suffix.lower()!=".txt" or args.android_output.exists()):
        parser.error("Choose a new .txt file")
    if not args.confirmed_stationary_wiring or not 1 <= args.seconds <= 60:
        parser.error("Confirm safe setup; duration 1–60 seconds")
    try:
        monitor(args.interface, args.seconds, args.android_output)
    except (ValueError, OSError, subprocess.SubprocessError) as exc:
        parser.error(str(exc))

if __name__ == "__main__":
    main()
