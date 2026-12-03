#!/usr/bin/env python3
"""Offline census of CR-stripped JSONL frames from extract_autocom_ftdi.py.
Only fixed family names and counts leave this tool. No replay or ECU decoding.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
from decimal import Decimal

MAX_BYTES = 16 * 1024 * 1024
MAX_ROWS = 50000
META = {"*200": "SERIAL", "*201": "FIRMWARE", "*203": "SUPPLY", "*20A": "DEVICE"}
TX_FAMILIES = (
    (re.compile(r"\*60[bB][cC]?"), "HANDSHAKE_CANDIDATE"),
    (re.compile(r"\*607"), "SESSION_CLOSE_CANDIDATE"),
    (re.compile(r"\*668_[ -~]+"), "CAN_CONFIG_CANDIDATE"),
    (re.compile(r"\*606(?:[0-9A-Fa-f]+)?_[ -~]+"), "PERIODIC_CANDIDATE"),
    (re.compile(r"\*608_21_[0-9A-Fa-f]{2}"), "PARAMETER_QUERY_CANDIDATE"),
    (re.compile(r"\*608_18_[ -~]+"), "DTC_QUERY_UNVERIFIED"),
    (re.compile(r"\*608_[ -~]+"), "ECU_EXCHANGE_CANDIDATE"),
    (re.compile(r"\*609_[ -~]+"), "SESSION_OR_FRAME_CANDIDATE"),
    (re.compile(r"\*918[A-Fa-f]"), "SELF_TEST_UNVERIFIED"),
)
RX_PREFIXES = {"0", "1", "80", "88", "97", "121", "255"}
# Fixed wording only; neither a reply prefix nor a text string proves its cause.
ERRORS = {
    "*Wrong cable!": "CABLE_MESSAGE",
    "*Unsupported voltage": "VOLTAGE_MESSAGE",
    "*No answer to init!": "INIT_MESSAGE",
    "*No response to ECU init": "INIT_MESSAGE",
    "*No respons to 5baud!": "FIVE_BAUD_MESSAGE",
    "*Timeout waiting for KW1&KW2": "KEYWORD_TIMEOUT_MESSAGE",
    "*KW1 & KW2 error": "KEYWORD_MESSAGE",
    "*Keep alive message error": "KEEPALIVE_MESSAGE",
    "*ArbId error": "ARBITRATION_MESSAGE",
    "*Wireless com enabled": "WIRELESS_ENABLED_MESSAGE",
    "*Wireless com disabled": "WIRELESS_DISABLED_MESSAGE",
    "*No parameter selected": "PARAMETER_SELECTION_MESSAGE",
    "*PID list erased!": "PID_LIST_MESSAGE",
}
def tx_family(frame):
    if frame in META:
        return "META_" + META[frame]
    for pattern, family in TX_FAMILIES:
        if pattern.fullmatch(frame):
            return family
    return "UNKNOWN_TX"

def rx_family(frame):
    if frame in ERRORS:
        return ERRORS[frame]
    if frame == "*CDP+":
        return "DEVICE_LABEL"
    match = re.fullmatch(r"\*([0-9]{1,3})(?: [ -~]+)?", frame)
    if match and match[1] in RX_PREFIXES:
        return "PREFIX_" + match[1]
    if re.fullmatch(r"\*[0-9]{1,12}", frame):
        return "UNSCOPED_NUMERIC"
    return "UNKNOWN_RX"

def census(lines):
    tx, rx, issues = Counter(), Counter(), Counter()
    total = used = 0
    prev_packet = 0
    prev_end = Decimal("-1")
    for line in lines:
        total += 1
        used += len(line.encode("utf-8"))
        if total > MAX_ROWS or used > MAX_BYTES:
            raise ValueError("input limit exceeded")
        try:
            row = json.loads(line)
            if not isinstance(row, dict):
                raise ValueError()
            direction, frame = row["direction"], row["ascii"]
            packet = row["end_packet"]
            start, end = row["start_s"], row["end_s"]
            if direction not in ("TX", "RX") or not isinstance(frame, str):
                raise ValueError()
            if not re.fullmatch(r"\*[ -~]{1,8191}", frame):
                raise ValueError()
            if type(packet) is not int or packet < 1:
                raise ValueError()
            if not all(isinstance(t, str) and re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,12})?", t) for t in (start, end)):
                raise ValueError()
            start, end = Decimal(start), Decimal(end)
            if start > end or packet < prev_packet or end < prev_end:
                issues["ORDER_OR_TIME"] += 1
                continue
        except (ValueError, KeyError, TypeError):
            issues["INVALID_ROW"] += 1
            continue
        prev_packet, prev_end = packet, end
        if direction == "TX":
            tx[tx_family(frame)] += 1
        else:
            rx[rx_family(frame)] += 1
    return {"schema": 1, "rows": total, "tx_families": dict(sorted(tx.items())),
            "rx_families": dict(sorted(rx.items())), "issues": dict(sorted(issues.items())),
            "complete_session_proven": False, "ecu_read_verified": False,
            "vehicle_io": False, "raw_payload_exported": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("transcript")
    args = parser.parse_args()
    try:
        path = Path(args.transcript)
        if not path.is_file() or not 0 < path.stat().st_size <= MAX_BYTES:
            raise ValueError("invalid input size")
        with path.open(encoding="utf-8") as lines:
            result = census(lines)
        print(json.dumps(result, indent=2))
    except (OSError, ValueError):
        parser.exit(2, "Census failed: invalid or unreadable transcript\n")

if __name__ == "__main__":
    main()
