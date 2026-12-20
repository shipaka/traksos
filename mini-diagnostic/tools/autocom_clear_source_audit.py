#!/usr/bin/env python3
"""Read-only comparison of the two supplied Actros captures and local VCI files.

No hardware access, command generation, DLL execution, or replay. The report
contains observations (not a command table), never manufacturer code or RX data.
The capture adapter is the existing strict USBPcap/FTDI reader for this dataset.
"""
import argparse
from collections import Counter
import json
from pathlib import Path
import re
from compare_cdp_sessions import frames, payload

MAX_INPUT = 256 * 1024 * 1024
MAX_DLL = 4 * 1024 * 1024
# Exact names, not substrings and not proof of executable use.
TRANSPORT_SYMBOLS = ("Read", "Write", "ReadJvcMsg", "Connect", "Disconnect",
                     "ConfigSerialPort", "SetReadTimeout", "SetWriteTimeout")
FLASH_SYMBOLS = ("ErasePages", "WriteMemory", "InitiateBootLoader")
DTC_SYMBOLS = ("ClearDTC", "ClearFault", "DeleteDTC", "EraseDTC",
               "ReadDTC", "ClearFaultMemory", "EraseFaultMemory")
RESET = {"*200", "*201", "*20A", "*607", "*644", "*64B"}
SETUP = {"*644", "*64B"}


def symbols(data):
    if len(data) > MAX_DLL or not data.startswith(b"MZ"):
        raise ValueError("Expected bounded PE DLL")
    # String tokens only. Not a disassembly, not a call graph.
    tokens = set(re.findall(rb"[A-Za-z_][A-Za-z0-9_]{2,63}", data))
    return {name: [s for s in group if s.encode() in tokens]
            for name, group in (("transport_names", TRANSPORT_SYMBOLS),
                                ("flash_names", FLASH_SYMBOLS),
                                ("dtc_names", DTC_SYMBOLS))}


def pairs(rows):
    pending = {}
    for dev, ep, n, t, line in rows:
        if ep == 2:
            if dev in pending:
                raise ValueError("Overlapping request on one device")
            pending[dev] = (n, t, line)
        elif ep == 129 and dev in pending:
            tx, start, cmd = pending.pop(dev)
            if not 0 <= t - start <= 10:
                raise ValueError("Response outside bounded capture interval")
            yield dev, tx, n, cmd, line
        elif ep == 129 and line != "*!":
            raise ValueError("Unassociated response")
    if pending:
        raise ValueError("Incomplete request")


def route_data(cmd):
    fam, *fields = cmd.split("_")
    if not fields or fam not in {"*608", "*609", *SETUP}:
        return None
    skip = 2 if fam == "*609" else 1 if fam in SETUP or fields[0] == "08" else 0
    target, tester, body = payload(fields[skip:])
    return fam, fields, target, tester, body


def decimal_reply(reply):
    if len(reply) > 800 or not re.fullmatch(r"\*\d{1,3}(?: \d{1,3})*", reply):
        return None
    values = tuple(map(int, reply[1:].split()))
    return values if all(0 <= v <= 255 for v in values) else None


def list_result(fam, fields, body, rx):
    """Recognize only list layouts observed in these captures."""
    if fam == "*608" and body == [0x18, 2, 255, 255]:
        if rx and len(rx) >= 2 and rx[0] == 0x58 and len(rx) == 2 + 3*rx[1]:
            return "18", rx[1]
    if fam == "*609" and body == [0xA1] + [255]*6 and fields[0] in ("114", "115"):
        width = 4 if fields[0] == "114" else 5
        if rx and len(rx) >= 2 and rx[:2] == (len(rx), 0xE1) and (len(rx)-2) % width == 0:
            return "A1-" + fields[0], (len(rx)-2)//width
    return None


def clear_form(fam, fields, body):
    if fam != "*608" or body[0] != 0x14:
        return None
    if fields[0] == "87" and body == [0x14]+[255]*6:
        return "long"
    if fields[0] == "83" and body == [0x14,255,255]:
        return "short"
    if fields[0] == "80" and body == [0x14,255,255]:
        return "explicit-length"
    return "unclassified"


def audit(observations):
    states, events = {}, []
    for dev, tx, response_frame, cmd, reply in observations:
        family = cmd.split("_")[0]
        if family in RESET:
            states.pop(dev, None)
        data = route_data(cmd)
        if not data:
            continue
        fam, fields, target, tester, body = data
        if family in SETUP:
            if reply == "*2":
                states[dev] = {"target": (target,tester), "last": None, "pending": None}
            continue
        state = states.get(dev)
        if state is not None and state["target"] != (target,tester):
            # Do not let a previous target supply evidence for another.
            states.pop(dev)
            state = None
        rx = decimal_reply(reply)
        form = clear_form(fam, fields, body)
        if form:
            ack = form != "unclassified" and rx == (0x54,) + (255,)*(len(body)-1)
            event = {"target": f"{target:02X}", "form": form,
                     "request_frame": tx, "reply_frame": response_frame,
                     "setup_observed": state is not None, "positive_reply": ack,
                     "before": state["last"] if state else None, "after": None}
            events.append(event)
            if state is not None:
                state["last"] = None
                state["pending"] = event if ack else None
            continue
        if (fam == "*608" and body[0] == 0x18) or (fam == "*609" and body[0] == 0xA1):
            if state is None:
                continue
            result = list_result(fam, fields, body, rx)
            event = state["pending"]
            if event is not None:
                # The first list attempt is definitive for this observed interval.
                # A failed/mismatched attempt is not silently replaced by later data.
                event["after"] = result
                state["pending"] = None
            state["last"] = result
    for event in events:
        a, b = event["before"], event["after"]
        event["comparable"] = bool(event["positive_reply"] and a and b and a[0] == b[0])
        event["count_change"] = b[1]-a[1] if event["comparable"] else None
    return events


def capture(path, devices):
    if path.stat().st_size > MAX_INPUT:
        raise ValueError("Capture exceeds limit")
    items = audit(pairs(frames(path, devices)))
    return {"events": items, "forms": dict(Counter(e["form"] for e in items)),
            "positive": sum(e["positive_reply"] for e in items),
            "comparable": sum(e["comparable"] for e in items)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--capture-a", required=True, type=Path)
    parser.add_argument("--capture-b", required=True, type=Path)
    parser.add_argument("--dll", nargs="*", type=Path, default=[])
    args = parser.parse_args()
    if len(args.dll) > 10:
        raise ValueError("Too many inputs")
    dll = []
    for f in args.dll:
        if f.stat().st_size > MAX_DLL:
            raise ValueError("DLL exceeds limit")
        dll.append({"name": f.name, **symbols(f.read_bytes())})
    result = {"a": capture(args.capture_a, {9,14}), "b": capture(args.capture_b, {5}),
              "static_dll_tokens": dll, "live_authorization": False,
              "warning": "Static names are evidence leads, not a call graph; a positive reply is not proof of zero faults."}
    print(json.dumps(result, indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
