#!/usr/bin/env python3
"""Offline checksum hypothesis audit; does not generate or transmit commands.

Only the observed *668 family and two 2-digit trailing tokens are considered.
The trailing bytes may not be a checksum. A match never authorizes vehicle I/O.
"""
import argparse
import json
from pathlib import Path
import re

ALGORITHMS = {
    "CRC16_ARC": (0, 0xA001, True, 0),
    "CRC16_MODBUS": (0xFFFF, 0xA001, True, 0),
    "CRC16_CCITT_FALSE": (0xFFFF, 0x1021, False, 0),
    "CRC16_XMODEM": (0, 0x1021, False, 0),
    "CRC16_X25": (0xFFFF, 0x8408, True, 0xFFFF),
    "CRC16_KERMIT": (0, 0x8408, True, 0),
}
MAX_SAMPLES = 128
MAX_INPUT = 65536

def crc16(data, initial, polynomial, reflected, xor_out):
    value = initial
    for byte in data:
        value ^= byte if reflected else byte << 8
        for _ in range(8):
            if reflected:
                value = (value >> 1) ^ (polynomial if value & 1 else 0)
            else:
                value = ((value << 1) ^ (polynomial if value & 0x8000 else 0)) & 0xFFFF
    return (value ^ xor_out) & 0xFFFF

def evaluate(frame):
    if not isinstance(frame, str) or not re.fullmatch(r"\*668(?:_[0-9A-Fa-f]{1,8}){2,63}", frame):
        raise ValueError("not a supported complete ASCII observation")
    body, high, low = frame.rsplit("_", 2)
    if len(high) != 2 or len(low) != 2:
        raise ValueError("missing two candidate suffix bytes")
    target = int(high + low, 16)
    swapped = int(low + high, 16)
    variants = {
        "ASCII_full": body,
        "ASCII_without_star": body[1:],
        "ASCII_with_separator": body + "_",
        "ASCII_no_delimiters": body.replace("*", "").replace("_", ""),
        "ASCII_arguments": body.split("_", 1)[1],
    }
    matches = set()
    for name, value in variants.items():
        data = value.encode("ascii")
        results = {alg: crc16(data, *spec) for alg, spec in ALGORITHMS.items()}
        results["SUM16"] = sum(data) & 0xFFFF
        for alg, number in results.items():
            if number == target:
                matches.add((name, alg, "as_written"))
            if number == swapped:
                matches.add((name, alg, "swapped"))
    return matches

def audit(samples):
    if not samples or len(samples) > MAX_SAMPLES:
        raise ValueError("sample count limit")
    unique = set(samples)
    if len(unique) != len(samples):
        raise ValueError("duplicate samples do not increase evidence")
    matches = [evaluate(s) for s in samples]
    return {"samples": len(samples), "combinations_per_sample": 35,
            "byte_orders_per_combination": 2,
            "matches_per_sample": [len(m) for m in matches],
            "common_candidates": [list(x) for x in sorted(set.intersection(*matches))],
            "checksum_established": False, "vehicle_io": False,
            "raw_payload_exported": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("observations", help="Private ASCII text; one complete CR-stripped observation per line")
    args = parser.parse_args()
    try:
        p = Path(args.observations)
        if not p.is_file() or not 0 < p.stat().st_size <= MAX_INPUT:
            raise ValueError("input size")
        samples = p.read_text(encoding="ascii").splitlines()
        print(json.dumps(audit(samples), indent=2))
    except (OSError, ValueError):
        parser.exit(2, "Invalid or unsupported observation file\n")

if __name__ == "__main__":
    main()
