"""Offline comparison of an observed CDP+ textual reply and a separately
extracted KWP application PDU. Does not authenticate capture origin or transmit.
"""
import re

def compare_kwp(request, reply, bus_request, bus_reply):
    def result(state, count=None, payload_size=None, record_width=None):
        return dict(state=state, candidate_count=count, record_bytes=payload_size,
                    equal_record_width_candidate=record_width,
                    ecu_read_verified=False, no_faults_verified=False,
                    vehicle_io=False, raw_payload_exported=False)
    if not isinstance(request,str) or not re.fullmatch(r"\*608_18(?:_[0-9A-Fa-f]{2}){1,32}",request):
        return result("UNSUPPORTED_REQUEST")
    if not isinstance(reply,str) or len(reply)>4096 or not re.fullmatch(r"\*[0-9]{1,3}(?: [0-9]{1,3}){0,1024}",reply):
        return result("INVALID_REPLY")
    values=[int(t) for t in reply[1:].split(" ")]
    if any(v>255 for v in values):
        return result("INVALID_REPLY")
    if not all(isinstance(p,bytes) and 1<=len(p)<=1025 for p in (bus_request,bus_reply)):
        return result("INVALID_BUS_PDU")
    if bytes.fromhex(request[5:].replace("_"," ")) != bus_request:
        return result("REQUEST_BYTES_DIFFER")
    if bytes(values)!=bus_reply:
        return result("REPLY_BYTES_DIFFER")
    if values[0]==127:
        if len(values)!=3 or values[1]!=0x18:
            return result("INVALID_NEGATIVE_CANDIDATE")
        return result("MATCHED_PENDING_CANDIDATE" if values[2]==0x78 else "MATCHED_NEGATIVE_CANDIDATE")
    if values[0]!=0x58 or len(values)<2:
        return result("UNEXPECTED_SERVICE")
    count=values[1]
    size=len(values)-2
    if count==0:
        return result("MATCHED_ZERO_CANDIDATE",0,0) if not size else result("ZERO_WITH_TRAILING_DATA")
    if not size:
        return result("COUNT_WITHOUT_RECORDS",count,0)
    # Equal-sized records are a hypothesis only; status length and code format
    # are manufacturer-specific. Do not select any split or decode a code.
    width=size//count if size%count==0 and size//count>=2 else None
    return result("MATCHED_NONZERO_CANDIDATE",count,size,width)
