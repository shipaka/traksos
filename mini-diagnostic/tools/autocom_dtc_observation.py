"""Offline test of one narrow hypothesis: CDP+ decimal text wraps KWP SIDs.
Not a DTC decoder, request generator, live driver or proof of ECU responses.
"""
import re

def observe(request, reply):
    """Inputs are one independently associated, CR-stripped TX/RX frame each."""
    def result(state, candidate_count=None):
        return {"state":state, "candidate_count":candidate_count,
                "ecu_read_verified":False, "no_faults_verified":False}
    if not isinstance(request,str) or not isinstance(reply,str):
        return result("INVALID_FRAME")
    if len(request)>512 or len(reply)>4096:
        return result("INVALID_FRAME")
    if not re.fullmatch(r"\*608_18(?:_[0-9A-Fa-f]{2}){1,32}",request):
        return result("UNSUPPORTED_REQUEST")
    if not re.fullmatch(r"\*[0-9]{1,3}(?: [0-9]{1,3}){0,1024}",reply):
        return result("INVALID_DECIMAL_FRAME")
    fields=[int(t) for t in reply[1:].split(" ")]
    if any(v>255 for v in fields):
        return result("INVALID_DECIMAL_FRAME")
    if fields[0]==97:
        return result("PARAMETER_SID_CONFLICT")
    if fields[0]==127:
        if len(fields)!=3 or fields[1]!=24:
            return result("UNMATCHED_NEGATIVE_CANDIDATE")
        return result("NEGATIVE_OR_PENDING_CANDIDATE")
    if fields[0]!=88:
        return result("UNEXPECTED_PREFIX")
    if len(fields)<2:
        return result("MISSING_COUNT_CANDIDATE")
    count=fields[1]
    if count==0:
        return result("ZERO_COUNT_CANDIDATE",0) if len(fields)==2 else result("ZERO_WITH_TRAILING_DATA")
    # Record width and status encoding depend on the exact ECU profile.
    if len(fields)==2:
        return result("NONZERO_WITHOUT_RECORDS",count)
    return result("NONZERO_UNDECODED_CANDIDATE",count)
