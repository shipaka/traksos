"""APK packaging inventory: hashes and relative names only, not licensing or signing proof."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import stat
import zipfile

FLAVORS = ("debug-review", "ordinary-release", "founder-pilot")
MAX_APK = 200 * 1024 * 1024
MAX_ENTRY = 128 * 1024 * 1024
MAX_TOTAL = 512 * 1024 * 1024
MAX_ENTRIES = 10000
CHUNK = 1024 * 1024
RESEARCH = frozenset({
    "assets/maz-candidate-lookup.tsv",
    "assets/maz-repair-reference.tsv",
    "assets/pilot-workshop/hino-n04ctf-electrical-r5-20261207.json",
    "assets/pilot-workshop/isuzu-elf-electrical-r5-20261207.json",
    "assets/pilot-workshop/isuzu-denso-2004-electrical-giga-manuals-r6-20261207.json",
    "assets/pilot-workshop/shacman-electrical-r29-2026-12-07.json",
})
COMMON = frozenset({"assets/mini-can-guide.tsv"})
ATTRIBUTION = frozenset({
    "assets/licenses/Apache-2.0-CANboat.txt", "assets/licenses/CANboat-NOTICE.txt",
    "assets/vehiclesdb_attribution.md", "assets/vehiclesdb_license.txt",
})
FINGERPRINT = "assets/mini-source-manifest.json"


def source_class(name):
    if name in RESEARCH:
        return "founder-debug-research"
    if name in COMMON:
        return "common-reference"
    if name in ATTRIBUTION:
        return "attribution-license"
    if name == FINGERPRINT:
        return "source-fingerprint"
    if re.fullmatch(r"classes(?:[0-9]+)?\.dex", name) or name.startswith("lib/"):
        return "compiled-code"
    if name in ("AndroidManifest.xml", "resources.arsc") or name.startswith("META-INF/"):
        return "android-metadata"
    if name.startswith("res/"):
        return "resource"
    return "unclassified-review"


def check_name(info):
    # orig_filename detects NUL truncation by zipfile; no absolute/host paths,
    # non-printable names, parent traversal or platform-specific separators.
    name = info.filename
    path = name[:-1] if info.is_dir() else name
    if (getattr(info, "orig_filename", name) != name or len(name) > 512
            or not path or path.startswith("/") or "\\" in path
            or any(c in path for c in (":", "\x00"))
            or any(not c.isprintable() for c in path)
            or any(part in ("", ".", "..") for part in path.split("/"))):
        raise ValueError("Invalid APK entry path")
    if info.flag_bits & 1 or stat.S_ISLNK(info.external_attr >> 16):
        raise ValueError("Encrypted or symlink APK entry")
    return path


def digest_stream(stream, limit):
    h = hashlib.sha256()
    size = 0
    while True:
        block = stream.read(CHUNK)
        if not block:
            break
        size += len(block)
        if size > limit:
            raise ValueError("APK entry exceeds size limit")
        h.update(block)
    return size, h.hexdigest()


def inspect_apk(stream, flavor):
    if flavor not in FLAVORS:
        raise ValueError("Invalid APK build flavor")
    stream.seek(0, 2)
    if not 0 < stream.tell() <= MAX_APK:
        raise ValueError("APK exceeds file-size limit or is empty")
    stream.seek(0)
    apk_size, apk_hash = digest_stream(stream, MAX_APK)
    stream.seek(0)
    with zipfile.ZipFile(stream) as archive:
        infos = archive.infolist()
        if not infos or len(infos) > MAX_ENTRIES:
            raise ValueError("Invalid APK entry inventory size")
        names = set()
        files = {}
        total = 0
        for info in infos:
            name = check_name(info)
            if name in names:
                raise ValueError("Duplicate APK entry path")
            names.add(name)
            if info.is_dir():
                if info.file_size:
                    raise ValueError("Nonempty APK directory entry")
                continue
            if info.file_size > MAX_ENTRY:
                raise ValueError("APK entry exceeds size limit")
            total += info.file_size
            if total > MAX_TOTAL:
                raise ValueError("APK entries exceed total size limit")
            files[name] = info
        fileset = set(files)
        if any(name.startswith("assets/pilot-workshop/") and name not in RESEARCH
               for name in fileset):
            raise ValueError("Unexpected pilot workshop asset")
        found = fileset & RESEARCH
        if flavor == "ordinary-release":
            if found:
                raise ValueError("Review-only asset included in ordinary release")
        elif found != RESEARCH:
            raise ValueError("Expected review-only asset inventory differs")
        if FINGERPRINT not in fileset:
            raise ValueError("Missing Kotlin source fingerprint asset")
        entries = []
        counts = {}
        for name, info in sorted(files.items()):
            # Stream through SHA-256 only; no payload text, source path or
            # extracted data is emitted. zipfile verifies CRC when fully read.
            with archive.open(info) as member:
                size, digest = digest_stream(member, min(info.file_size, MAX_ENTRY))
            if size != info.file_size:
                raise ValueError("APK entry size mismatch")
            kind = source_class(name)
            counts[kind] = counts.get(kind, 0) + 1
            entries.append({"path": name, "bytes": size, "sha256": digest, "sourceClass": kind})
    return {"schema": "traksos.apk-asset-inventory.v1", "buildFlavorDeclared": flavor,
            "apkBytes": apk_size, "apkSha256": apk_hash,
            "zipEntries": len(infos), "fileEntries": len(entries),
            "classes": counts, "entries": entries,
            "unclassifiedReviewCount": counts.get("unclassified-review", 0),
            "provenanceRightsVerified": False, "signatureVerified": False,
            "physicalDiagnosticsVerified": False, "publicationAuthorized": False}


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--flavor", choices=FLAVORS, required=True)
    parser.add_argument("--output", type=Path, required=True)
    args = parser.parse_args(argv)
    try:
        if args.apk.resolve() == args.output.resolve():
            raise ValueError("Output must not equal APK")
        with args.apk.open("rb") as stream:
            report = inspect_apk(stream, args.flavor)
        # Exclusive output: cannot replace an existing report or other file.
        with args.output.open("x", encoding="utf-8") as out:
            json.dump(report, out, ensure_ascii=True, indent=2, sort_keys=True)
            out.write("\n")
        print("APK inventory:", report["buildFlavorDeclared"], report["fileEntries"],
              "files;", report["unclassifiedReviewCount"], "unclassified review;",
              report["apkSha256"])
    except (ValueError, OSError, EOFError, RuntimeError, NotImplementedError, zipfile.BadZipFile):
        # Do not echo raw archive member names, input/output paths or payloads.
        print("APK packaging inventory failed; check archive, declared flavor and output target.")
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
