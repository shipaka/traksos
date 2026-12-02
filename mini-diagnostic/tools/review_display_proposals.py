"""Validate admin proposals against an exact, clean checkout and real Kotlin lookup.

No source edits, publishing, URL fetches or installation. Requires local Gradle/JDK
and Android SDK. The result is a review report, not a proof of source authenticity.
"""
import argparse
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
from urllib.parse import urlsplit

MINI = Path(__file__).resolve().parents[1]
ROOT = MINI.parent
SHA = re.compile(r"[0-9a-f]{40}")
CODE = re.compile(r"[A-Za-zА-Яа-яЁё0-9][A-Za-zА-Яа-яЁё0-9 ./_№-]*")
CLASSES = {"NEW_CANDIDATE", "EXACT_DUPLICATE", "EXISTING_CONFLICT",
           "PARTIAL_COMPATIBLE", "PARTIAL_CONFLICT"}


def strict_object(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("Duplicate JSON key")
        result[key] = value
    return result


def fields(obj, keys):
    if not isinstance(obj, dict) or set(obj) != set(keys):
        raise ValueError("Unexpected object fields")


def bounded(value, limit):
    if not isinstance(value, str) or not 1 <= len(value) <= limit or value != value.strip():
        raise ValueError("Invalid text length or padding")
    if any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in value):
        raise ValueError("Control characters")
    return value


def validate(data, head):
    fields(data, ["schema", "kind", "publication", "baseCommit", "group",
                  "reviewRevision", "reviewEvidence", "candidate"])
    if type(data["schema"]) is not int or data["schema"] != 1 or data["kind"] != "DISPLAY_REFERENCE_PROPOSAL" or data["publication"] != "REVIEW_ONLY":
        raise ValueError("Not a review-only proposal")
    if not SHA.fullmatch(head) or data["baseCommit"] != head:
        raise ValueError("Proposal base commit does not match checkout")
    revision = data["reviewRevision"]
    if type(revision) is not int or not 1 <= revision <= 2147483647:
        raise ValueError("Invalid review revision")
    bounded(data["reviewEvidence"], 800)
    group = data["group"]
    fields(group, ["edition", "target", "code", "status"])
    edition = bounded(group["edition"], 64)
    if not re.fullmatch(r"[A-Z][A-Z0-9_]*", edition):
        raise ValueError("Invalid edition")
    if group["target"] is not None:
        bounded(group["target"], 48)
        if not re.fullmatch(r"[a-z0-9-]+", group["target"]):
            raise ValueError("Invalid target")
    code = bounded(group["code"], 32)
    if not CODE.fullmatch(code) or not re.search("[0-9]", code) or any(len(t)>12 for t in re.split(r"[ ./_№-]+", code)):
        raise ValueError("Invalid technical code")
    if group["status"] not in ("PARTIAL_FIELDS", "NOT_FOUND"):
        raise ValueError("Invalid observation status")
    candidate = data["candidate"]
    fields(candidate, ["component", "condition", "sourceUrl", "document", "locator"])
    for key, size in (("component",160),("condition",500),("sourceUrl",800),("document",160),("locator",120)):
        bounded(candidate[key],size)
    if code in (candidate["component"],candidate["condition"]):
        raise ValueError("Code alone is not a description")
    source = urlsplit(candidate["sourceUrl"])
    if source.scheme != "https" or not source.hostname or source.username is not None or source.password is not None:
        raise ValueError("Invalid source URL")
    return data


def git(*args):
    return subprocess.check_output(["git","-C",str(ROOT),*args],text=True).strip()


def clean_head():
    head = git("rev-parse","HEAD")
    if git("status","--porcelain","--untracked-files=all","--","mini-diagnostic"):
        raise ValueError("Mini checkout has tracked or untracked changes; review a clean commit")
    return head


def load(path, head):
    with path.open("rb") as f:
        raw = f.read(16385)
    if len(raw)>16384:
        raise ValueError("Proposal too large")
    return validate(json.loads(raw.decode("utf-8"),object_pairs_hook=strict_object),head), hashlib.sha256(raw).hexdigest()


def batch_flags(proposals):
    # Runtime lookup is keyed by edition + code, NOT by target or review status.
    seen = {}
    for i, p in enumerate(proposals):
        key = (p["group"]["edition"], p["group"]["code"])
        seen.setdefault(key, []).append(i)
    flags = {}
    for indexes in seen.values():
        if len(indexes)>1:
            same = all(proposals[i]["candidate"]==proposals[indexes[0]]["candidate"] for i in indexes)
            for i in indexes:
                flags[i]="BATCH_DUPLICATE" if same else "BATCH_CONFLICT"
    return flags


def encoded_row(p):
    g,c=p["group"],p["candidate"]
    return "\t".join(base64.b64encode(v.encode("utf-8")).decode("ascii") for v in
                     (g["edition"],g["target"] or "",g["code"],c["component"],c["condition"]))


def review(paths, gradle):
    if not 1<=len(paths)<=100:
        raise ValueError("Provide 1–100 proposal files")
    head=clean_head()
    loaded=[load(p,head) for p in paths]
    proposals=[p for p,_ in loaded]
    flags=batch_flags(proposals)
    with tempfile.TemporaryDirectory(prefix="mini-display-review-") as directory:
        input_path=Path(directory)/"input.tsv"
        output_path=Path(directory)/"output.tsv"
        input_path.write_text("\n".join(map(encoded_row,proposals))+"\n",encoding="utf-8")
        env=dict(os.environ,TRAKSOS_DISPLAY_PROPOSAL_INPUT=str(input_path),
                 TRAKSOS_DISPLAY_PROPOSAL_OUTPUT=str(output_path))
        subprocess.run([gradle,"--no-daemon",":app:testDebugUnitTest","--tests",
                        "*DisplayProposalReviewTest","--rerun-tasks"],cwd=MINI,env=env,check=True)
        results=output_path.read_text(encoding="utf-8").splitlines()
    if clean_head()!=head or len(results)!=len(proposals):
        raise ValueError("Checkout changed or incomplete comparison")
    rows=[]
    for i,(p,digest) in enumerate(loaded):
        cols=results[i].split("\t")
        if len(cols)!=2 or cols[0]!=str(i+1) or cols[1] not in CLASSES:
            raise ValueError("Invalid comparison result")
        rows.append({"proposalSha256":digest,"group":p["group"],"comparison":cols[1],
                     "batchFlag":flags.get(i),"reviewRequired":True})
    return {"schema":1,"kind":"DISPLAY_PROPOSAL_REVIEW","publication":"REVIEW_ONLY",
            "baseCommit":head,"items":rows,"sourcesVerified":False,"catalogModified":False}


def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("proposals",nargs="+",type=Path)
    parser.add_argument("--gradle",default="gradle")
    parser.add_argument("--output",required=True,type=Path)
    args=parser.parse_args()
    try:
        # Never replace an existing review report, source or input file.
        if args.output.exists() or args.output.resolve().is_relative_to(ROOT.resolve()):
            raise ValueError("Use a new report path outside the repository")
        report=review(args.proposals,args.gradle)
        with args.output.open("x",encoding="utf-8") as f:
            json.dump(report,f,ensure_ascii=False,indent=2)
            f.write("\n")
    except (ValueError,OSError,subprocess.CalledProcessError) as exc:
        parser.exit(1,f"Review failed: {exc}\n")


if __name__=="__main__":
    main()
