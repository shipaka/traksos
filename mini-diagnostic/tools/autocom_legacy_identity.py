"""Conservative legacy ECU identity observation; no bus access or identifier export."""
def result(state, **fields):
    return dict(state=state, **fields, identity_verified=False,
                live_read_allowed=False, raw_payload_exported=False)

def printable(data):
    return all(32 <= x <= 126 for x in data)

def j1587(frame):
    """One already delimited, standalone J1708 message including checksum."""
    if not isinstance(frame, bytes) or not 4 <= len(frame) <= 21:
        return result("INVALID_FRAME")
    if sum(frame) % 256:
        return result("CHECKSUM_ERROR")
    mid, pid, n = frame[:3]
    if mid < 128:
        return result("UNSUPPORTED_MID")
    if pid == 192:
        return result("SECTIONED_PARAMETER_UNSUPPORTED")
    if pid not in (234, 243):
        return result("UNSUPPORTED_PID")
    if n != len(frame)-4:
        return result("LENGTH_OR_MULTIPLE_PARAMETERS")
    data = frame[3:-1]
    if pid == 234:
        if not data or not printable(data):
            return result("INVALID_SOFTWARE_FIELDS")
        fields = data.split(b"*")
        if any(not f for f in fields):
            return result("UNSUPPORTED_SOFTWARE_LAYOUT")
        return result("SOFTWARE_CANDIDATE", fields=len(fields))
    if len(data) < 3 or data[0] < 128 or not printable(data[1:]):
        return result("INVALID_COMPONENT_FIELDS")
    fields = data[1:].split(b"*")
    if len(fields) != 3 or len(fields[0]) not in (0,5):
        return result("UNSUPPORTED_COMPONENT_LAYOUT")
    return result("COMPONENT_CANDIDATE", described_mid_differs=data[0]!=mid,
                  make_present=bool(fields[0].strip()), model_present=bool(fields[1]),
                  serial_present=bool(fields[2]))

def j1939(pgn, source_address, payload):
    """One externally reassembled complete application payload, no padding inferred."""
    if type(source_address) is not int or not 0 <= source_address <= 253:
        return result("INVALID_SOURCE")
    if type(pgn) is not int or pgn not in (64965,65242,65259):
        return result("UNSUPPORTED_PGN")
    if not isinstance(payload,bytes) or not 1 <= len(payload) <= 1785:
        return result("INVALID_PAYLOAD")
    if pgn == 65242:
        count, data = payload[0], payload[1:]
        if not 1 <= count <= 254 or not printable(data) or not data.endswith(b"*"):
            return result("UNSUPPORTED_SOFTWARE_LAYOUT")
        fields=data[:-1].split(b"*")
        if len(fields)!=count or any(not f for f in fields):
            return result("FIELD_COUNT_MISMATCH")
        return result("SOFTWARE_CANDIDATE",fields=count)
    if not printable(payload) or not payload.endswith(b"*"):
        return result("UNSUPPORTED_COMPONENT_LAYOUT")
    fields=payload[:-1].split(b"*")
    if len(fields)!=(5 if pgn==64965 else 4):
        return result("FIELD_COUNT_MISMATCH")
    if pgn==64965:
        return result("ECU_CANDIDATE",part_present=bool(fields[0]),
                      serial_present=bool(fields[1]),manufacturer_present=bool(fields[4]))
    if len(fields[0])>5:
        return result("UNSUPPORTED_COMPONENT_LAYOUT")
    return result("COMPONENT_CANDIDATE",make_present=bool(fields[0]),
                  model_present=bool(fields[1]),serial_present=bool(fields[2]))

def kwp(request,reply,*,associated=False):
    """Complete application PDUs; do not assume first record byte echoes option."""
    if associated is not True:
        return result("UNASSOCIATED")
    if not isinstance(request,bytes) or len(request) not in (1,2) or request[0]!=0x1A:
        return result("UNSUPPORTED_REQUEST")
    if not isinstance(reply,bytes) or not 1<=len(reply)<=256:
        return result("INVALID_REPLY")
    if reply[0]==0x7F:
        if len(reply)!=3 or reply[1]!=0x1A:
            return result("UNMATCHED_NEGATIVE")
        return result("PENDING_CANDIDATE" if reply[2]==0x78 else "NEGATIVE_CANDIDATE")
    if reply[0]!=0x5A or len(reply)<2:
        return result("UNEXPECTED_REPLY")
    return result("IDENTIFICATION_RECORD_CANDIDATE",record_bytes=len(reply)-1,
                  option_present=len(request)==2,record_format_established=False)
