#!/usr/bin/env python3
"""Build a private SQL CE source manifest and validate ordinary read-only results.

No database decoding or vehicle I/O here. Windows SQL CE provider performs
ordinary supported open/SELECT; never widen a name lead to a full binding.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_dispatch_audit import row_role
from autocom_clear_profile_matrix import read_csv, scan_text, text_file
from autocom_hd_er_intake import hd_index, trailer_index

SOURCE_NAMES = ("BrandSpecificData01.sdf", "BrandSpecificData02.sdf", "diagnostic.sdf",
                "RUS.sdf", "x.sdf", "vr_support.sdf", "xGLocate.sdf")
NAME_COLUMNS = {"prot", "protocol", "protocolname", "obdprotocol", "obdprotocolname", "name"}
OP_COLUMNS = {
    "read": {"r_cmds", "readfaultcodecmd", "readfaultcodecmds", "readdtccmd", "readdtccmds"},
    "erase": {"e_cmds", "erasefaultcodecmd", "erasefaultcodecmds", "erasedtccmd", "erasedtccmds",
              "clearfaultcodecmd", "clearfaultcodecmds"},
}
TEXT_TYPES = {"nvarchar", "nchar", "ntext"}
BUS = re.compile(r"[89]hd(?:volvo|mb|sca|man|ren)bus", re.I)
IDENT = re.compile(r"[A-Za-z0-9_]{1,128}")
HD_NAME = re.compile(r"[89]hd[A-Za-z0-9_-]{1,120}")
HEX = re.compile(r"[a-f0-9]{64}")
MAX_DB = 1024 * 1024 * 1024
MAX_JSON = 16 * 1024 * 1024
STATES = {"OPENED", "PARTIAL", "NOT_FOUND", "HASH_MISMATCH", "PROVIDER_UNAVAILABLE",
          "OPEN_FAILED", "SCHEMA_FAILED", "SOURCE_CHANGED", "COPY_FAILED"}


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def source_name(path):
    name = re.sub(r"\s*\(\d+\)(?=\.sdf$)", "", path.name, flags=re.I)
    return next((n for n in SOURCE_NAMES if n.casefold() == name.casefold()), None)


def source_manifest(paths):
    result = {}
    for p in paths:
        name = source_name(p)
        if name is None or name in result or not 0 < p.stat().st_size <= MAX_DB:
            raise ValueError("Invalid/duplicate SDF source")
        result[name] = {"name": name, "bytes": p.stat().st_size, "sha256": sha(p)}
    if set(result) != set(SOURCE_NAMES):
        raise ValueError("Seven expected SDF sources required")
    return [result[n] for n in SOURCE_NAMES]


def build_manifest(anchor, queue, trailers, paths):
    hd_index(anchor, queue)
    names = defaultdict(list)
    excluded = 0
    for q in queue:
        if BUS.match(q["protocol"]):
            excluded += 1
        else:
            if not HD_NAME.fullmatch(q["protocol"]):
                raise ValueError("Unsupported HD name shape")
            names[q["protocol"]].append(q["profile_key"])
    return {"schema": 1, "sources": source_manifest(paths),
            "protocols": [{"name": n, "profile_keys": sorted(keys)} for n, keys in sorted(names.items())],
            "hd_full_keys": len(queue), "excluded_explicit_bus_keys": excluded,
            "trailer_reference_count": len(trailers)}


def checked_manifest(m):
    if not isinstance(m, dict) or set(m) != {"schema", "sources", "protocols", "hd_full_keys",
            "excluded_explicit_bus_keys", "trailer_reference_count"} or m["schema"] != 1:
        raise ValueError("Manifest schema")
    sources = {}
    for row in m["sources"]:
        if (set(row) != {"name", "sha256", "bytes"} or row["name"] not in SOURCE_NAMES or row["name"] in sources
                or type(row["bytes"]) is not int or not 0 < row["bytes"] <= MAX_DB or not HEX.fullmatch(row["sha256"])):
            raise ValueError("Invalid manifest source")
        sources[row["name"]] = row
    if set(sources) != set(SOURCE_NAMES):
        raise ValueError("Incomplete manifest source set")
    names = {}
    keys = set()
    for row in m["protocols"]:
        if (set(row) != {"name", "profile_keys"} or not HD_NAME.fullmatch(row["name"]) or BUS.match(row["name"])
                or row["name"] in names or not row["profile_keys"]):
            raise ValueError("Invalid/noncommercial manifest name")
        for key in row["profile_keys"]:
            if not HEX.fullmatch(key) or key in keys:
                raise ValueError("Repeated/invalid full key")
            keys.add(key)
        names[row["name"]] = row["profile_keys"]
    for field in ("hd_full_keys", "excluded_explicit_bus_keys", "trailer_reference_count"):
        if type(m[field]) is not int or not 0 <= m[field] <= 20000:
            raise ValueError("Manifest count")
    if len(keys) + m["excluded_explicit_bus_keys"] != m["hd_full_keys"] or not names:
        raise ValueError("Manifest key count mismatch")
    return sources, names


def name_column(table, column):
    c = column.casefold()
    if re.search(r"password|credential|license|licence|secret|account|user|security|login|config", table, re.I):
        return False
    return c in NAME_COLUMNS and (c != "name" or table.casefold() in
                                 {"protocol", "protocols", "obdprotocol", "obdprotocols", "protocoldata"})


def validate(manifest, manifest_sha, result):
    sources, names = checked_manifest(manifest)
    if (not isinstance(result, dict) or set(result) != {"schema", "manifest_sha256", "files"} or
            result["schema"] != 1 or result["manifest_sha256"] != manifest_sha):
        raise ValueError("Result does not identify this manifest")
    checked = set()
    states = Counter()
    leads = set()
    row_leads = []
    for f in result["files"]:
        if set(f) != {"name", "sha256", "bytes", "state", "columns", "probes", "cells"}:
            raise ValueError("Result file schema")
        n = f["name"]
        if n not in sources or n in checked or f["state"] not in STATES:
            raise ValueError("Unknown/duplicate result file")
        checked.add(n)
        states[f["state"]] += 1
        if f["state"] not in ("OPENED", "PARTIAL"):
            if f["columns"] or f["probes"] or f["cells"]:
                raise ValueError("Unopened file has claimed data")
            continue
        if (f["sha256"], f["bytes"]) != (sources[n]["sha256"], sources[n]["bytes"]):
            raise ValueError("Opened source hash/size mismatch")
        if len(f["columns"]) > 5000 or len(f["probes"]) > 64 or len(f["cells"]) > 1000:
            raise ValueError("Result bounds")
        columns = {}
        for c in f["columns"]:
            if (set(c) != {"table", "column", "type"} or not all(IDENT.fullmatch(c[k]) for k in c)
                    or (c["table"], c["column"]) in columns):
                raise ValueError("Schema column record")
            columns[c["table"], c["column"]] = c["type"].casefold()
        probes = {}
        for p in f["probes"]:
            group = (p["table"], p["name_column"])
            if (set(p) != {"table", "name_column", "state", "matched_names"} or group in probes
                    or p["state"] not in ("COMPLETE", "PARTIAL", "FAILED")
                    or columns.get(group) not in TEXT_TYPES - {"ntext"} or not name_column(*group)):
                raise ValueError("Invalid candidate name query")
            if not isinstance(p["matched_names"], list) or not all(isinstance(n, str) for n in p["matched_names"]):
                raise ValueError("Invalid name list")
            exact = set(p["matched_names"])
            if len(exact) != len(p["matched_names"]) or not exact <= set(names):
                raise ValueError("Name not in exact HD manifest")
            probes[group] = exact
            leads.update(exact)
        for c in f["cells"]:
            if set(c) != {"table", "name_column", "protocol", "field", "kind", "rows"}:
                raise ValueError("Candidate cell schema")
            group = c["table"], c["name_column"]
            if (c["kind"] not in OP_COLUMNS or c["field"].casefold() not in OP_COLUMNS[c["kind"]]
                    or columns.get((c["table"], c["field"])) not in TEXT_TYPES or c["protocol"] not in probes.get(group, ())
                    or not isinstance(c["rows"], list) or not 1 <= len(c["rows"]) <= 128
                    or not all(isinstance(s, str) for s in c["rows"])
                    or sum(len(s) for s in c["rows"]) > 8192):
                raise ValueError("Unbound or invalid readable cell")
            roles = Counter(row_role(s)[0] for s in c["rows"])
            prefix = "R" if c["kind"] == "read" else "E"
            if not set(roles) <= {prefix + "_PRE", prefix + "_BODY", prefix + "_POST"}:
                raise ValueError("Mixed or non-operation rows")
            row_leads.append({"source": n, "table": c["table"], "field": c["field"],
                              "protocol": c["protocol"], "kind": c["kind"], "roles": dict(roles),
                              "cell_sha256": hashlib.sha256(json.dumps(c["rows"], separators=(",", ":")).encode()).hexdigest(),
                              "possible_full_keys": len(names[c["protocol"]]), "state": "NOT_FULL_KEY_BOUND"})
    if checked != set(sources):
        raise ValueError("Incomplete source results")
    return {"files": len(checked), "file_states": dict(states), "exact_protocol_name_leads": len(leads),
            "full_keys_with_name_lead_not_binding": sum(len(names[n]) for n in leads),
            "readable_candidate_cells": row_leads,
            "new_exact_read_bindings": 0, "new_exact_erase_bindings": 0, "live_authorization": False}


def load_json(p):
    if not 0 < p.stat().st_size <= MAX_JSON:
        raise ValueError("JSON size bound")
    return json.loads(p.read_text(encoding="utf-8-sig"))


def main():
    a = argparse.ArgumentParser(description=__doc__)
    sp = a.add_subparsers(dest="action", required=True)
    b = sp.add_parser("manifest")
    for n in ("scan-zip", "hd-queue", "trailer-matrix", "output"):
        b.add_argument("--" + n, type=Path, required=True)
    b.add_argument("--sdf", nargs=7, type=Path, required=True)
    v = sp.add_parser("validate")
    v.add_argument("--manifest", type=Path, required=True)
    v.add_argument("--result", type=Path, required=True)
    p = a.parse_args()
    if p.action == "manifest":
        anchor = read_csv(scan_text(p.scan_zip), ("group", "section", "row", "prot", "sim", "systemId", "init"))
        q = read_csv(text_file(p.hd_queue), ("profile_key", "protocol", "sim", "catalog_system_id",
                                             "sections", "source_rows", "clear_rows_state", "live_profile_verified"))
        m = build_manifest(anchor, q, trailer_index(p.trailer_matrix), p.sdf)
        checked_manifest(m)
        with p.output.open("x", encoding="utf-8", newline="\n") as f:
            json.dump(m, f, ensure_ascii=False, indent=2)
            f.write("\n")
        print(json.dumps({"hd_full_keys": m["hd_full_keys"], "explicit_bus_keys_excluded": m["excluded_explicit_bus_keys"],
                          "selected_names": len(m["protocols"]), "sources": len(m["sources"]),
                          "manifest_sha256": sha(p.output), "live_authorization": False}, indent=2))
    else:
        print(json.dumps(validate(load_json(p.manifest), sha(p.manifest), load_json(p.result)),
                         ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
