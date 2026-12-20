#!/usr/bin/env python3
"""Offline inventory of native Autocom log candidates and truck demo pairs.

An ACL log suffix, header or literal is not a procedure or ECU identity.
Known demo copies remain demo; other sources remain unknown. No payload
decoding, vendor execution, diagnostic transmission or raw content output.
"""
import argparse
from collections import Counter
import hashlib
import json
import math
from pathlib import Path
import re
import zipfile

from autocom_clear_name_links import bounded_names
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, trailer_index
from autocom_log_evidence_probe import probe_log

MAX_FILE = 16 * 1024 * 1024
MAX_TOTAL = 96 * 1024 * 1024
MAX_MEMBERS = 1000
MAX_INPUTS = 32
TRUCK_NAME = re.compile(r"TRUCKS/([0-9]{2,4})\.(aclog|acp)")
MARKERS = ("*608_", "*609_", "*644_", "*64B_", "*65B_")


def checked_bytes(path):
    if not 0 < path.stat().st_size <= MAX_FILE:
        raise ValueError("File size limit")
    data = path.read_bytes()
    if not 0 < len(data) <= MAX_FILE:
        raise ValueError("Changed file size")
    return data


def entropy(data):
    return round(-sum((n/len(data))*math.log2(n/len(data))
                      for n in Counter(data).values()), 3)


def inspect(data, names, trailers, allow_text):
    if not 0 < len(data) <= MAX_FILE:
        raise ValueError("Member size limit")
    ascii_hits, unicode_hits = bounded_names(data, names)
    a0 = len(data) >= 20 and data[:4] == b"\xa0\x00\x00\x00" and len(data) % 16 == 4
    result = {"sha256":hashlib.sha256(data).hexdigest(),"bytes":len(data),
              "entropy":entropy(data),"shape":"A0_ALIGNED_OPAQUE" if a0 else "UNKNOWN",
              "hd_name_leads":sorted(ascii_hits | unicode_hits),
              "literal_host_markers":[v for v in MARKERS
                  if v.encode("ascii") in data or v.encode("utf-16le") in data]}
    if allow_text and not a0:
        try:
            r = probe_log(data,names,trailers)
        except (ValueError,UnicodeError):
            return result
        # A decoded string with no recognized log layout does not establish
        # that the file is a diagnostic trace.
        if r["counts"].get("layout_OBD_PIPE",0)+r["counts"].get("layout_ROLLING",0):
            result.update(shape="READABLE_LOG_LAYOUT_LEAD",
                          recognized_layout_counts=r["counts"],
                          role_marker_counts=r["role_markers"],
                          direction_marker_counts=r["direction_markers"],
                          trailer_reference_leads=sorted(r["trailer_reference_leads"]))
    return result


def demo_archive(path, names, trailers):
    data = checked_bytes(path)
    from io import BytesIO
    out = {}
    total = 0
    with zipfile.ZipFile(BytesIO(data)) as z:
        members = z.infolist()
        if len(members)>MAX_MEMBERS:
            raise ValueError("Archive entry limit")
        for item in members:
            # Never decompress passenger or unrelated directory entries.
            if not item.filename.startswith("TRUCKS/") or item.is_dir():
                continue
            match = TRUCK_NAME.fullmatch(item.filename)
            if (not match or item.flag_bits & 1 or item.filename in out
                    or not 0 < item.file_size <= MAX_FILE):
                raise ValueError("Unexpected truck demo member")
            total += item.file_size
            if total>MAX_TOTAL:
                raise ValueError("Expanded truck demo size limit")
            raw = z.read(item)
            out[item.filename] = inspect(raw,names,trailers,False)
            out[item.filename].update(origin="DEMO",stem=match[1],extension=match[2])
    if not out:
        raise ValueError("No truck demo members")
    stems = {v["stem"] for v in out.values()}
    if len(out)!=2*len(stems) or any(
        f"TRUCKS/{s}.{ext}" not in out for s in stems for ext in ("aclog","acp")):
        raise ValueError("Incomplete truck demo pair")
    return {"archive_sha256":hashlib.sha256(data).hexdigest(),
            "truck_pairs":len(stems),"truck_member_bytes":total,
            "members":[out[k] for k in sorted(out)]}


def report(anchors, queue, trailers, archives, logs):
    hd = hd_index(anchors,queue)
    names = {q["protocol"] for q in queue}
    if not 1<=len(archives)<=4 or len(logs)>MAX_INPUTS:
        raise ValueError("Demo archive required; source count limit")
    demos = []
    demo_hashes = set()
    seen_archives = set()
    total = 0
    for p in archives:
        d=demo_archive(p,names,trailers)
        if d["archive_sha256"] in seen_archives:
            continue
        seen_archives.add(d["archive_sha256"])
        total += d["truck_member_bytes"]
        if total>MAX_TOTAL:
            raise ValueError("Aggregate size limit")
        demos.append(d)
        demo_hashes.update(m["sha256"] for m in d["members"])
    candidates = []
    seen = set()
    for p in logs:
        if p.suffix.lower()!=".aclog":
            raise ValueError("Explicit ACL log suffix required")
        data=checked_bytes(p)
        total += len(data)
        if total>MAX_TOTAL:
            raise ValueError("Aggregate size limit")
        sig=hashlib.sha256(data).hexdigest()
        if sig in seen:
            continue
        seen.add(sig)
        d=inspect(data,names,trailers,sig not in demo_hashes)
        # Exact byte equality to a demo member is decisive only about
        # equality; a nonmatch is not evidence that the file is real.
        d["origin"]="MATCHES_DEMO_MEMBER" if sig in demo_hashes else "UNKNOWN_NOT_DEMO_MATCHED"
        candidates.append(d)
    return {"hd_profiles":len(hd),"hd_source_rows":sum(map(len,hd.values())),
            "hd_names":len(names),"trailer_reference_modules":len(trailers),
            "demo_archives":demos,"unique_loose_candidates":len(candidates),
            "loose_candidates":candidates,"loose_origins":dict(Counter(d["origin"] for d in candidates)),
            "exact_oem_read_profiles_added":0,"exact_oem_erase_profiles_added":0,
            "verified_trailer_variants_added":0,"live_authorization":False}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    for name in ("scan-zip","hd-queue","trailer-matrix"):
        p.add_argument("--"+name,type=Path,required=True)
    p.add_argument("--demo-archive",type=Path,action="append",required=True)
    p.add_argument("--aclog",type=Path,action="append",default=[])
    a=p.parse_args()
    anchors=read_csv(scan_text(a.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue=read_csv(text_file(a.hd_queue),("profile_key","protocol","sim","catalog_system_id",
                                        "sections","source_rows","clear_rows_state","live_profile_verified"))
    print(json.dumps(report(anchors,queue,trailer_index(a.trailer_matrix),a.demo_archive,a.aclog),
                     ensure_ascii=False,indent=2))


if __name__=="__main__":
    main()
