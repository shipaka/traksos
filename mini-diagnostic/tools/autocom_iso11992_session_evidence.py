"""Conservative offline review of normalized ISO 11992 application exchanges.

This module does not reconstruct transport, communicate with an adapter,
generate requests, identify an ECU, or qualify a profile for live use.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

from autocom_iso11992_observation import inspect_severity

MAX_EVENTS = 4096
MAX_BYTES = 4 * 1024 * 1024
READ_STATES = {"FILTERED_LIST_CANDIDATE", "FILTERED_ZERO_CANDIDATE"}


def _uint(value, upper):
    return type(value) is int and 0 <= value <= upper


def _label(value):
    return isinstance(value, str) and re.fullmatch(r"[A-Za-z0-9_.-]{1,80}", value) is not None


def _physical(value):
    return _uint(value, 0x1FFFFFFF) and value & 0x1FFF0000 == 0x1CCE0000


def _result(state, **extra):
    return dict(state=state, **extra, route_verified=False,
                transport_verified=False, ecu_read_verified=False,
                no_faults_verified=False, ecu_clear_verified=False,
                live_read_allowed=False, live_clear_allowed=False,
                profile_binding_allowed=False)


def _reject(reason, ref=None):
    return _result("REJECTED_SEGMENT", reason=reason, ref=ref,
                   exchanges=[], reads=[], details=[], clears=[])


def _kind(data):
    if len(data) == 4 and data[:2] == b"\x19\x07":
        return "COUNT"
    if len(data) == 4 and data[:2] == b"\x19\x08":
        return "LIST"
    if len(data) == 5 and data[:2] == b"\x19\x09":
        return "DETAIL"
    if len(data) == 4 and data[0] == 0x14:
        return "CLEAR"
    return None


def _complete(exchange, rx, ref):
    tx = exchange["tx"]
    exchange.update(rx=rx, reply_ref=ref)
    if rx[0] == 0x7F:
        if len(rx) != 3 or rx[1] != tx[0]:
            return False
        exchange.update(state="NEGATIVE", nrc=rx[2])
    elif exchange["kind"] == "CLEAR":
        if rx != b"\x54":
            return False
        exchange["state"] = "CLEAR_ACK_CANDIDATE"
    elif rx[:2] != bytes([tx[0] + 0x40, tx[1]]):
        return False
    else:
        exchange["state"] = "POSITIVE_CANDIDATE"
    return True


def _assemble(events, route, window):
    """Match only a single serial request/response stream; no resynchronization."""
    exchanges = []
    pending = None
    last_ref, last_ms = 0, -1
    for event in events:
        if not isinstance(event, dict):
            return None, ("INVALID_EVENT", None)
        ref, now = event.get("ref"), event.get("ms")
        if not _uint(ref, 10**12) or ref <= last_ref or not _uint(now, 10**12) or now < last_ms:
            return None, ("ORDER_OR_TIME", None)
        if last_ms >= 0 and now-last_ms > window:
            return None, ("GAP_OUTSIDE_REVIEW_WINDOW", ref)
        last_ref, last_ms = ref, now
        if (event.get("bus") != route["bus"] or event.get("extended") is not True
                or event.get("complete") is not True):
            return None, ("BUS_OR_COMPLETENESS", ref)
        ident, ae, raw = event.get("can_id"), event.get("ae"), event.get("pdu")
        if (not _physical(ident) or not _uint(ae, 255)
                or not isinstance(raw, str) or not re.fullmatch(r"(?:[0-9A-Fa-f]{2}){1,255}", raw)):
            return None, ("INVALID_PDU_OR_ADDRESS", ref)
        data = bytes.fromhex(raw)
        if (ident, ae) == (route["request_can_id"], route["request_ae"]):
            if pending is not None:
                return None, ("INTERLEAVED_OR_UNANSWERED_REQUEST", ref)
            kind = _kind(data)
            if kind is None:
                return None, ("UNSUPPORTED_REQUEST", ref)
            pending = dict(kind=kind, tx=data, request_ref=ref, request_ms=now,
                           pending_refs=[], state="INCOMPLETE")
            exchanges.append(pending)
        elif (ident, ae) == (route["response_can_id"], route["response_ae"]):
            if pending is None:
                return None, ("ORPHAN_REPLY", ref)
            if now-pending["request_ms"] > window:
                return None, ("REPLY_OUTSIDE_REVIEW_WINDOW", ref)
            if data == bytes([0x7F, pending["tx"][0], 0x78]):
                pending["pending_refs"].append(ref)
                continue
            if not _complete(pending, data, ref):
                return None, ("UNMATCHED_REPLY", ref)
            pending = None
        else:
            return None, ("PEER_OR_AE_MISMATCH", ref)
    return exchanges, None


def _read_pair(a, b):
    if (a["kind"], b["kind"]) != ("COUNT", "LIST"):
        return None
    refs = [a["request_ref"], a.get("reply_ref"), b["request_ref"], b.get("reply_ref")]
    if a["state"] != "POSITIVE_CANDIDATE" or b["state"] != "POSITIVE_CANDIDATE":
        return dict(state="COUNT_OR_LIST_NOT_POSITIVE", exchange_refs=refs)
    report = inspect_severity(a["tx"], a["rx"], b["tx"], b["rx"], associated=True)
    mask, status = a["tx"][2:]
    if report["state"] in READ_STATES:
        available = report["availability"]
        if not mask or not (status & available):
            report = dict(state="NO_EFFECTIVE_FILTER")
        elif any(not (r["severity"] & mask) or not (r["supported_status"] & status)
                 for r in report["records"]):
            report = dict(state="RECORD_FILTER_MISMATCH")
    return dict(report, exchange_refs=refs, severity_mask=mask, status_mask=status)


def _detail(exchange, read):
    entry = dict(request_ref=exchange["request_ref"], reply_ref=exchange.get("reply_ref"))
    if exchange["state"] != "POSITIVE_CANDIDATE":
        return dict(entry, state="DETAIL_NOT_POSITIVE")
    rx, tx = exchange["rx"], exchange["tx"]
    if len(rx) == 3:
        return dict(entry, state="DETAIL_NO_RECORD")
    if len(rx) != 9 or rx[5:8] != tx[2:]:
        return dict(entry, state="DETAIL_ECHO_OR_LENGTH")
    if read is None or read["state"] not in READ_STATES:
        return dict(entry, state="DETAIL_WITHOUT_MATCHED_LIST")
    expected = (rx[3], rx[4], rx[5:8].hex().upper(), rx[8])
    if rx[2] == read["availability"] and any(
            (r["severity"], r["functional_unit"], r["dtc"], r["status"]) == expected
            for r in read["records"]):
        return dict(entry, state="DETAIL_MATCHES_LIST_CANDIDATE",
                    list_refs=read["exchange_refs"])
    return dict(entry, state="DETAIL_DIFFERS_FROM_LIST")


def review(document, *, max_reply_ms=5000):
    """Review caller-declared complete PDU observations, never a live capture.

    The timer is an analysis bound, not an ECU/session/adapter timeout.
    Structural ambiguity rejects the entire segment, not just one exchange.
    """
    if not isinstance(document, dict) or type(document.get("schema")) is not int or document["schema"] != 1:
        return _reject("INVALID_SCHEMA")
    route, events = document.get("route"), document.get("events")
    if not _label(document.get("session_id")) or not _uint(max_reply_ms, 10000) or max_reply_ms == 0:
        return _reject("INVALID_SESSION_OR_WINDOW")
    if not isinstance(route, dict) or not _label(route.get("bus")):
        return _reject("INVALID_ROUTE")
    req, resp = route.get("request_can_id"), route.get("response_can_id")
    if not _physical(req) or not _physical(resp) or req == resp or (req & 0xFF) == ((req >> 8) & 0xFF):
        return _reject("INVALID_PHYSICAL_ADDRESS")
    if (req & 0xFF) != ((resp >> 8) & 0xFF) or ((req >> 8) & 0xFF) != (resp & 0xFF):
        return _reject("NONRECIPROCAL_ADDRESS")
    if not all(_uint(route.get(key), 255) for key in ("request_ae", "response_ae")):
        return _reject("INVALID_AE")
    if not isinstance(events, list) or not 1 <= len(events) <= MAX_EVENTS:
        return _reject("EVENT_COUNT")
    exchanges, error = _assemble(events, route, max_reply_ms)
    if error:
        return _reject(*error)
    # A matched count/list is only a same-segment candidate. Unlike isolated
    # positive replies it carries the DTC format, availability and filter.
    reads = {}
    for i in range(len(exchanges)-1):
        candidate = _read_pair(exchanges[i], exchanges[i+1])
        if candidate is not None:
            reads[i] = candidate
    details, clears = [], []
    detail_anchor = {}
    for i, exchange in enumerate(exchanges):
        if exchange["kind"] == "DETAIL":
            # Require adjacency to the count/list, or another immediately
            # preceding successfully matched detail from that list.
            anchor = reads.get(i-2) or detail_anchor.get(i-1)
            detail = _detail(exchange, anchor)
            details.append(detail)
            if detail["state"] == "DETAIL_MATCHES_LIST_CANDIDATE":
                detail_anchor[i] = anchor
        if exchange["kind"] != "CLEAR":
            continue
        entry = dict(request_ref=exchange["request_ref"], reply_ref=exchange.get("reply_ref"),
                     state=exchange["state"], all_group=exchange["tx"][1:] == b"\xff\xff\xff")
        if entry["state"] == "CLEAR_ACK_CANDIDATE":
            entry["state"] = "CLEAR_ACK_ONLY"
            pre, post = reads.get(i-2), reads.get(i+1)
            if (entry["all_group"] and pre is not None and post is not None
                    and pre["state"] in READ_STATES and post["state"] in READ_STATES
                    and all(pre[k] == post[k] for k in ("severity_mask", "status_mask", "availability"))):
                entry.update(state="FILTERED_BEFORE_AFTER_CANDIDATE",
                             before_count=pre["count"], after_count=post["count"],
                             before_refs=pre["exchange_refs"], after_refs=post["exchange_refs"],
                             after_filter_empty=post["count"] == 0,
                             count_decreased=post["count"] < pre["count"])
        clears.append(entry)
    # Preserve references and classifications, not raw request/reply bytes.
    summaries = [{k: v for k, v in exchange.items() if k not in {"tx", "rx", "request_ms"}}
                 for exchange in exchanges]
    return _result("OFFLINE_SEGMENT_CANDIDATE", exchanges=summaries,
                   reads=list(reads.values()), details=details, clears=clears,
                   session_complete=all(e["state"] != "INCOMPLETE" for e in exchanges))


def _unique_pairs(pairs):
    result = {}
    for key, value in pairs:
        if key in result:
            raise ValueError("duplicate JSON key")
        result[key] = value
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("input", type=Path, help="Local normalized JSON segment; no live capture")
    parser.add_argument("--max-reply-ms", type=int, default=5000)
    args = parser.parse_args()
    try:
        with args.input.open("rb") as source:
            raw = source.read(MAX_BYTES+1)
        if len(raw) > MAX_BYTES:
            raise ValueError("input exceeds limit")
        document = json.loads(raw, object_pairs_hook=_unique_pairs)
        result = review(document, max_reply_ms=args.max_reply_ms)
        result["input_sha256"] = hashlib.sha256(raw).hexdigest()
    except (OSError, ValueError, RecursionError):
        result = _reject("INPUT_UNREADABLE_OR_INVALID")
    print(json.dumps(result, indent=2, ensure_ascii=True))
    return 2 if result["state"] == "REJECTED_SEGMENT" else 0


if __name__ == "__main__":
    raise SystemExit(main())
