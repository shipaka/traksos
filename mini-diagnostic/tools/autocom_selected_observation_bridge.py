#!/usr/bin/env python3
"""Offline correlation of explicit catalogue selections with observed R/E pairs.

Selection is a declaration supplied by the recording operator, not ECU
identification. Fingerprints bind references to input files; they do not
authenticate the declaration. No command construction, raw output or I/O.
"""
import argparse
from collections import Counter, defaultdict
import hashlib
import json
from pathlib import Path
import re

from autocom_clear_export_compare import DIGEST, load
from autocom_clear_profile_matrix import read_csv, scan_text, source_pair, text_file
from autocom_hd_er_intake import hd_index, trailer_index, variant_key

OPS = ("read", "erase")
REF = ("capture_sha256", "device", "tx", "rx", "operation",
       "request_sha256", "reply_sha256")
MAX_SELECTIONS = 20000


def file_digest(path):
    with path.open("rb") as stream:
        h = hashlib.sha256()
        for chunk in iter(lambda: stream.read(1024 * 1024), b""):
            h.update(chunk)
        return h.hexdigest()


def reference(row):
    if not isinstance(row, dict) or not set(REF) <= row.keys():
        raise ValueError("Incomplete observation reference")
    for k in ("capture_sha256", "request_sha256", "reply_sha256"):
        if not isinstance(row[k], str) or not DIGEST.fullmatch(row[k]):
            raise ValueError("Invalid observation fingerprint")
    for k in ("device", "tx", "rx"):
        if type(row[k]) is not int or row[k] < 1:
            raise ValueError("Invalid observation location")
    if row["tx"] >= row["rx"] or row["operation"] not in OPS:
        raise ValueError("Invalid observation operation/order")
    return tuple(row[k] for k in REF)


def observation_index(report):
    if not isinstance(report, dict):
        raise ValueError("Invalid observation report")
    rows = report.get("observations")
    if (report.get("live_authorization") is not False or
            not isinstance(rows, list) or len(rows) > MAX_SELECTIONS):
        raise ValueError("Expected bounded offline observation report")
    out = {}
    locations = set()
    for row in rows:
        ref = reference(row)
        location = ref[:4]
        if (location in locations or row.get("live_authorization") is not False
                or row.get("oem_full_profile_key") is not None
                or type(row.get("response_valid")) is not bool
                or row.get("status") not in ("RECORDED_CONTEXT", "PAIR_ONLY")
                or (row["status"] == "RECORDED_CONTEXT" and not row["response_valid"])):
            raise ValueError("Ambiguous, pre-authorized or malformed observation")
        locations.add(location)
        out[ref] = row["status"]
    return out


def catalog(anchors, queue):
    hd = hd_index(anchors, queue)
    triples = defaultdict(set)
    for row in queue:
        triples[(row["protocol"], row["sim"], row["catalog_system_id"])].add(row["profile_key"])
    # Do not pick a default even if future catalogue data has a collision.
    return hd, triples


def selection_target(target, hd, triples, trailer):
    if not isinstance(target, dict):
        raise ValueError("Invalid selection")
    scope = target.get("scope")
    if scope == "HD":
        fields = {"scope", "protocol", "sim", "system_id", "source_row"}
        if set(target) != fields or not all(isinstance(target[k], str) for k in fields):
            raise ValueError("Literal exact HD selection required")
        triple = tuple(target[k] for k in ("protocol", "sim", "system_id"))
        ref = source_pair(target["source_row"])
        keys = triples.get(triple, set())
        if len(keys) != 1:
            raise ValueError("Unbound or ambiguous HD triple")
        key = next(iter(keys))
        if ref not in hd[key]:
            raise ValueError("HD selection source row mismatch")
        return ("HD", key), ref
    if scope == "TRAILER":
        if set(target) != {"scope", "module_id", "variant", "source_ref"}:
            raise ValueError("Separate exact trailer selection required")
        module, ref = target["module_id"], target["source_ref"]
        if (not isinstance(module, str) or module not in trailer
                or not isinstance(ref, str) or ref != ref.strip()
                or not re.fullmatch(r"[A-Za-z0-9_.:/ -]{1,256}", ref)):
            raise ValueError("Invalid trailer selection source")
        return ("TRAILER", module, variant_key(target["variant"])), ref
    raise ValueError("Only HD or trailer selection supported")


def correlate(anchors, queue, trailer, report, manifests, report_sha, catalog_sha):
    hd, triples = catalog(anchors, queue)
    obs = observation_index(report)
    # Complete scope, even when no claims were supplied.
    if report.get("hd_full_keys") != len(hd) or report.get("trailer_reference_count") != len(trailer):
        raise ValueError("Observation report catalogue size mismatch")
    claims = defaultdict(set)
    sources = set()
    total = 0
    for manifest, source_sha in manifests:
        if (not isinstance(manifest, dict)
                or set(manifest) != {"schema", "observation_report_sha256", "catalog_sha256", "selections"}
                or type(manifest["schema"]) is not int or manifest["schema"] != 1
                or manifest["observation_report_sha256"] != report_sha
                or manifest["catalog_sha256"] != catalog_sha
                or not isinstance(manifest["selections"], list)
                or not isinstance(source_sha, str) or not DIGEST.fullmatch(source_sha)
                or source_sha in sources):
            raise ValueError("Stale, duplicate or invalid selection manifest")
        sources.add(source_sha)
        seen = set()
        for item in manifest["selections"]:
            total += 1
            if (total > MAX_SELECTIONS or not isinstance(item, dict)
                    or set(item) != {"observation", "selected"}):
                raise ValueError("Invalid selection record/count")
            ref = reference(item["observation"])
            if set(item["observation"]) != set(REF) or ref not in obs or ref in seen:
                raise ValueError("Duplicate or unknown observation reference")
            seen.add(ref)
            entity, source_ref = selection_target(item["selected"], hd, triples, trailer)
            claims[ref].add((entity, source_ref, source_sha))
    by_entity = defaultdict(Counter)
    details = []
    states = Counter()
    for ref, status in obs.items():
        selected = claims[ref]
        entities = {e for e, _, _ in selected}
        # Different declarations about the same frame are never used as
        # independent corroboration or silently resolved by majority vote.
        state = ("NO_SELECTION" if not selected else
                 "CONFLICT" if len(entities) != 1 else
                 "DECLARED_CONTEXT_ONLY" if status == "RECORDED_CONTEXT" else
                 "DECLARED_PAIR_ONLY")
        states[state] += 1
        for e in entities:
            by_entity[e][(ref[4], state)] += 1
        details.append({"reference":dict(zip(REF,ref)), "state":state,
                        "declarations":[{"entity":list(e),"source_ref":r,
                                         "manifest_sha256":s}
                                        for e,r,s in sorted(selected)]})
    def states_for(entity):
        counts = by_entity.get(entity, {})
        return {op:{state:counts[(op,state)] for state in
                    ("DECLARED_CONTEXT_ONLY","DECLARED_PAIR_ONLY","CONFLICT")
                    if counts.get((op,state))}
                for op in OPS}
    hd_details = [{"profile_key":k,**states_for(("HD",k))} for k in sorted(hd)]
    tr_details = [{"module_id":m,"declared_variants":[
        {"variant_key":e[2],**states_for(e)}
        for e in sorted(by_entity) if e[:2] == ("TRAILER",m)]} for m in sorted(trailer)]
    return {"hd_profiles":len(hd), "hd_source_rows":sum(map(len,hd.values())),
            "trailer_reference_modules":len(trailer), "observation_count":len(obs),
            "declaration_count":total,"observation_states":dict(states),
            "hd_details":hd_details,"trailer_details":tr_details,"observation_details":details,
            "exact_oem_read_profiles_added":0,"exact_oem_erase_profiles_added":0,
            "verified_trailer_variants_added":0,"live_authorization":False}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("scan-zip","hd-queue","trailer-matrix","observation-report"):
        parser.add_argument("--"+name,type=Path,required=True)
    parser.add_argument("--selection",type=Path,action="append",default=[])
    args = parser.parse_args()
    if len(args.selection)>20:
        raise ValueError("Selection manifest count limit")
    anchors = read_csv(scan_text(args.scan_zip),("group","section","row","prot","sim","systemId","init"))
    queue = read_csv(text_file(args.hd_queue),("profile_key","protocol","sim","catalog_system_id",
                                             "sections","source_rows","clear_rows_state","live_profile_verified"))
    # Pin all three catalogue files, not just a similarly sized export.
    catalog_sha = hashlib.sha256("".join(file_digest(p) for p in
                    (args.scan_zip,args.hd_queue,args.trailer_matrix)).encode("ascii")).hexdigest()
    report = load(args.observation_report)
    report_sha = file_digest(args.observation_report)
    result = correlate(anchors,queue,trailer_index(args.trailer_matrix),report,
                       [(load(p),file_digest(p)) for p in args.selection],report_sha,catalog_sha)
    result.update(observation_report_sha256=report_sha,catalog_sha256=catalog_sha)
    print(json.dumps(result,ensure_ascii=False,indent=2))


if __name__ == "__main__":
    main()
