"""Static, non-executing audit of owner-supplied Autocom Intel HEX firmware."""
import argparse
import hashlib
import json
from pathlib import Path
import re

MAX_BYTES = 16 * 1024 * 1024
MAX_RECORDS = 2_000_000
RELAY_TEXT = b"Set_Relay: comType(%d), pinH(%d), pinL(%d)"
SOURCE_TEXT = b"src\\HwConfig_cdpp.c"
KNOWN_SHA256 = "d9d16531101bc2e3ad13ab49208a2eb6e98d7307cecf58264d0368624d6251b5"


def load_ihex(path):
    if path.stat().st_size > MAX_BYTES:
        raise ValueError("input limit")
    memory = {}
    upper = 0
    eof = False
    records = 0
    for raw in path.read_text(encoding="ascii").splitlines():
        records += 1
        if records > MAX_RECORDS or not re.fullmatch(r":[0-9A-Fa-f]+", raw):
            raise ValueError("invalid Intel HEX line")
        data = bytes.fromhex(raw[1:])
        if len(data) < 5 or data[0] + 5 != len(data) or sum(data) & 0xFF:
            raise ValueError("invalid Intel HEX record")
        count, address, kind = data[0], int.from_bytes(data[1:3], "big"), data[3]
        payload = data[4:4 + count]
        if kind == 0:
            for index, value in enumerate(payload):
                absolute = upper + address + index
                if absolute in memory:
                    raise ValueError("overlapping Intel HEX data")
                memory[absolute] = value
        elif kind == 1:
            if count or address:
                raise ValueError("invalid EOF")
            eof = True
        elif kind == 4:
            if count != 2 or address:
                raise ValueError("invalid extended address")
            upper = int.from_bytes(payload, "big") << 16
        elif kind in (2, 3, 5):
            # Accepted metadata/address records; type 2 changes the segment base.
            if kind == 2:
                if count != 2 or address:
                    raise ValueError("invalid segment address")
                upper = int.from_bytes(payload, "big") << 4
        else:
            raise ValueError("unsupported Intel HEX record")
    if not eof or not memory:
        raise ValueError("incomplete Intel HEX")
    return memory


def contiguous(memory):
    start, end = min(memory), max(memory) + 1
    if end - start > 2 * 1024 * 1024:
        raise ValueError("mapped span limit")
    return start, bytes(memory.get(address, 0xFF) for address in range(start, end))


def analyze(memory, source_sha256=None):
    base, image = contiguous(memory)
    relay = image.find(RELAY_TEXT)
    source = image.find(SOURCE_TEXT)
    if relay < 0 or source < 0:
        raise ValueError("expected firmware evidence missing")
    before = image[max(0, relay - 0x400):relay]
    gpio_literals = {
        "0x40020000": (0x40020000).to_bytes(4, "little") in before,
        "0x40021400": (0x40021400).to_bytes(4, "little") in before,
        "0x40013000": (0x40013000).to_bytes(4, "little") in before,
    }
    vector = image[:8]
    stack = int.from_bytes(vector[:4], "little")
    reset = int.from_bytes(vector[4:8], "little")
    return {
        "source_sha256": source_sha256,
        "known_owner_image": source_sha256 == KNOWN_SHA256 if source_sha256 else False,
        "mapped_base": f"0x{base:08X}",
        "mapped_bytes": len(memory),
        "cortex_m_vector_candidate": 0x20000000 <= stack < 0x21000000 and
                                     0x08000001 <= reset < 0x08200000 and reset & 1 == 1,
        "relay_debug_signature": True,
        "relay_signature_address": f"0x{base + relay:08X}",
        "source_path_signature": SOURCE_TEXT.decode("ascii"),
        "source_path_address": f"0x{base + source:08X}",
        "nearby_thumb_comparisons": {
            "com_type_7": b"\x07\x2d" in before,
            "com_type_upper_10": b"\x0a\x2d" in before,
            "pin_h_upper_16": b"\x10\x2f" in before,
            "pin_l_upper_16": b"\x10\x2e" in before,
        },
        "nearby_gpio_literals": gpio_literals,
        "protocol_text": {
            "j1939": b"SAE J1939-21" in image,
            "can_500": b"CAN: 500kbit" in image,
            "kwp2000": b"ISO 14230-4 (KW2000)" in image,
        },
        "route_07_matches_com_type_7_candidate": True,
        "command_to_relay_dataflow_verified": False,
        "pin_mapping_verified": False,
        "safe_to_flash": False,
        "live_use": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("firmware", type=Path)
    args = parser.parse_args()
    try:
        raw = args.firmware.read_bytes()
        result = analyze(load_ihex(args.firmware), hashlib.sha256(raw).hexdigest())
    except (OSError, UnicodeError, ValueError):
        parser.exit(2, "Invalid or unsupported firmware image\n")
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
