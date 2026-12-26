#!/usr/bin/env python3
"""Reject recognizable raw diagnostic inputs by indexed path only.

Keep original inputs below .private-diagnostic-sources/ (ignored by Git).
Before pushing, run: python3 scripts/check-diagnostic-source-guard.py
This is a naming guard, not a content scanner or a licensing determination.
"""
import collections
import pathlib
import re
import subprocess
import sys


def category(path):
    parts = path.casefold().replace("\\", "/").split("/")
    name = parts[-1]
    if ".private-diagnostic-sources" in parts:
        return "private-folder"
    if re.search(r"\.(sdf|mdb|accdb|pcap|pcapng|etl|btsnoop)(?:\.(zip|rar|7z|gz|bz2|xz))?$", name):
        return "raw-db-capture"
    if re.fullmatch(r"(main\.exe(?:\.config)?|ftd2xx(?:64)?\.dll|autocom\.exe(?:\.config)?|delphi\.exe(?:\.config)?)", name):
        return "named-runtime"
    vendor = any(re.search(r"(?:^|[^a-z0-9])(?:autocom|delphi)(?:[^a-z0-9]|$)", p) for p in parts)
    diagnostic = "mini-diagnostic" in parts or vendor
    fw = any(re.search(r"(?:^|[^a-z0-9])fw[\s_-]*320[01](?:[^a-z0-9]|$)", p) for p in parts)
    payload = re.search(r"\.(exe|dll|sys|inf|msi|cab|bin|hex|srec|mot|dfu|img|rom|elf|lib|dat|dump|db|sqlite3?|rar|zip|7z|gz|bz2|xz|tar|pdf|docx?|xlsx?|pptx?|dli|asx)$", name)
    if (vendor or fw) and payload:
        return "vendor-payload"
    if diagnostic and re.search(r"\.(dli|asx)$", name):
        return "raw-diagnostic-format"
    capture = re.match(r"(?:usbpcap|btsnoop(?:_hci)?|btvs|bluetooth[\s_-]*virtual[\s_-]*sniffer)(?:[\s_.()0-9-]|$)", name)
    knownlog = re.fullmatch(r"(?:obd\.log|logfile(?:[\s_-]*\(\d+\))?\.csv)", name)
    if (capture or diagnostic and knownlog) and re.search(r"\.(csv|tsv|txt|log|json|xml|pcap(?:ng)?|etl)$", name):
        return "raw-log"
    raw = any(re.search(r"(?:^|[^a-z0-9])(?:raw|original|dump)(?:[^a-z0-9]|$)", p) for p in parts)
    if vendor and raw and re.search(r"\.(csv|tsv|json|xml|txt|log|sql)$", name):
        return "raw-export"
    return None


def inspect_index(raw):
    """Return unique indexed path counts; never open files or print path names."""
    if not raw or not raw.endswith(b"\0"):
        raise ValueError("invalid index listing")
    paths = raw[:-1].split(b"\0")
    if any(not p for p in paths):
        raise ValueError("invalid index listing")
    findings = collections.Counter()
    for path in set(paths):
        rejected = category(path.decode("utf-8", errors="surrogateescape"))
        if rejected:
            findings[rejected] += 1
    return len(set(paths)), findings


def main():
    try:
        # Fixed repo location independent of caller cwd. Suppress Git errors
        # rather than risk exposing input paths in logs.
        root = pathlib.Path(__file__).resolve().parent.parent
        raw = subprocess.check_output(
            ["git", "-C", str(root), "ls-files", "-z", "--cached"],
            stderr=subprocess.DEVNULL,
        )
        count, findings = inspect_index(raw)
    except (OSError, ValueError, subprocess.SubprocessError):
        print("Diagnostic source guard: unable to inspect index; blocked.", file=sys.stderr)
        return 2
    print(f"Diagnostic source guard: {count} indexed paths; {sum(findings.values())} rejected.")
    if findings:
        for label, amount in sorted(findings.items()):
            print(f"{label}: {amount}")
        print("Keep original inputs in .private-diagnostic-sources/; rerun the guard before pushing.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())
