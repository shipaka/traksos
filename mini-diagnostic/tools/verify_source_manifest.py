"""Check embedded source manifest against the checkout; not APK authentication."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile

ASSET = "assets/mini-source-manifest.json"
LIMIT = 2_000_000

def sha(data):
    return hashlib.sha256(data).hexdigest()

def expected_manifest(root):
    root = Path(root)
    rows = []
    for path in sorted(root.rglob("*.kt"), key=lambda p: p.relative_to(root).as_posix()):
        relative = path.relative_to(root).as_posix()
        if not path.is_file() or path.is_symlink() or not re.fullmatch(r"[A-Za-z0-9_./-]+", relative):
            raise ValueError("Invalid source file")
        rows.append({"path": relative, "sha256": sha(path.read_bytes())})
    if not rows:
        raise ValueError("No Kotlin sources")
    canonical = "".join(row["path"] + ":" + row["sha256"] + "\n" for row in rows)
    return {"schema": 1, "scope": "main-kotlin-sources", "algorithm": "SHA-256",
            "bundleSha256": sha(canonical.encode("utf-8")), "files": rows}

def unique_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result

def verify(apk, root):
    expected = expected_manifest(root)
    with zipfile.ZipFile(apk) as z:
        matches = [i for i in z.infolist() if i.filename == ASSET]
        if len(matches) != 1 or matches[0].file_size > LIMIT:
            raise ValueError("Missing, duplicate or oversized source manifest")
        with z.open(matches[0]) as stream:
            raw = stream.read(LIMIT + 1)
        if len(raw) > LIMIT:
            raise ValueError("Oversized source manifest")
    actual = json.loads(raw.decode("utf-8"), object_pairs_hook=unique_object)
    if type(actual) is not dict or type(actual.get("schema")) is not int or actual != expected:
        raise ValueError("APK source manifest differs from checkout")
    with open(apk, "rb") as stream:
        digest = hashlib.sha256()
        for block in iter(lambda: stream.read(1024 * 1024), b""):
            digest.update(block)
    return {"schema": 1, "manifest": expected, "apkSha256": digest.hexdigest(),
            "sourceFiles": len(expected["files"]), "verifiedAgainstCheckout": True,
            "apkSignatureVerified": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("apk", type=Path)
    parser.add_argument("--output", type=Path)
    args = parser.parse_args()
    root = Path(__file__).resolve().parents[1] / "app/src/main/java"
    report = verify(args.apk, root)
    if args.output:
        args.output.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print("Source manifest matches checkout:", report["manifest"]["bundleSha256"])

if __name__ == "__main__":
    main()
