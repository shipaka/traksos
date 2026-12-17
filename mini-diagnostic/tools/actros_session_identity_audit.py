"""Offline chronology audit of already-associated CDP+ request/response pairs.

Does not establish ECU identity, physical routing, or authorization. Does not
read a device, send frames, persist reply payloads or export signatures.
"""
import argparse
from collections import Counter, defaultdict
from dataclasses import dataclass, field
import json
from pathlib import Path
import re

MAX_BYTES = 8 * 1024 * 1024
MAX_PAIRS = 4096
MAX_FRAME = 1024
FAMILIES = {"*644": ("07",), "*64B": ("07",), "*607": (),
            "*608": (), "*609": ("114", "3")}
START = {"*644", "*64B"}
IDENTITY_PATTERNS = {(0x21, 0x03), (0x22, 0xF1, 0x86)}


def addressed(frame):
    words = frame.split("_")
    family = words[0].upper()
    if family not in FAMILIES:
        return None
    selector = FAMILIES[family]
    offset = 1 + len(selector)
    if tuple(words[1:offset]) != selector:
        return None
    if any(not re.fullmatch(r"[0-9A-Fa-f]{2}", w) for w in words[offset:]):
        return None
    data = bytes.fromhex("".join(words[offset:]))
    if (len(data) < 4 or data[0] != 0x80 + len(data) - 3
            or data[0] > 0xBF or data[1] == data[2]):
        return None
    return family, tuple(data[1:3]), tuple(data[3:])


def reply_bytes(text):
    if not re.fullmatch(r"\*[0-9]{1,3}( [0-9]{1,3})*", text):
        return None
    try:
        return tuple(bytes(map(int, text[1:].split())))
    except ValueError:
        return None


def single_selector(payload, length):
    return len(payload) == length or (
        len(payload) == 7 and all(v == 255 for v in payload[length:]))


@dataclass
class Session:
    peer: tuple
    begin_ok: bool
    family: str
    observed: Counter = field(default_factory=Counter)
    # Opaque replies only in process memory, keyed by selector.
    candidates: dict = field(default_factory=dict)
    conflicts: set = field(default_factory=set)
    invalidated: bool = False
    first_dtc_preceded: bool | None = None
    first_clear_preceded: bool | None = None
    end_reason: str = "end_of_input"

    def candidate_present(self):
        return self.begin_ok and not self.invalidated and bool(self.candidates) and not self.conflicts


def validated_rows(document):
    rows = document.get("exchanges") if isinstance(document, dict) else None
    if not isinstance(rows, list) or not 1 <= len(rows) <= MAX_PAIRS:
        raise ValueError("Invalid pair count")
    prior = 0
    prior_time = -1
    for row in rows:
        if not isinstance(row, dict):
            raise ValueError("Invalid pair")
        usb = row.get("usb")
        tx, rx, when, duration = (row.get(k) for k in ("tx_end", "rx_end", "time_us", "duration_us"))
        if (not isinstance(usb, list) or len(usb) != 3 or
            any(type(n) is not int or n < 0 for n in usb) or
            any(type(n) is not int or n < 0 for n in (tx, rx, when, duration)) or
            not prior < tx < rx or when < prior_time):
            raise ValueError("Invalid USB epoch or pair chronology")
        for key in ("request", "reply"):
            frame = row.get(key)
            if (not isinstance(frame, str) or not 2 <= len(frame) <= MAX_FRAME or
                not frame.startswith("*") or any(not 32 <= ord(c) <= 126 for c in frame)):
                raise ValueError("Invalid frame")
        prior, prior_time = rx, when
        yield tuple(usb), row["request"], row["reply"]


def audit(document):
    sessions = []
    active = None
    previous_usb = None
    counts = Counter()
    # Cross-session agreement is descriptive; never rehydrate a candidate.
    historical = defaultdict(lambda: defaultdict(set))
    for usb, request, reply in validated_rows(document):
        counts["pairs"] += 1
        if previous_usb is not None and usb != previous_usb:
            counts["usb_epoch_changes"] += 1
            if active is not None:
                active.end_reason = "usb_epoch_change"
            active = None
        previous_usb = usb
        family = request.split("_", 1)[0].upper()
        if family not in FAMILIES:
            counts["other_pairs"] += 1
            # Only the repeatedly observed non-addressed marker is tolerated
            # inside a scope; an unknown operation may change its configuration.
            if active is not None and request != "*203":
                active.end_reason = "unknown_operation"
                active = None
            continue
        parsed = addressed(request)
        if parsed is None:
            counts["invalid_addressed_pairs"] += 1
            if active is not None:
                active.end_reason = "invalid_addressed_pair"
            active = None
            continue
        family, peer, payload = parsed
        if family in START:
            if active is not None:
                active.end_reason = "new_start"
            active = Session(peer, payload[0] == 0x3E and
                             single_selector(payload, 1) and reply == "*2", family)
            sessions.append(active)
            continue
        if active is None:
            counts["unassociated_addressed_pairs"] += 1
            continue
        if active.peer != peer:
            counts["peer_mismatches"] += 1
            active.end_reason = "peer_mismatch"
            active = None
            continue
        if family == "*607":
            active.end_reason = ("close_marker" if payload[0] == 0x82 and
                                 single_selector(payload, 1) and reply == "*1"
                                 else "unconfirmed_close")
            active = None
            continue
        sid = payload[0]
        if (family == "*608" and sid in (0x17, 0x18)) or (family == "*609" and sid == 0xA1):
            active.observed["dtc_requests"] += 1
            if active.first_dtc_preceded is None:
                active.first_dtc_preceded = active.candidate_present()
        if family == "*608" and sid == 0x14:
            active.observed["clear_requests"] += 1
            if active.first_clear_preceded is None:
                active.first_clear_preceded = active.candidate_present()
        size = {0x21: 2, 0x22: 3}.get(sid)
        if family != "*608" or size is None or len(payload) < size or not single_selector(payload, size):
            continue
        selector = payload[:size]
        raw = reply_bytes(reply)
        positive = (raw is not None and len(raw) > size and
                    raw[0] == sid + 0x40 and raw[1:size] == selector[1:])
        if selector not in IDENTITY_PATTERNS:
            if positive:
                active.observed["other_data_echoes"] += 1
            continue
        if not positive or not active.begin_ok:
            active.observed["identity_unconfirmed"] += 1
            # A failed identity observation cannot leave an older candidate usable.
            active.invalidated = True
            continue
        evidence = raw[size:]
        active.observed["identity_pattern_echoes"] += 1
        if selector in active.candidates and active.candidates[selector] != evidence:
            active.conflicts.add(selector)
        active.candidates[selector] = evidence
        historical[(usb, peer, active.family, selector)][len(sessions)].add(evidence)

    # Compare opaque data at a common selector across requested peers, not
    # actual ECU origins. Disagreement is evidence against one universal value.
    by_selector = defaultdict(lambda: defaultdict(set))
    for (usb, peer, _family, selector), by_session in historical.items():
        by_selector[(usb, selector)][peer].update(set().union(*by_session.values()))
    multiple_peers = [g for g in by_selector.values() if len(g) > 1]
    output = {key: counts[key] for key in (
        "pairs", "usb_epoch_changes", "other_pairs", "invalid_addressed_pairs",
        "unassociated_addressed_pairs", "peer_mismatches")}
    output.update({
        "sessions": len(sessions),
        "start_markers": sum(s.begin_ok for s in sessions),
        "end_reasons": dict(Counter(s.end_reason for s in sessions)),
        "identity_pattern_echoes": sum(s.observed["identity_pattern_echoes"] for s in sessions),
        "identity_unconfirmed": sum(s.observed["identity_unconfirmed"] for s in sessions),
        "other_data_echoes": sum(s.observed["other_data_echoes"] for s in sessions),
        "sessions_with_echoes": sum(bool(s.candidates) for s in sessions),
        "sessions_with_conflicts": sum(bool(s.conflicts) for s in sessions),
        "candidate_reusable_after_audit": False,  # closed/expired; never reuse
        "dtc_sessions": sum(s.first_dtc_preceded is not None for s in sessions),
        "dtc_first_preceded_by_candidate": sum(s.first_dtc_preceded is True for s in sessions),
        "clear_sessions": sum(s.first_clear_preceded is not None for s in sessions),
        "clear_first_preceded_by_candidate": sum(s.first_clear_preceded is True for s in sessions),
        "same_scope_groups": len(historical),
        "selectors_with_multiple_requested_peers": len(multiple_peers),
        "selectors_with_disjoint_peer_values": sum(
            all(a.isdisjoint(b) for i,a in enumerate(g.values())
                for j,b in enumerate(g.values()) if i < j)
            for g in multiple_peers),
        "repeated_scope_groups": sum(len(g) > 1 for g in historical.values()),
        "repeated_scope_agreement": sum(len(g) > 1 and len(set().union(*g.values())) == 1
                                        for g in historical.values()),
        "identity_verified": False, "route_verified": False, "live_use": False,
        "session_observations": [
            {"ordinal": i+1, "start_marker": s.begin_ok, "end_reason": s.end_reason,
             "identity_pattern_echoes": s.observed["identity_pattern_echoes"],
             "identity_unconfirmed": s.observed["identity_unconfirmed"],
             "other_data_echoes": s.observed["other_data_echoes"],
             "dtc_requests": s.observed["dtc_requests"],
             "clear_requests": s.observed["clear_requests"],
             "first_dtc_preceded_by_candidate": s.first_dtc_preceded,
             "first_clear_preceded_by_candidate": s.first_clear_preceded,
             "conflict": bool(s.conflicts), "identity_observation_failed": s.invalidated}
            for i, s in enumerate(sessions)]
    })
    return output


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("pairs_json", type=Path)
    args = parser.parse_args()
    try:
        if args.pairs_json.stat().st_size > MAX_BYTES:
            raise ValueError("Input limit")
        with args.pairs_json.open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if len(raw) > MAX_BYTES:
            raise ValueError("Input limit")
        result = audit(json.loads(raw))
    except (OSError, ValueError, RecursionError):
        parser.exit(2, "Invalid or unsupported offline input\n")
    print(json.dumps(result, indent=2, sort_keys=True))


if __name__ == "__main__":
    main()
