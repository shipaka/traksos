"""Audit a narrow Mercedes address table in an owner-supplied Autocom help ZIP.

The output is documentation evidence only. It never selects a bus, pins, ECU,
transport or command and must not be used to transmit to a vehicle.
"""
import argparse
from collections import Counter
import html
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

MAX_ZIP_BYTES = 32 * 1024 * 1024
MAX_MEMBER_BYTES = 1024 * 1024
MAX_MEMBERS = 10_000
PAGES = (
    "hd_mb_zds_updating_control_unit_from_zds.html",
    "hd_mb_zds_updating_of_zds.html",
)
EXPECTED = {
    "WS": "98", "MSF": "97", "BS": "A4", "FM": "3D", "FR": "02",
    "GM": "BA", "GS": "89", "HM": "91", "INS": "15", "TMB": "13",
    "TMF": "20", "ZDS": "32", "HZR": "1C", "KOM": "1A", "RS": "8F",
    "EDW": "2C", "PSM": "AE", "SPA": "85", "SRS": "2A",
}
CAPTURE_TARGETS = ("A4", "BA", "02", "A8")


def visible_text(raw):
    text = raw.decode("utf-8-sig", "strict")
    text = re.sub(r"(?is)<(script|style).*?>.*?</\\1>", " ", text)
    text = re.sub(r"(?s)<[^>]+>", " ", text)
    return re.sub(r"\s+", " ", html.unescape(text)).strip()


def parse_address_table(text):
    marker = re.search(r"Блоки управления\s*=\s*адрес", text, re.IGNORECASE)
    if not marker:
        raise ValueError("address marker missing")
    tail = text[marker.end():]
    end = re.search(r"Условия (?:проверки|проведения)", tail, re.IGNORECASE)
    if not end:
        raise ValueError("address table end missing")
    pairs = re.findall(r"\b([A-Z]{2,3})=([0-9A-F]{2})\b", tail[:end.start()])
    if not pairs or len({name for name, _ in pairs}) != len(pairs):
        raise ValueError("invalid or duplicate address table")
    return dict(pairs)


def safe_members(path):
    if path.stat().st_size > MAX_ZIP_BYTES:
        raise ValueError("ZIP size limit")
    with zipfile.ZipFile(path) as archive:
        infos = archive.infolist()
        if len(infos) > MAX_MEMBERS:
            raise ValueError("ZIP member limit")
        names = set()
        for info in infos:
            pure = PurePosixPath(info.filename)
            if pure.is_absolute() or ".." in pure.parts or info.file_size > MAX_MEMBER_BYTES:
                raise ValueError("unsafe ZIP member")
            names.add(info.filename)
        if not set(PAGES).issubset(names):
            raise ValueError("expected help pages missing")
        return {name: archive.read(name) for name in PAGES}


def audit(path):
    pages = safe_members(path)
    parsed = []
    conditions = []
    for name in PAGES:
        text = visible_text(pages[name])
        parsed.append(parse_address_table(text))
        conditions.append({
            "page": name,
            "ignition_on": "Зажигание включено" in text,
            "engine_off": "двигатель выключен" in text.lower(),
        })
    if any(table != parsed[0] for table in parsed[1:]):
        raise ValueError("address tables disagree")
    table = parsed[0]
    if table != EXPECTED:
        raise ValueError("unexpected address table revision")
    by_address = Counter(table.values())
    if any(count != 1 for count in by_address.values()):
        raise ValueError("duplicate address")
    matches = {target: next((name for name, value in table.items() if value == target), None)
               for target in CAPTURE_TARGETS}
    return {
        "source_kind": "owner_supplied_autocom_internal_help",
        "pages_checked": len(PAGES),
        "identical_tables": True,
        "entries": table,
        "capture_target_matches": matches,
        "preconditions": conditions,
        "address_scope": "mercedes_zds_help_context_only",
        "transport_verified": False,
        "route_verified": False,
        "live_use": False,
    }


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("help_zip", type=Path)
    args = parser.parse_args()
    try:
        result = audit(args.help_zip)
    except (OSError, UnicodeError, ValueError, zipfile.BadZipFile):
        parser.exit(2, "Invalid or unsupported Autocom help archive\n")
    print(json.dumps(result, indent=2, ensure_ascii=False, sort_keys=True))


if __name__ == "__main__":
    main()
