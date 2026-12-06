"""Offline normalization of user-selected driver logs to existing CDP payload rows.

Input dialect documented by automotive-protocol-re (MIT); independently written.
No hooks, DLL changes, capture, replay, or hardware access. Driver-level bytes
may be vehicle-side instead of host-to-CDP. Require explicit provenance.
"""
from collections import Counter
from decimal import Decimal
import json
import re

MAX_ROWS = 100000
MAX_BYTES = 16 * 1024 * 1024
MAX_LINE = 32768
HEX = re.compile(r"[0-9a-fA-F]{2}(?: [0-9a-fA-F]{2})*")

def normalize(lines, *, host_cdp_layer=False):
    if host_cdp_layer is not True:
        raise ValueError("Host-to-CDP provenance must be asserted explicitly")
    counts = Counter()
    chunks = []
    total = 0
    last = Decimal("-1")
    meta = end = False
    reported_errors = None
    for ordinal, line in enumerate(lines, 1):
        if ordinal > MAX_ROWS or len(line) > MAX_LINE:
            raise ValueError("Input limit")
        row = json.loads(line, parse_float=Decimal)
        if not isinstance(row, dict):
            raise ValueError("Row type")
        kind = row.get("kind")
        if end:
            raise ValueError("Trailing record after session end")
        if ordinal == 1:
            if kind != "meta":
                raise ValueError("Missing header")
            meta = True
            continue
        if kind == "meta_end":
            reported_errors = row.get("errors")
            if type(reported_errors) is not int or reported_errors < 0:
                raise ValueError("Invalid error count")
            end = True
            continue
        if kind not in ("data", "open", "close", "error"):
            raise ValueError("Unknown record kind")
        t = row.get("t")
        if type(t) not in (int, Decimal):
            raise ValueError("Missing timestamp")
        now = Decimal(t)
        if not now.is_finite() or not 0 <= now <= 10**9 or now < last:
            raise ValueError("Timestamp order")
        if now.as_tuple().exponent < -12:
            raise ValueError("Timestamp precision")
        last = now
        if kind != "data":
            counts[kind] += 1
            continue
        direction = row.get("dir")
        payload = row.get("bytes")
        if direction not in ("tx","rx","eh","echo") or not isinstance(payload,str) or not HEX.fullmatch(payload):
            raise ValueError("Invalid data record")
        data = bytes.fromhex(payload)
        total += len(data)
        if total > MAX_BYTES:
            raise ValueError("Payload limit")
        counts[direction] += 1
        # Keep echo evidence separate. Do not silently promote it to ECU RX.
        if direction in ("tx","rx"):
            chunks.append(dict(direction=direction.upper(),time_s=format(now,"f"),packet=ordinal,hex=data.hex()))
    if not meta or not end:
        raise ValueError("Incomplete session")
    if not chunks:
        raise ValueError("No payload records")
    report = dict(counts=dict(counts),reported_errors=reported_errors,
                  excluded_echo_records=counts["eh"]+counts["echo"],
                  clean_candidate=not (counts["eh"] or counts["echo"] or counts["error"] or reported_errors),
                  host_layer_operator_asserted=True,complete_session_proven=False,
                  ecu_read_verified=False,route_verified=False,vehicle_io=False)
    return report,chunks
