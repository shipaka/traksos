#!/usr/bin/env python3
"""Find explicit commercial-model name clues outside HD prefix, offline only.

Validate the complete ordinary active catalog. Inspect names only, not help
bodies, picture data or passenger procedures. A model family may have both
cargo and passenger variants. No inferred class, ECU binding or TX.
"""
import argparse
from collections import Counter, defaultdict
import csv
import hashlib
import json
from pathlib import Path, PurePosixPath
import re
import zipfile

from autocom_clear_profile_matrix import read_csv, text_file, source_pair
from autocom_scan_active_map import active_table, SOURCE_FIELDS
from autocom_scan_mdb_inventory import groups, digest, MAX_DB


# Explicit profile name patterns in the ordinary active catalog. Do not
# treat unqualified system/vendor name or shared section as a model.
PROFILE_RULES = (
    (r"[89]ford_(?:[a-z0-9]+_)*transit(?:_[a-z0-9]+)*", "Ford", "Transit"),
    (r"[89]ren_(?:[a-z0-9]+_)*trafic(?:3)?(?:_[a-z0-9]+)*", "Renault", "Trafic"),
    (r"[89]mb_(?:[a-z0-9]+_)*vito(?:_[a-z0-9]+)*", "Mercedes-Benz", "Vito"),
    (r"[89]vag_(?:[a-z0-9]+_)*crafter(?:2)?(?:_[a-z0-9]+)*", "Volkswagen", "Crafter"),
)
# Resource/connector names may refer to other generations or vehicle classes.
# Explicit maker + model naming only; not a unique vehicle identity.
MODEL_RULES = (
    ("Ford", "Transit", r"ford_transit"),
    ("Renault", "Trafic", r"(?:(?:ren|renault)_(?:[a-z0-9]+_)*trafic(?:ii|iii|2|3)?)"),
    ("Renault", "Master", r"(?:ren|renault)_master(?:ii|iii|2|3)?"),
    ("Mercedes-Benz", "Vito", r"(?:mb|mercedes)_(?:[a-z0-9]+_)*vito"),
    ("Mercedes-Benz", "Sprinter", r"(?:mb|mercedes)_(?:[a-z0-9]+_)*sprinter"),
    ("Volkswagen", "Crafter", r"(?:vag|vw|volkswagen)_(?:[a-z0-9]+_)*crafter(?:2)?"),
    ("Volkswagen", "Transporter", r"(?:vag|vw|volkswagen)_transporter"),
    ("Volkswagen", "Caddy", r"(?:vag|vw|volkswagen)_caddy(?:2|3)?"),
    ("Fiat", "Ducato", r"(?:fal|fiat)_ducato"),
    ("Citroën", "Jumper", r"(?:psa|citroen|citroën)_jumper(?:3)?"),
    ("Peugeot", "Boxer", r"peugeot_boxer"),
    ("Opel", "Movano", r"opel_movano(?:b)?"),
    ("Opel", "Vivaro", r"opel_vivaro(?:b)?"),
    ("Nissan", "Cabstar", r"nissan_cabstar"),
    ("Nissan", "Primastar", r"nissan_primastar"),
    ("Toyota", "Hiace", r"toyota_hiace(?:2)?"),
)


def profile_clue(name):
    n = name.casefold()
    # Tourneo is explicitly separate from the cargo-family candidates.
    if n.startswith(("8ford_", "9ford_")) and "tourneo" in n.split("_"):
        return "EXCLUDED_TOURNEO", None
    if re.fullmatch(r"[89]mb_trailer(?:_[a-z0-9]+)*", n):
        return "EXCLUDED_TOW_MODULE_AMBIGUITY", None
    for pattern, make, model in PROFILE_RULES:
        if re.fullmatch(pattern, n):
            return "MODEL_NAME_ONLY_MIXED_USE_POSSIBLE", (make, model)
    return "NO_EXPLICIT_MODEL_CLUE", None


def resource_clue(stem):
    n = stem.casefold()
    if any(x in n.split("_") for x in ("tourneo", "viano")):
        return None
    for make, model, pattern in MODEL_RULES:
        if re.match(pattern + r"(?:_|$)", n):
            return make, model
    return None


def validate_active(active, queue):
    grouped = groups(active.values())
    expected = {digest(k): (k, refs) for k, refs in grouped.items()}
    if len(expected) != len(grouped):
        raise ValueError("Duplicate full key digest")
    seen = set()
    for q in queue:
        key = q["profile_key"]
        if key in seen or key not in expected:
            raise ValueError("Repeated or unknown catalog key")
        k, records = expected[key]
        refs = {(r.section, str(r.row)) for r in records}
        supplied = [source_pair(x) for x in q["source_rows"].split("|")]
        if len(set(supplied)) != len(supplied) or set(supplied) != refs:
            raise ValueError("Catalog source row mismatch")
        if (q["protocol"], q["sim"], q["catalog_system_id"], q["init_sha256"],
            q["init_family"]) != (*k[:3], hashlib.sha256(k[3].encode()).hexdigest(), k[3].split("_", 1)[0]):
            raise ValueError("Catalog identity mismatch")
        if (q["catalog_scope"], q["sections"]) != (
            "HD_PREFIX" if records[0].hd else "OTHER_CATALOG",
            " | ".join(sorted({x[0] for x in refs}))):
            raise ValueError("Catalog scope/section mismatch")
        if (q["source_membership"], q["clear_rows_state"], q["live_profile_verified"]) != (
            "ACTIVE_TABLE_MAP", "NO_EXPORT", "False"):
            raise ValueError("Unexpected source/operation evidence, refuse downgrade")
        seen.add(key)
    if seen != set(expected):
        raise ValueError("Incomplete active queue")
    return expected


def mapping(path):
    if path.stat().st_size > 2 * 1024 * 1024:
        raise ValueError("Resource map size limit")
    out = {}
    for line in path.read_text(encoding="utf-8-sig").splitlines():
        name = line.partition("=")[0]
        if resource_clue(name) is None:
            continue
        m = re.fullmatch(r"([^=]+)=(\d+)(?:=(\d+))?", line)
        if not m or name.casefold() in out:
            raise ValueError("Invalid/duplicate selected resource map")
        out[name.casefold()] = m[2]
    return out


def names(path, is_plug, ids):
    # Standard directory metadata only: do not call ZipFile.read/open.
    out = {}
    with zipfile.ZipFile(path) as z:
        if len(z.infolist()) > 20000:
            raise ValueError("Archive member limit")
        for i in z.infolist():
            p = PurePosixPath(i.filename)
            if is_plug:
                if len(p.parts) != 2 or p.parts[0] not in ("Plugs", "Large_Plugs") or p.suffix.lower() != ".acb":
                    continue
            elif len(p.parts) != 1 or p.suffix.lower() != ".html":
                continue
            model = resource_clue(p.stem)
            if model is None:
                continue
            k = p.name.casefold()
            # Same connector filename in size copies is one clue.
            if k in out:
                if not is_plug:
                    raise ValueError("Duplicate selected help name")
                continue
            out[k] = {"make_clue": model[0], "model_clue": model[1], "name": k,
                      "resource_id": "" if is_plug else ids.get(p.stem.casefold(), ""),
                      "exact_ecu_binding": False}
    return sorted(out.values(), key=lambda r: r["name"])


def report(active, queue, help_rows, plugs):
    verified = validate_active(active, queue)
    tally = Counter()
    candidates = []
    summary = defaultdict(Counter)
    for q in queue:
        _, refs = verified[q["profile_key"]]
        if refs[0].hd:
            tally["HD_PREFIX_EXCLUDED_FROM_THIS_PASS"] += 1
            continue
        state, model = profile_clue(q["protocol"])
        tally[state] += 1
        if model is None:
            continue
        summary[model]["full_keys"] += 1
        summary[model]["source_rows"] += len(refs)
        candidates.append({"profile_key": q["profile_key"], "make_clue": model[0],
                           "model_clue": model[1], "protocol": q["protocol"],
                           "source_rows": q["source_rows"], "scope": state,
                           "read_state": "NO_EXPORT", "erase_state": "NO_EXPORT",
                           "live_authorization": False})
    for label, rows in (("help_filename_clues", help_rows), ("connector_filename_clues", plugs)):
        for r in rows:
            summary[(r["make_clue"], r["model_clue"])][label] += 1
            if label == "help_filename_clues" and r["resource_id"]:
                summary[(r["make_clue"], r["model_clue"])]["mapped_help"] += 1
    fields = ("full_keys", "source_rows", "help_filename_clues", "mapped_help", "connector_filename_clues")
    models = [{"make_clue": m[0], "model_clue": m[1], **{k: c[k] for k in fields},
               "exact_read_bindings": 0, "exact_erase_bindings": 0, "live_authorization": False}
              for m, c in sorted(summary.items())]
    return {"active_keys": len(verified), "active_source_rows": len(active),
            "classification": dict(tally), "candidate_protocol_names": len({r["protocol"] for r in candidates}),
            "candidate_keys": len(candidates), "candidate_source_rows": sum(r["source_rows"] for r in models),
            "help_filename_clues": len(help_rows), "mapped_help": sum(bool(r["resource_id"]) for r in help_rows),
            "connector_filename_clues": len(plugs), "model_rows": models,
            "profile_candidates": candidates, "help_rows": help_rows, "plug_rows": plugs,
            "new_exact_read_bindings": 0, "new_exact_erase_bindings": 0, "live_authorization": False}


def main():
    a = argparse.ArgumentParser(description=__doc__)
    for n in ("mdb", "queue", "resource-map", "help-zip", "plugs-zip"):
        a.add_argument("--" + n, type=Path, required=True)
    a.add_argument("--output-dir", type=Path)
    p = a.parse_args()
    if not 0 < p.mdb.stat().st_size <= MAX_DB:
        raise ValueError("Database size limit")
    data = p.mdb.read_bytes()
    active, _ = active_table(data)
    q = read_csv(text_file(p.queue), SOURCE_FIELDS)
    result = report(active, q, names(p.help_zip, False, mapping(p.resource_map)), names(p.plugs_zip, True, {}))
    result["mdb_sha256"] = hashlib.sha256(data).hexdigest()
    if p.output_dir:
        p.output_dir.mkdir()
        for key in ("profile_candidates", "model_rows", "help_rows", "plug_rows"):
            rows = result[key]
            if rows:
                with (p.output_dir / (key + ".csv")).open("x", encoding="utf-8-sig", newline="") as f:
                    writer = csv.DictWriter(f, fieldnames=list(rows[0]), delimiter=";")
                    writer.writeheader()
                    writer.writerows(rows)
    print(json.dumps({k: v for k, v in result.items() if k not in ("profile_candidates", "help_rows", "plug_rows")},
                     ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
