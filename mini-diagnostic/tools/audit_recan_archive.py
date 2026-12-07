"""Read-only inventory of a ReCAN raw.csv tar.gz (no extraction, replay or hardware).
Source format: Cyberdefence-Lab-Murcia/ReCAN Phase1.ipynb and inspected Isuzu M55 archive.
CAN identifier width is only a format candidate; this CSV lacks IDE/RTR flags.
"""
import argparse
from collections import Counter
import csv
from decimal import Decimal
import json
from pathlib import Path
import re
import tarfile

MAX_COMPRESSED = 64 * 1024 * 1024
MAX_CSV = 512 * 1024 * 1024
MAX_ROWS = 6_000_000

def audit(rows):
    buses, widths, lengths, ids, pgns, candidates = (Counter() for _ in range(6))
    first = previous = None
    invalid = backwards = valid = 0
    for ordinal, row in enumerate(csv.reader(rows, strict=True), 1):
        if ordinal > MAX_ROWS:
            raise ValueError("Row limit")
        if len(row) != 5:
            invalid += 1
            continue
        stamp, bus, key, dlc, bits = row
        if not (re.fullmatch(r"[0-9]{1,12}\.[0-9]{1,9}", stamp)
                and re.fullmatch(r"can[0-9]{1,3}", bus)
                and re.fullmatch(r"(?:[0-9A-Fa-f]{3}|[0-9A-Fa-f]{8})", key)
                and re.fullmatch(r"[0-8]", dlc)
                and len(bits) == int(dlc) * 8 and re.fullmatch(r"[01]*", bits)):
            invalid += 1
            continue
        t, ident = Decimal(stamp), int(key, 16)
        if ident > (0x7FF if len(key) == 3 else 0x1FFFFFFF):
            invalid += 1
            continue
        first = t if first is None else first
        backwards += int(previous is not None and t < previous)
        previous = t
        valid += 1
        buses[bus] += 1
        widths["11_bit_shape" if len(key) == 3 else "29_bit_shape"] += 1
        lengths[dlc] += 1
        ids[(bus, key.upper())] += 1
        if len(ids) > 65536:
            raise ValueError("Identifier limit")
        if len(key) == 3:
            if ident == 0x7DF or 0x7E0 <= ident <= 0x7EF:
                candidates["standard_obd_id_shape"] += 1
        else:
            pf = (ident >> 16) & 255
            pgn = (ident >> 8) & 0x3FFFF
            if pf < 240:
                pgn &= 0x3FF00
            pgns[f"{pgn:05X}"] += 1
            if pgn in (0xEA00, 0xFECA, 0xFECB, 0xEC00, 0xEB00):
                candidates["j1939_request_dtc_or_transport_pgn_shape"] += 1
            if pf in (0xDA, 0xDB, 0xCE, 0xCD):
                candidates["extended_isotp_address_shape"] += 1
    return dict(valid=valid, invalid=invalid, backwards=backwards,
                duration_s=str(previous-first) if first is not None and not backwards else None,
                buses=dict(buses), identifier_widths=dict(widths), dlc=dict(lengths),
                unique_bus_ids=len(ids), pgn_shape_counts=dict(pgns),
                diagnostic_address_candidates=dict(candidates), vehicle_io=False,
                host_commands_recovered=False, ecu_session_verified=False)

def inspect_archive(path):
    if not path.is_file() or not 0 < path.stat().st_size <= MAX_COMPRESSED:
        raise ValueError("Archive size")
    # Streaming read only; never extract to filesystem or load pickle.
    with tarfile.open(path, "r|gz") as archive:
        member = archive.next()
        if member is None or member.name != "raw.csv" or not member.isfile() or not 0 < member.size <= MAX_CSV:
            raise ValueError("Expected bounded raw.csv")
        with archive.extractfile(member) as raw:
            # Tar streaming members are not seekable; decode lines directly.
            result = audit(line.decode("ascii") for line in raw)
        if archive.next() is not None:
            raise ValueError("Unexpected additional archive member")
        return result

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("archive", type=Path)
    args = parser.parse_args()
    print(json.dumps(inspect_archive(args.archive), indent=2))

if __name__ == "__main__":
    main()
