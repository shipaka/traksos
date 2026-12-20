#!/usr/bin/env python3
"""Compare exact catalog names to open CLR metadata and archive member names.

Only a lead index: no encrypted member contents, assembly execution, commands,
or authorization. Distinguishes literal references from resource naming.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
import mmap
from pathlib import Path, PurePosixPath
import re
import zipfile

from autocom_clear_profile_matrix import read_csv, text_file
from autocom_managed_symbol_audit import ManagedImage, MAX_IMAGE, integer, span
from autocom_profile_origin_audit import operands

REQUIRED = {"profile_key", "protocol", "catalog_state", "catalog_scope",
            "source_rows", "clear_rows_state", "init_sha256", "sim", "catalog_system_id"}
STATES = {"ANCHOR_WINDOW", "OLDER_ONLY_PHYSICAL_RECORD"}
NAME = re.compile(r"[A-Za-z0-9_,.-]{3,100}")


def catalog(path):
    rows = read_csv(text_file(path), REQUIRED)
    seen = set()
    for r in rows:
        key = r["profile_key"]
        if (not re.fullmatch(r"[a-f0-9]{64}", key) or key in seen
                or not NAME.fullmatch(r["protocol"])
                or not re.fullmatch(r"[a-f0-9]{64}", r["init_sha256"])
                or not r["sim"] or not r["catalog_system_id"]
                or r["catalog_state"] not in STATES or not r["source_rows"]
                or r["catalog_scope"] not in {"HD_PREFIX", "OTHER_CATALOG"}):
            raise ValueError("Invalid catalog provenance")
        seen.add(key)
    return rows


def streams(root):
    if root[:4] != b"BSJB":
        raise ValueError("Invalid metadata root")
    pos = 16 + integer(root, 12, 4)
    count = integer(root, pos + 2, 2)
    if not 1 <= count <= 32:
        raise ValueError("Invalid stream count")
    pos += 4
    result = {}
    for _ in range(count):
        stop = root.find(b"\0", pos + 8, min(pos + 40, len(root)))
        if stop < 0:
            raise ValueError("Invalid stream name")
        name = root[pos + 8:stop].decode("ascii")
        if name in result:
            raise ValueError("Duplicate stream")
        result[name] = span(root, integer(root, pos, 4), integer(root, pos + 4, 4))
        pos = (stop + 4) & ~3
    return result


class Metadata(ManagedImage):
    def parse_metadata(self, root):
        self.heaps = streams(root)
        return super().parse_metadata(root)


def us_value(heap, offset):
    if not 0 < offset < len(heap):
        raise ValueError("Invalid user string token offset")
    first = heap[offset]
    if first < 0x80:
        n, width = first, 1
    elif first < 0xc0:
        n, width = ((first & 0x3f) << 8) | integer(heap, offset + 1, 1), 2
        if n < 128:
            raise ValueError("Overlong user string size")
    elif first < 0xe0:
        n = ((first & 0x1f) << 24) | int.from_bytes(span(heap, offset + 1, 3), "big")
        width = 4
        if n < 16384:
            raise ValueError("Overlong user string size")
    else:
        raise ValueError("Invalid compressed size")
    if n < 1 or n % 2 == 0:
        raise ValueError("Invalid UTF-16 user string size")
    value = span(heap, offset + width, n)
    if value[-1] not in (0, 1):
        raise ValueError("Invalid user string flag")
    return value[:-1].decode("utf-16le")


def metadata_links(image, names):
    # #Strings entries are identifiers, not user literals. Keep separate.
    encoded = {v.encode("ascii") for v in names}
    identifiers = {n.decode("ascii") for n in image.heaps.get("#Strings", b"").split(b"\0")
                   if n in encoded}
    found = defaultdict(set)
    counts = Counter()
    heap = image.heaps.get("#US", b"")
    cache = {}
    for rid, (typ, name, rva) in image.methods.items():
        if not rva:
            continue
        counts["method_bodies"] += 1
        pending = set()
        try:
            for op, token in operands(image.code(rva)):
                if op != 0x72:
                    continue
                if token >> 24 != 0x70:
                    raise ValueError("Invalid ldstr token")
                offset = token & 0xffffff
                if offset not in cache:
                    cache[offset] = us_value(heap, offset)
                value = cache[offset]
                if value in names:
                    pending.add(value)
            counts["parsed_bodies"] += 1
        except (ValueError, UnicodeError):
            counts["unparsed_bodies"] += 1
            continue
        for value in pending:
            found[value].add((rid, typ + "." + name))
    return identifiers, found, dict(counts)


def archive_links(path, names):
    exact, prefix = defaultdict(set), defaultdict(set)
    with zipfile.ZipFile(path) as z:
        items = z.infolist()
        if len(items) > 20000:
            raise ValueError("Archive member limit")
        for item in items:
            if item.is_dir():
                continue
            stem = PurePosixPath(item.filename).stem
            if stem in names:
                exact[stem].add(item.filename)
            # Strip at explicit underscore boundary only; an extension is not
            # profile linkage, and even an exact filename is only a lead.
            for i, ch in enumerate(stem):
                if ch == "_" and stem[:i] in names:
                    prefix[stem[:i]].add(item.filename)
    return exact, prefix, len(items)


# All catalog names in this dataset start with 8/9. Match bounded tokens,
# checking both encodings and retaining exact case. This is not a DB parser.
TOKEN = rb"[A-Za-z0-9_,.\-]"
ASCII_NAME = re.compile(rb"(?<!" + TOKEN + rb")[89]" + TOKEN + rb"{2,99}(?!" + TOKEN + rb")")
UTF16_NAME = re.compile(rb"(?<!" + TOKEN + rb"\x00)[89]\x00(?:" + TOKEN + rb"\x00){2,99}(?!" + TOKEN + rb"\x00)")


def bounded_names(data, names):
    if any(n[0] not in "89" for n in names):
        raise ValueError("Unexpected catalog prefix for literal scan")
    encoded = {n.encode("ascii"): n for n in names}
    return ({encoded[m[0]] for m in ASCII_NAME.finditer(data) if m[0] in encoded},
            {encoded[m[0][::2]] for m in UTF16_NAME.finditer(data) if m[0][::2] in encoded})


def raw_links(path, names):
    if not 0 < path.stat().st_size <= 512 * 1024 * 1024:
        raise ValueError("Raw file size limit")
    with path.open("rb") as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        ascii_hits, utf16_hits = bounded_names(data, names)
        return ascii_hits, utf16_hits, hashlib.sha256(data).hexdigest()


def coverage(rows, names):
    hits = [r for r in rows if r["protocol"] in names]
    return {"names": len({r["protocol"] for r in hits}),
            "profiles": len(hits), "scope": dict(Counter(r["catalog_scope"] for r in hits))}


def init_triage(rows):
    placeholder = hashlib.sha256(b"*").hexdigest()
    valid = [r for r in rows if r["init_sha256"] != placeholder]
    out = {"placeholder_profiles": len(rows)-len(valid), "other_init_profiles": len(valid)}
    for label, fields in (("init_hash", ("init_sha256",)),
                          ("init_hash_sim_id", ("init_sha256","sim","catalog_system_id"))):
        groups = defaultdict(list)
        for r in valid:
            groups[tuple(r[f] for f in fields)].append(r["protocol"])
        out[label] = {"groups": len(groups),
                      "multiple_profile_groups": sum(len(v)>1 for v in groups.values()),
                      "profiles_in_multiple_groups": sum(len(v) for v in groups.values() if len(v)>1),
                      "profiles_sharing_with_other_names": sum(len(v) for v in groups.values() if len(set(v))>1),
                      "largest_group": max(map(len,groups.values()),default=0)}
    # A shared init is never proof of shared E/R, and a distinct init doesn't
    # prove distinct E/R. This only ranks the evidence needed next.
    return out


def report(rows, dlls, archives, raw_files=()):
    active = [r for r in rows if r["catalog_state"] == "ANCHOR_WINDOW"]
    older = [r for r in rows if r["catalog_state"] != "ANCHOR_WINDOW"]
    names = {r["protocol"] for r in active}
    hits = set()
    result = {"current": coverage(active, names), "older_only_profiles": len(older),
              "dll": [], "archives": [], "raw_files": [], "init_triage": init_triage(active)}
    for path in dlls:
        if path.stat().st_size > MAX_IMAGE:
            raise ValueError("Image size limit")
        data = path.read_bytes()
        base = {"file": path.name, "sha256": hashlib.sha256(data).hexdigest()}
        try:
            ids, links, counts = metadata_links(Metadata(data), names)
        except (ValueError, UnicodeError) as e:
            result["dll"].append({**base, "status": "UNPARSED", "reason": str(e)})
            continue
        hits.update(ids | links.keys())
        result["dll"].append({**base, "status": "PARSED", **counts,
                              "identifier_coverage": coverage(active, ids),
                              "ldstr_coverage": coverage(active, links),
                              "method_links": [{"name": n, "methods": sorted(links[n])}
                                               for n in sorted(links)]})
    for path in archives:
        exact, prefix, num = archive_links(path, names)
        hits.update(exact.keys() | prefix.keys())
        with path.open("rb") as f:
            digest = hashlib.file_digest(f, "sha256").hexdigest()
        result["archives"].append({"file": path.name, "sha256": digest,
                                   "member_count": num, "exact_stem": coverage(active, exact),
                                   "underscore_prefix": coverage(active, prefix)})
    for path in raw_files:
        a, u, digest = raw_links(path, names)
        # Scan.mdb itself is a known source of the names, not an independent
        # lead on E/R location. Exclude it from the union.
        source = path.name.casefold() == "scan.mdb"
        if not source:
            hits.update(a | u)
        result["raw_files"].append({"file": path.name, "sha256": digest,
                                    "ascii_bounded": coverage(active, a),
                                    "utf16_bounded": coverage(active, u),
                                    "catalog_positive_control": source})
    result["any_name_lead"] = coverage(active, hits)
    result["without_name_lead"] = coverage(active, names - hits)
    result["clear_rows_extracted"] = 0
    result["live_authorized_profiles"] = 0
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--catalog", type=Path, required=True)
    parser.add_argument("--dll", type=Path, nargs="*", default=[])
    parser.add_argument("--archive", type=Path, nargs="*", default=[])
    parser.add_argument("--raw", type=Path, nargs="*", default=[])
    args = parser.parse_args()
    if len(args.dll) > 20 or len(args.archive) > 20 or len(args.raw) > 20:
        raise ValueError("Input count limit")
    print(json.dumps(report(catalog(args.catalog), args.dll, args.archive, args.raw), indent=2))


if __name__ == "__main__":
    main()
