"""Offline exact ECU-variant candidate matching, not an ODX parser or VCI driver."""
import re
from collections import Counter

FIELDS = {"F187", "F188", "F189", "F18A", "F191", "F192", "F193", "F194", "F195"}
HW = {"F191", "F192"}
SW = {"F188", "F194"}
VERSION = {"F189", "F195"}

def valid_values(values):
    return isinstance(values, dict) and 0 < len(values) <= len(FIELDS) and all(
        k in FIELDS and isinstance(v, str) and
        re.fullmatch(r"(?:[0-9A-F]{2}){1,256}", v) for k, v in values.items())

def match_profiles(observations, profiles, *, consistent=False):
    """One explicitly associated peer; profiles contain exact AND criteria.
    Alternative patterns must be supplied separately. No inferred equivalence.
    Only counts leave the function; no ECU identifiers or profile contents.
    """
    def report(state, counts=None):
        return {"state": state, "counts": dict(counts or {}),
                "identity_verified": False, "live_read_allowed": False,
                "raw_payload_exported": False}
    if consistent is not True:
        return report("INCONSISTENT_OR_UNCORRELATED")
    if not valid_values(observations) or not isinstance(profiles, list) or not 1 <= len(profiles) <= 512:
        return report("INVALID_INPUT")
    counts = Counter()
    seen = set()
    for profile in profiles:
        if not valid_values(profile):
            return report("INVALID_PROFILE")
        keys = set(profile)
        # Require distinct part, supplier, hardware, software number and version.
        # Manufacturer and supplier namespaces remain independent.
        if not {"F187", "F18A"} <= keys or not keys & HW or not (
            {"F188", "F189"} <= keys or {"F194", "F195"} <= keys
        ):
            return report("INSUFFICIENT_PROFILE_CRITERIA")
        signature = tuple(sorted(profile.items()))
        if signature in seen:
            return report("DUPLICATE_PROFILE_CRITERIA")
        seen.add(signature)
        if any(k in observations and observations[k] != v for k,v in profile.items()):
            counts["excluded"] += 1
        elif not keys <= observations.keys():
            counts["incomplete"] += 1
        else:
            counts["exact_candidate"] += 1
    exact, incomplete = counts["exact_candidate"], counts["incomplete"]
    if exact > 1:
        state = "MULTIPLE_EXACT_CANDIDATES"
    elif exact == 1 and incomplete:
        state = "EXACT_WITH_UNRESOLVED_ALTERNATIVES"
    elif exact == 1:
        state = "SINGLE_EXACT_CANDIDATE"
    elif incomplete:
        state = "MORE_IDENTITY_FIELDS_NEEDED"
    else:
        state = "NO_MATCH"
    return report(state, {k:v for k,v in sorted(counts.items()) if v})
