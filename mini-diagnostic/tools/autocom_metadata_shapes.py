"""Offline metadata and self-test string review of already associated pairs.
Never infer firmware authenticity, relay state or permission for live traffic.
"""
from collections import Counter, defaultdict
import re

KEYS = {"*20A": "DEVICE", "*200": "SERIAL", "*201": "FIRMWARE", "*203": "SUPPLY"}
SELF_TEST = re.compile(r"\*918[A-F]")
NUMERIC = re.compile(r"\*([0-9]{1,12})")
FLAGGED = re.compile(r"\*([01]) ([0-9]{1,12})")
AMBIGUOUS = {"0", "1", "80", "88", "97", "121", "255"}


def audit(pairs, *, associated=False):
    """One caller-selected peer/session, CR-stripped complete pairs. Counts only."""
    def result(state, **extra):
        return dict(state=state, **extra, identity_verified=False,
                    firmware_verified=False, hardware_capability_verified=False,
                    self_test_verified=False, live_read_allowed=False,
                    raw_payload_exported=False)
    if associated is not True:
        return result("UNASSOCIATED")
    if not isinstance(pairs, (list, tuple)) or not 1 <= len(pairs) <= 512:
        return result("INVALID_INPUT")
    values = defaultdict(set)
    forms = defaultdict(Counter)
    issues = Counter()
    tests = Counter()
    for pair in pairs:
        if not isinstance(pair, (list, tuple)) or len(pair) != 2:
            return result("INVALID_INPUT")
        tx, rx = pair
        if not all(isinstance(s, str) and re.fullmatch(r"\*[ -~]{1,63}", s) for s in pair):
            issues["INVALID_FRAME"] += 1
            continue
        key = KEYS.get(tx)
        if key == "DEVICE":
            if rx == "*CDP+":
                values[key].add("CDP+")
                forms[key]["LABEL"] += 1
            else:
                issues["UNEXPECTED_DEVICE"] += 1
            continue
        if key is not None:
            match = FLAGGED.fullmatch(rx)
            if match:
                flag, value = match.groups()
                form = "PREFIX_" + flag
            elif key != "SUPPLY" and (match := NUMERIC.fullmatch(rx)):
                value = match.group(1)
                if value in AMBIGUOUS:
                    issues["AMBIGUOUS_NUMERIC_PREFIX"] += 1
                    continue
                form = "UNPREFIXED_VALUE"
            else:
                issues["UNEXPECTED_METADATA"] += 1
                continue
            if key == "SUPPLY" and (len(value) > 4 or int(value) > 6000):
                issues["SUPPLY_RANGE"] += 1
                continue
            values[key].add(value)
            forms[key][form] += 1
            continue
        if SELF_TEST.fullmatch(tx):
            # Static firmware strings, not validated commands or test functions.
            if rx == tx + "_OK":
                tests[tx[-1] + "_OK_STRING"] += 1
            elif rx == tx + "_FAIL" and tx[-1] in "ABCF":
                tests[tx[-1] + "_FAIL_STRING"] += 1
            else:
                issues["UNEXPECTED_SELF_TEST_STRING"] += 1
        else:
            issues["OUTSIDE_SCOPE"] += 1
    fields = {k: {"distinct_values": len(values[k]), "forms": dict(sorted(forms[k].items())),
                  "conflict": k != "SUPPLY" and len(values[k]) > 1}
              for k in sorted(values)}
    return result("OBSERVATIONS_ONLY", fields=fields,
                  missing_identity_fields=[k for k in ("DEVICE", "SERIAL", "FIRMWARE") if k not in fields],
                  issues=dict(sorted(issues.items())), self_test_strings=dict(sorted(tests.items())))
