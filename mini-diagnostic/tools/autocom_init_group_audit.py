"""Offline catalog ambiguity and KWP-like template shape audit. No device I/O."""
import argparse
from collections import Counter, defaultdict
import csv
import json
from pathlib import Path
import re

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 20000
MAX_FIELD = 1024
CATALOG_FIELDS = ("source_record_id", "brand_code", "system_id_text", "sim_index",
                  "protocol_name", "init_pattern_observed", "evidence_status", "live_use")
KEYS = (
    ("scope_system", ("brand_code", "system_id_text")),
    ("scope_system_init", ("brand_code", "system_id_text", "init_pattern_observed")),
    ("scope_system_init_sim", ("brand_code", "system_id_text", "init_pattern_observed", "sim_index")),
)


def read_rows(path, required):
    if not path.is_file() or path.stat().st_size > MAX_BYTES:
        raise ValueError("invalid input file or size")
    with path.open(encoding="utf-8-sig", newline="") as stream:
        r = csv.DictReader(stream, delimiter=";", strict=True)
        if not r.fieldnames or not set(required) <= set(r.fieldnames) or len(set(r.fieldnames)) != len(r.fieldnames):
            raise ValueError("invalid input columns")
        for i, row in enumerate(r):
            if i >= MAX_ROWS:
                raise ValueError("row limit")
            if None in row or any(v is None or len(v) > MAX_FIELD for v in row.values()):
                raise ValueError("invalid row width or field length")
            yield row


def validated(rows):
    seen = set()
    for x in rows:
        if len(seen) >= MAX_ROWS:
            raise ValueError("row limit")
        if any(not isinstance(x.get(k), str) or not x[k] or
               len(x[k]) > MAX_FIELD or x[k] != x[k].strip() or
               any(ord(c) < 32 or ord(c) == 127 for c in x[k]) for k in CATALOG_FIELDS):
            raise ValueError("invalid catalog field")
        if (x["evidence_status"], x["live_use"]) != ("source_catalog_only", "not_verified"):
            raise ValueError("not a catalog-only row")
        key = x["source_record_id"]
        if (key in seen or not re.fullmatch(r"[0-9]+", key)
                or not re.fullmatch(r"[0-9]{3}", x["brand_code"])
                or not re.fullmatch(r"[0-9]+", x["sim_index"])):
            raise ValueError("invalid catalog row identity")
        seen.add(key)
        yield x


def physical_header(tokens):
    """Checksum-free structural candidate, NOT a valid complete wire frame."""
    if not 4 <= len(tokens) <= 259 or any(not re.fullmatch(r"[0-9A-F]{2}", t) for t in tokens):
        return None
    data = bytes.fromhex(" ".join(tokens))
    fmt, target, source = data[:3]
    if fmt >> 6 != 2 or target == source:
        return None
    n, start = fmt & 63, 3
    separate = n == 0
    if separate:
        n, start = data[3], 4
    if n == 0 or len(data) != start + n:
        return None
    return {"target": f"{target:02X}", "tester": f"{source:02X}",
            "format": f"{fmt:02X}", "length": n, "length_field": "separate" if separate else "embedded",
            "first_payload_byte": f"{data[start]:02X}"}


def classify_init(pattern):
    if pattern == "*":
        return "missing_placeholder"
    parts = pattern.split("_")
    if len(parts) >= 4 and parts[0] in {"6*", "68", "6A"} and parts[1] == "1" and parts[2] in {"250", "500"}:
        # This is a structural template, not an actual speed or interface confirmation.
        if len(parts) == 4 and parts[3] == "*":
            return "can_shape_wildcard"
        if len(parts) == 5 and re.fullmatch(r"[0-9A-F]{8}", parts[3]) and parts[4] == "*":
            return "can_shape_explicit_id_wildcard"
        return "unresolved_can_shape"
    if len(parts) >= 2 and parts[0] == "4B" and re.fullmatch(r"[0-9A-F]{2}", parts[1]):
        return "serial_shape" if physical_header(parts[2:]) else "invalid_serial_shape"
    return "unresolved_other"


def grouping(rows):
    result = {}
    for label, fields in KEYS:
        groups = defaultdict(list)
        for row in rows:
            groups[tuple(row[k] for k in fields)].append(row)
        counts = [len({x["protocol_name"] for x in group}) for group in groups.values()]
        ambiguous = [g for g in groups.values() if len({x["protocol_name"] for x in g}) > 1]
        result[label] = {"groups": len(groups), "ambiguous_groups": len(ambiguous),
                         "ambiguous_rows": sum(map(len, ambiguous)),
                         "single_label_rows": len(rows)-sum(map(len, ambiguous)),
                         "largest_label_count": max(counts, default=0)}
    return result


def compare_label(system, header):
    if system == header["target"]:
        return "exact_byte_label"
    if re.fullmatch(r"[0-9A-F]{3}", system) and system[:2] == header["target"]:
        return "longer_label_prefix_matches"
    return "unresolved_label"


def summarize(rows):
    rows = list(validated(rows))
    if not rows:
        raise ValueError("empty catalog")
    init_counts, labels, modes, selectors, testers = (Counter() for _ in range(5))
    serial_targets = set()
    by_protocol = defaultdict(list)
    sim_by_literal_profile = defaultdict(set)
    for x in rows:
        pattern = x["init_pattern_observed"]
        kind = classify_init(pattern)
        init_counts[kind] += 1
        by_protocol[x["protocol_name"]].append(x)
        sim_by_literal_profile[(x["brand_code"],x["system_id_text"],pattern,x["protocol_name"])].add(x["sim_index"])
        if kind == "serial_shape":
            t = pattern.split("_")
            h = physical_header(t[2:])
            labels[compare_label(x["system_id_text"], h)] += 1
            modes[h["length_field"]] += 1
            selectors[t[1]] += 1
            testers[h["tester"]] += 1
            serial_targets.add(h["target"])
    def multi(field):
        return sum(len({x[field] for x in group})>1 for group in by_protocol.values())
    return {"rows": len(rows), "shape_counts": dict(init_counts),
            "grouping_all": grouping(rows),
            "grouping_without_placeholders": grouping([x for x in rows if x["init_pattern_observed"] != "*"]),
            "grouping_placeholders": grouping([x for x in rows if x["init_pattern_observed"] == "*"]),
            "same_literal_profile_sim": {
                "groups": len(sim_by_literal_profile),
                "groups_with_multiple_sim_values": sum(len(v)>1 for v in sim_by_literal_profile.values()),
                "group_counts_by_distinct_sim_values": dict(sorted(Counter(len(v) for v in sim_by_literal_profile.values()).items()))},
            "protocol_label_reuse": {"unique_labels": len(by_protocol),
                 "across_catalog_groups": multi("brand_code"), "multiple_system_labels": multi("system_id_text"),
                 "multiple_init_templates": multi("init_pattern_observed"), "multiple_sim_values": multi("sim_index")},
            "serial_shape_evidence": {"label_relations": dict(labels), "length_fields": dict(modes),
                 "distinct_target_bytes": len(serial_targets), "selector_field_counts": dict(selectors),
                 "tester_field_counts": dict(testers), "wire_validated": False},
            "live_use": False}


def candidate_count(rows, scope, system, init=None, sim=None):
    """Literal predicates on catalog text; missing observations never synthesize commands."""
    if not re.fullmatch(r"[0-9]{3}", scope) or not system or len(system) > MAX_FIELD:
        raise ValueError("invalid scope or system")
    if sim is not None and not re.fullmatch(r"[0-9]+", sim):
        raise ValueError("invalid sim")
    matches = [r for r in validated(rows) if r["brand_code"] == scope and r["system_id_text"] == system
               and (init is None or r["init_pattern_observed"] == init)
               and (sim is None or r["sim_index"] == sim)]
    count = len({r["protocol_name"] for r in matches})
    placeholders = sum(r["init_pattern_observed"] == "*" for r in matches)
    return {"catalog_rows": len(matches), "distinct_protocol_labels": count,
            "placeholder_rows": placeholders,
            "state": "no_catalog_match" if not count else "one_catalog_label" if count == 1 else "ambiguous_labels",
            "identity_verified": False, "route_verified": False, "live_use": False}


CAPTURE_FIELDS = ("Кадр OUT", "Префикс CDP+", "Формат", "Цель", "Источник", "Сервис",
                  "Длина с сервисом", "Исходный запрос без CR")


def capture_summary(rows):
    """Only starts explicitly selected by the original operator-derived prefix column."""
    seen, counts, selectors, testers, lengths = set(), Counter(), Counter(), Counter(), Counter()
    for x in rows:
        prefix = x["Префикс CDP+"]
        if not re.fullmatch(r"\*6(?:44|4B)_[0-9A-F]{2}", prefix):
            continue
        key = x["Кадр OUT"]
        if not re.fullmatch(r"[0-9]+", key) or key in seen:
            raise ValueError("invalid or duplicate capture frame")
        seen.add(key)
        raw = x["Исходный запрос без CR"]
        if not raw.startswith(prefix + "_"):
            raise ValueError("prefix mismatch")
        h = physical_header(raw[len(prefix)+1:].split("_"))
        if h is None:
            raise ValueError("incorrect captured header shape")
        if (h["format"], h["target"], h["tester"], h["first_payload_byte"], h["length"]) != (
            f"{int(x['Формат'],16):02X}", f"{int(x['Цель'],16):02X}", f"{int(x['Источник'],16):02X}",
            f"{int(x['Сервис'],16):02X}", int(x["Длина с сервисом"])):
            raise ValueError("capture derived columns disagree")
        counts[prefix.split("_")[0]] += 1
        selectors[prefix.split("_")[1]] += 1
        testers[h["tester"]] += 1
        lengths[h["length_field"]] += 1
    return {"selected_starts": len(seen), "prefix_counts": dict(counts),
            "selector_field_counts": dict(selectors), "tester_field_counts": dict(testers),
            "length_fields": dict(lengths), "physical_route_verified": False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("catalog", type=Path)
    parser.add_argument("--capture-csv", type=Path)
    parser.add_argument("--scope")
    parser.add_argument("--system")
    parser.add_argument("--init")
    parser.add_argument("--sim")
    args = parser.parse_args()
    try:
        rows = list(read_rows(args.catalog, CATALOG_FIELDS))
        result = summarize(rows)
        if args.scope is not None or args.system is not None or args.init is not None or args.sim is not None:
            if args.scope is None or args.system is None:
                raise ValueError("scope and system required")
            result["literal_candidate_query"] = candidate_count(rows,args.scope,args.system,args.init,args.sim)
        if args.capture_csv:
            result["captured_start_evidence"] = capture_summary(read_rows(args.capture_csv, CAPTURE_FIELDS))
        print(json.dumps(result, indent=2, ensure_ascii=False))
    except (ValueError, KeyError, TypeError, csv.Error) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
