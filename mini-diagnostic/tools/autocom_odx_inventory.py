#!/usr/bin/env python3
"""Local aggregate inventory of authorized ODX/PDX files; no service execution.
Counts XML declarations, not resolved ECU variants, DTC coverage or read access.
"""
import argparse
from collections import Counter
import json
from pathlib import Path, PurePosixPath
import stat
from xml.parsers import expat
import zipfile

MAX_ARCHIVE = 64 * 1024 * 1024
MAX_XML = 8 * 1024 * 1024
MAX_TOTAL = 64 * 1024 * 1024
MAX_MEMBERS = 512
MAX_NODES = 200000
SUFFIXES = {".odx", ".odx-d", ".odx-c", ".odx-cs", ".odx-v", ".odx-f",
            ".odx-e", ".odx-fd", ".odx-m"}
TAGS = {"DIAG-LAYER-CONTAINER", "BASE-VARIANT", "ECU-VARIANT", "PROTOCOL",
        "DIAG-SERVICE", "REQUEST", "POS-RESPONSE", "NEG-RESPONSE", "DTC",
        "DTC-DOP", "ECU-VARIANT-PATTERN", "MATCHING-PARAMETER", "COMPARAM-REF",
        "SINGLE-ECU-JOB", "FLASH", "ECU-CONFIG"}

def inspect_xml(data):
    if not 0 < len(data) <= MAX_XML:
        raise ValueError("XML size")
    # Reject DTD/entity declarations before expansion; no external resolver.
    p = expat.ParserCreate(namespace_separator=" ")
    counts = Counter()
    depth = nodes = 0
    def forbidden(*args):
        raise ValueError("DTD or entity not allowed")
    p.StartDoctypeDeclHandler = forbidden
    p.EntityDeclHandler = forbidden
    p.ExternalEntityRefHandler = forbidden
    def start(name, attrs):
        nonlocal depth, nodes
        depth += 1
        nodes += 1
        if depth > 64 or nodes > MAX_NODES or len(attrs) > 64:
            raise ValueError("XML complexity")
        tag = name.rsplit(" ", 1)[-1]
        if depth == 1 and tag != "ODX":
            raise ValueError("not ODX root")
        if tag in TAGS:
            counts[tag] += 1
    def end(name):
        nonlocal depth
        depth -= 1
    p.StartElementHandler = start
    p.EndElementHandler = end
    p.Parse(data, True)
    return counts

def inspect_file(path):
    path = Path(path)
    if not path.is_file() or not 0 < path.stat().st_size <= MAX_ARCHIVE:
        raise ValueError("input size")
    counts = Counter()
    documents = skipped = 0
    if path.suffix.lower() == ".pdx":
        with zipfile.ZipFile(path) as archive:
            members = archive.infolist()
            if not 0 < len(members) <= MAX_MEMBERS:
                raise ValueError("archive member limit")
            if sum(i.file_size for i in members) > MAX_TOTAL:
                raise ValueError("archive size limit")
            names = set()
            for item in members:
                name = item.filename
                parts = PurePosixPath(name).parts
                if (not name or name.startswith("/") or "\\" in name or ":" in name or
                    ".." in parts or name.casefold() in names or item.flag_bits & 1 or
                    stat.S_ISLNK(item.external_attr >> 16)):
                    raise ValueError("unsupported archive member")
                names.add(name.casefold())
                if item.is_dir() or PurePosixPath(name).suffix.lower() not in SUFFIXES:
                    skipped += 1
                    continue
                if not 0 < item.file_size <= MAX_XML:
                    raise ValueError("XML member size")
                with archive.open(item) as source:
                    data = source.read(MAX_XML + 1)
                if len(data) != item.file_size:
                    raise ValueError("member length mismatch")
                counts.update(inspect_xml(data))
                documents += 1
    elif path.suffix.lower() in SUFFIXES:
        with path.open("rb") as source:
            counts.update(inspect_xml(source.read(MAX_XML + 1)))
        documents = 1
    else:
        raise ValueError("unsupported extension")
    if documents == 0:
        raise ValueError("no ODX documents")
    return {"schema": 1, "documents": documents, "skipped_members": skipped,
            "declarations": dict(sorted(counts.items())),
            "references_resolved": False, "license_verified": False,
            "cdp_compatibility_verified": False, "vehicle_io": False,
            "raw_payload_exported": False, "catalog_imported": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("file", help="Authorized local ODX or PDX")
    args = parser.parse_args()
    try:
        print(json.dumps(inspect_file(args.file), indent=2))
    except (OSError, ValueError, expat.ExpatError, zipfile.BadZipFile,
            RuntimeError, NotImplementedError):
        parser.exit(2, "Inventory failed: invalid or unsupported local file\n")

if __name__ == "__main__":
    main()
