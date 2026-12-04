"""Offline ISO 11992 application PDU checks; never opens a VCI or generates traffic."""

DIDS = {0xF001, 0xF002, 0xF00F, 0xF18D, 0xF190, 0xF197}
UNITS = {1: "BRAKING", 2: "ABS", 3: "EBS", 4: "STABILITY", 6: "TYRES",
         7: "SUSPENSION", 0x19: "TRACTOR_TRAILER_COMMUNICATION"}


def result(state, **fields):
    return dict(state=state, **fields, ecu_read_verified=False,
                no_faults_verified=False, live_read_allowed=False)


def pdu(value, maximum=255):
    return isinstance(value, bytes) and 1 <= len(value) <= maximum


def inspect_did(request, reply, *, associated=False):
    if associated is not True:
        return result("UNASSOCIATED")
    if not pdu(request) or len(request) != 3 or request[0] != 0x22:
        return result("INVALID_REQUEST")
    did = int.from_bytes(request[1:], "big")
    if did not in DIDS:
        return result("UNSUPPORTED_DID")
    if not pdu(reply):
        return result("INVALID_REPLY")
    if reply[0] == 0x7F:
        return negative(reply, 0x22)
    if len(reply) < 4 or reply[:3] != bytes([0x62]) + request[1:]:
        return result("DID_ECHO_OR_LENGTH")
    # Retain only shape: no VIN, remote address or undocumented list decoding.
    return result("DID_RECORD_CANDIDATE", did=f"{did:04X}",
                  record_bytes=len(reply)-3, record_format_established=False)


def negative(reply, sid):
    if len(reply) != 3 or reply[1] != sid:
        return result("UNMATCHED_NEGATIVE")
    return result("PENDING_CANDIDATE" if reply[2] == 0x78 else "NEGATIVE_CANDIDATE",
                  nrc=reply[2])


def inspect_severity(count_tx, count_rx, list_tx, list_rx, *, associated=False):
    """One declared peer/route and same filter, from a private recording.
    Association, timing, transport integrity and stability are caller prerequisites.
    """
    if associated is not True:
        return result("UNASSOCIATED")
    if not all(pdu(x) for x in (count_tx, count_rx, list_tx, list_rx)):
        return result("INVALID_PDU")
    if len(count_tx) != 4 or count_tx[:2] != b"\x19\x07" or len(list_tx) != 4 or list_tx[:2] != b"\x19\x08":
        return result("UNSUPPORTED_REQUEST")
    if count_tx[2:] != list_tx[2:]:
        return result("FILTER_MISMATCH")
    if count_rx[0] == 0x7F or list_rx[0] == 0x7F:
        return result("COUNT_OR_LIST_NEGATIVE", count_negative=count_rx[0] == 0x7F,
                      list_negative=list_rx[0] == 0x7F)
    if len(count_rx) != 6 or count_rx[:2] != b"\x59\x07":
        return result("INVALID_COUNT")
    if count_rx[3] != 3:
        return result("OTHER_DTC_FORMAT", format_identifier=count_rx[3])
    if len(list_rx) < 3 or list_rx[:2] != b"\x59\x08" or (len(list_rx)-3) % 6:
        return result("INVALID_LIST")
    availability = count_rx[2]
    if list_rx[2] != availability:
        return result("AVAILABILITY_MISMATCH")
    count = int.from_bytes(count_rx[4:], "big")
    if count != (len(list_rx)-3)//6:
        return result("COUNT_MISMATCH", declared_count=count, observed_count=(len(list_rx)-3)//6)
    records, seen = [], set()
    for i in range(3, len(list_rx), 6):
        severity, unit = list_rx[i:i+2]
        code = list_rx[i+2:i+5].hex().upper()
        status = list_rx[i+5]
        if (unit, code) in seen:
            return result("DUPLICATE_RECORD")
        seen.add((unit, code))
        records.append(dict(functional_unit=unit, unit_label=UNITS.get(unit, "UNMAPPED"),
                            dtc=code, failure_type=list_rx[i+4], severity=severity,
                            status=status, supported_status=status & availability))
    return result("FILTERED_LIST_CANDIDATE" if count else "FILTERED_ZERO_CANDIDATE",
                  format_identifier=3, availability=availability, count=count, records=records)
