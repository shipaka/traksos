"""Review already parsed Autocom metadata transcript windows, never execute them."""
from collections import Counter
from decimal import Decimal
from autocom_metadata_shapes import audit, KEYS, SELF_TEST


def review_frames(frames, max_gap_ms=2200):
    """Accept only a clean excerpt, using the validated output of transcript load().

    Pairing is inferred from ordering, not authenticated. No resync after ambiguity.
    """
    def result(state, **extra):
        return dict(state=state, **extra, association_verified=False,
                    hardware_capability_verified=False, live_read_allowed=False,
                    vehicle_io=False, raw_payload_exported=False)
    if type(max_gap_ms) is not int or not 1 <= max_gap_ms <= 10000:
        return result("INVALID_GAP_POLICY")
    if not isinstance(frames, list) or not 1 <= len(frames) <= 1024:
        return result("FRAME_COUNT")
    pairs, issues = [], Counter()
    pending = None
    last = Decimal(-1)
    for direction, raw, start, end in frames:
        if start < last or end < start:
            issues["OVERLAP_OR_ORDER"] += 1
        last = end
        if direction == "TX":
            if pending is not None:
                issues["MISSING_REPLY"] += 1
            pending = (raw, end)
            if raw not in KEYS and not SELF_TEST.fullmatch(raw):
                issues["OUTSIDE_METADATA_SCOPE"] += 1
        elif pending is None:
            issues["UNSOLICITED_OR_EXTRA_REPLY"] += 1
        else:
            tx, tx_end = pending
            pending = None
            if start < tx_end or (end-tx_end)*1000 >= max_gap_ms:
                issues["REPLY_TIME_WINDOW"] += 1
            pairs.append((tx, raw))
    if pending is not None:
        issues["MISSING_REPLY"] += 1
    if issues or not pairs:
        return result("AMBIGUOUS_EXCERPT", issues=dict(sorted(issues.items())))
    return result("ORDERED_PAIR_CANDIDATES", pair_count=len(pairs),
                  observations=audit(pairs, associated=True))


def main():
    import argparse
    import json
    from pathlib import Path
    from compare_autocom_transcripts import load, MAX_BYTES

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("transcript", help="Private JSONL, metadata-only excerpt")
    parser.add_argument("--max-gap-ms", type=int, default=2200)
    args = parser.parse_args()
    try:
        path = Path(args.transcript)
        if not path.is_file() or not 0 < path.stat().st_size <= MAX_BYTES:
            raise ValueError("input size")
        with path.open(encoding="utf-8") as source:
            report = review_frames(load(source), args.max_gap_ms)
        print(json.dumps(report, indent=2))
    except (OSError, ValueError):
        parser.exit(2, "Invalid or unreadable transcript\n")
    if report["state"] != "ORDERED_PAIR_CANDIDATES":
        parser.exit(2)


if __name__ == "__main__":
    main()
