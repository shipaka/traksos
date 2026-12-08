#!/usr/bin/env python3
"""Offline comparison of extracted USB/SPP ASCII transcripts with integrity counts.
No capture, hardware access, replay, raw export or verified ECU semantics.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
from compare_autocom_transcripts import compare, load, MAX_BYTES

ISSUES = ("non_ascii_chunks", "non_ascii_or_control_bytes", "empty_terminator",
          "invalid_prefix_or_byte", "oversized_frame", "unfinished_at_capture_end")
MAX_PAYLOAD = 16 * 1024 * 1024
MAX_SUMMARY = 65536

def audit(frames, summary, transport):
    if not isinstance(summary, dict) or transport not in ("USB", "SPP"):
        raise ValueError("invalid extraction summary")
    if summary.get("complete_session_proven") is not False or summary.get("ecu_read_verified") is not False:
        raise ValueError("unexpected evidence flags")
    if transport == "USB":
        if summary.get("ascii_frames_are_candidates") is not True:
            raise ValueError("not a USB extraction summary")
    elif summary.get("transport") != "BLUETOOTH_SPP" or summary.get("schema") != 1 or summary.get("vehicle_io") is not False:
        raise ValueError("not an SPP extraction summary")
    counts = summary.get("counts")
    if not isinstance(counts, dict):
        raise ValueError("missing counts")
    allowed = {"rows"} if transport == "SPP" else set()
    for d in ("TX", "RX"):
        allowed.update(d+"_"+key for key in ("packets", "frames")+ISSUES)
    if any(k not in allowed or type(v) is not int or not 0 <= v <= MAX_PAYLOAD for k,v in counts.items()):
        raise ValueError("invalid or unknown extraction counter")
    size = summary.get("bytes")
    if type(size) is not int or not 1 <= size <= MAX_PAYLOAD:
        raise ValueError("invalid payload size")
    observed = Counter(d for d,_,_,_ in frames)
    for d in ("TX","RX"):
        if observed[d] != counts.get(d+"_frames",0):
            raise ValueError("transcript and summary frame counts disagree")
        if observed[d] and counts.get(d+"_packets",0) == 0:
            raise ValueError("frame without packet")
    if transport == "SPP" and counts.get("rows") != sum(counts.get(d+"_packets",0) for d in ("TX","RX")):
        raise ValueError("SPP row and packet counts disagree")
    accounted = sum(len(raw)+1 for _,raw,_,_ in frames)
    if accounted > size:
        raise ValueError("ASCII exceeds observed payload bytes")
    issues = {k:v for k,v in counts.items() if v and any(k.endswith("_"+i) for i in ISSUES)}
    omitted = size-accounted
    return {"frames":len(frames),"payload_bytes":size,"ascii_bytes_including_cr":accounted,
            "unaccounted_payload_bytes":omitted,"reported_issues":issues,
            "raw_chunks_preserved":summary.get("raw_chunks_preserved") is True if transport=="USB" else False,
            "state":"LIMITED_ASCII_EVIDENCE" if omitted or issues else "COUNTS_CONSISTENT_UNVERIFIED",
            "capture_completeness_proven":False,"summary_authenticity_proven":False}

def review(usb_lines, usb_summary, spp_lines, spp_summary):
    # Copy bounded lines once. Reject excessive input before materializing further.
    def bounded(lines):
        output=[]; size=0
        for line in lines:
            size+=len(line.encode("utf-8"))
            if size>MAX_BYTES or len(output)>=50000:
                raise ValueError("transcript limit")
            output.append(line)
        return output
    u,s=bounded(usb_lines),bounded(spp_lines)
    ua,sa=audit(load(u),usb_summary,"USB"),audit(load(s),spp_summary,"SPP")
    comparison=compare(u,s)
    return {"schema":1,"usb_integrity":ua,"spp_integrity":sa,
            "state":"LIMITED_ASCII_EVIDENCE" if any(x["state"]=="LIMITED_ASCII_EVIDENCE" for x in (ua,sa)) else "COUNTS_CONSISTENT_UNVERIFIED",
            "comparison":comparison,"ecu_read_verified":False,"vehicle_io":False,
            "raw_payload_exported":False,"independent_capture_proven":False}

def read_summary(path):
    if not path.is_file() or not 0 < path.stat().st_size <= MAX_SUMMARY:
        raise ValueError("invalid summary size")
    with path.open(encoding="utf-8") as f:
        return json.load(f)

def main():
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument("usb_directory")
    parser.add_argument("spp_directory")
    args=parser.parse_args()
    try:
        u,s=Path(args.usb_directory),Path(args.spp_directory)
        uf,sf=u/"private-transcript.jsonl",s/"private-transcript.jsonl"
        us,ss=u/"summary.json",s/"summary.json"
        if uf.samefile(sf) or us.samefile(ss):
            raise ValueError("distinct extraction files required")
        if any(not p.is_file() or not 0 < p.stat().st_size <= MAX_BYTES for p in (uf,sf)):
            raise ValueError("invalid transcript size")
        with uf.open(encoding="utf-8") as ul,sf.open(encoding="utf-8") as sl:
            print(json.dumps(review(ul,read_summary(us),sl,read_summary(ss)),indent=2))
    except (OSError,ValueError):
        parser.exit(2,"Integrity review failed: check extraction files and counters\n")

if __name__=="__main__":
    main()
