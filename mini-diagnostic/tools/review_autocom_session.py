#!/usr/bin/env python3
"""Review one existing, authorized CDP+ USB capture without a special bench.

Requires Python and Wireshark/tshark. Reads existing files only; never opens
an adapter, generates commands, replays a session or publishes private frames.
"""
import argparse
import json
from pathlib import Path
import subprocess
import sys

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("capture")
    parser.add_argument("--bus", required=True)
    parser.add_argument("--device", required=True)
    parser.add_argument("--output", required=True)
    parser.add_argument("--tshark", default="tshark")
    args = parser.parse_args()
    base = Path(__file__).resolve().parent
    capture = Path(args.capture).resolve(strict=True)
    out = Path(args.output).resolve()
    if out.exists():
        parser.error("Use a new private output directory")
    out.mkdir(mode=0o700, parents=True)
    packet_dir = out / "packets"
    frame_dir = out / "frames"
    subprocess.run([sys.executable, str(base / "review_autocom_usb.py"),
                    str(capture), "--bus", args.bus, "--device", args.device,
                    "--output", str(packet_dir), "--tshark", args.tshark],
                   check=True, timeout=300)
    packets = json.loads((packet_dir / "summary.json").read_text(encoding="utf-8"))
    report = {"schema": 1, "packet_counts": {
        k: packets[k] for k in ("packets", "endpoints", "transfer_types",
                                "truncated_frames", "unclassified_rows")},
        "complete_session_proven": False, "ecu_read_verified": False}
    if packets["truncated_frames"] or packets["unclassified_rows"]:
        report["status"] = "PACKETS_REQUIRE_REVIEW"
    else:
        try:
            subprocess.run([sys.executable, str(base / "extract_autocom_ftdi.py"),
                            str(packet_dir / "autocom-private.pcapng"), "--output",
                            str(frame_dir), "--tshark", args.tshark],
                           check=True, timeout=300)
            frames = json.loads((frame_dir / "summary.json").read_text(encoding="utf-8"))
            report["frame_counts"] = frames["counts"]
            report["status"] = "PRIVATE_FRAMES_EXTRACTED_NOT_VALIDATED"
        except (OSError, ValueError, subprocess.SubprocessError):
            report["status"] = "FRAME_EXTRACTION_REQUIRES_REVIEW"
    report["warning"] = "Only this count summary is intended for initial sharing. Raw files stay private. No ECU compatibility or command semantics inferred."
    (out / "review-summary.json").write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
    print(out / "review-summary.json")
    return 0 if report["status"] == "PRIVATE_FRAMES_EXTRACTED_NOT_VALIDATED" else 2

if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except (OSError, ValueError, subprocess.SubprocessError):
        sys.exit("Review failed; inspect local tool output. No live operation was performed.")
