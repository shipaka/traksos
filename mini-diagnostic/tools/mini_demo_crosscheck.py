"""Private offline comparison. No device I/O, no automatic route promotion."""
import argparse
import collections
import csv
import json
from pathlib import Path
import re
import struct


def usb(path):
    """Complete ASCII OUT records in little-endian USBPcap classic pcap only."""
    with path.open("rb") as stream:
        header = stream.read(24)
        if header[:4] != bytes.fromhex("d4c3b2a1") or header[20:] != struct.pack("<I", 249):
            raise ValueError("Expected classic USBPcap")
        while record := stream.read(16):
            size, original = struct.unpack_from("<II", record, 8)
            if size > 16777216:
                raise ValueError("Oversized USB record")
            data = stream.read(size)
            if len(data) != size or size < 27:
                raise ValueError("Incomplete USB record")
            offset = int.from_bytes(data[:2], "little")
            if (size != original or data[22] != 3 or data[21] & 128 or
                    offset < 27 or offset > size or
                    int.from_bytes(data[23:27], "little") != size - offset):
                continue
            payload = data[offset:]
            if re.fullmatch(rb"\*[ -~]+\r\n?", payload):
                yield payload.rstrip(b"\r\n").decode("ascii")


def spp(path):
    lines = path.read_text(encoding="utf-8-sig").splitlines()
    for line, status in zip(lines, lines[1:]):
        tx = re.fullmatch(r"\d+ TX_ATTEMPT ([A-Fa-f0-9 ]+)", line)
        if tx and re.fullmatch(r"\d+ EVENT TX_OK", status):
            raw = bytes.fromhex(tx[1])
            if re.fullmatch(rb"\*[ -~]+\r", raw):
                yield raw[:-1].decode("ascii")


def compare(log, manifest, rows, recordings):
    names = {p["name"].casefold(): len(p["profile_keys"]) for p in manifest["protocols"]}
    indexed = [r for r in rows if r[1].casefold() in names]
    if collections.Counter(r[1].casefold() for r in indexed) != names:
        raise ValueError("Manifest and catalog multiplicities differ")
    profiles = {p.strip().casefold() for p in re.findall(r"OBD Prot : (.*)", log)}
    demo = set(re.findall(r"\| OUT: ([^\r\n]+)", log))
    hits = [r[:5] for r in indexed if r[1].casefold() in profiles]
    observations = {}
    for source, commands in recordings.items():
        counts = collections.Counter(commands)
        candidates = {}
        for cmd in counts:
            match = re.fullmatch(r"\*66A_1_250_18DA([0-9A-F]{2})FA_18DAFA\1_000_0#?", cmd)
            if match:
                key = "18DAFA" + match[1]
                candidates[key] = sorted(r[1] for r in indexed if r[0] == "Scania"
                                         and r[2:5] == ["1", key, "6A_1_250_*"] and r[6] == "Да")
        observations[source] = dict(tx=sum(counts.values()), unique=len(counts),
                                    exact_demo_tx={k: counts[k] for k in sorted(demo & counts.keys())},
                                    scania250_candidates=candidates)
    return dict(names=len(names), keys=len(indexed), demo_profiles=sorted(profiles),
                exact_names=hits, recordings=observations, evidence="comparison_only")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("log", "manifest", "matrix"):
        parser.add_argument(arg, type=Path)
    parser.add_argument("captures", nargs="+", type=Path)
    args = parser.parse_args()
    with args.matrix.open(encoding="utf-8-sig") as file:
        reader = csv.reader(file, delimiter=";")
        next(reader)
        table = list(reader)
    sources = {str(i): usb(p) if p.suffix.lower() == ".pcap" else spp(p)
               for i, p in enumerate(args.captures, 1)}
    report = compare(args.log.read_text(encoding="cp1251"),
                     json.loads(args.manifest.read_text(encoding="utf-8-sig")), table, sources)
    print(json.dumps(report, ensure_ascii=False, indent=2))
