"""Offline ISO11992-4:2023 mixed-address capture candidate review.

One preselected, classical extended CAN data-frame sequence. No live I/O.
"""
def review(frames, expected_id, expected_ae, max_gap_ms):
    def result(state, **extra):
        return dict(state=state, **extra, route_verified=False,
                    ecu_read_verified=False, live_read_allowed=False)
    if type(expected_id) is not int or expected_id & 0x1FFF0000 != 0x1CCE0000 or not 0 <= expected_id <= 0x1FFFFFFF:
        return result("UNSUPPORTED_PHYSICAL_ID")
    if type(expected_ae) is not int or not 0 <= expected_ae <= 255:
        return result("INVALID_AE")
    if type(max_gap_ms) is not int or not 1 <= max_gap_ms <= 10000:
        return result("INVALID_GAP_POLICY")
    if not isinstance(frames, (list, tuple)) or not 1 <= len(frames) <= 43:
        return result("FRAME_COUNT")
    previous = -1
    for frame in frames:
        if not isinstance(frame, (list, tuple)) or len(frame) != 4:
            return result("INVALID_FRAME")
        now, ident, extended, data = frame
        if type(now) is not int or not 0 <= now <= 10**12 or now < previous or (previous >= 0 and now-previous > max_gap_ms):
            return result("TIME_OR_GAP")
        previous = now
        if extended is not True or type(ident) is not int or ident != expected_id:
            return result("ADDRESS_MISMATCH")
        if not isinstance(data, bytes) or not 2 <= len(data) <= 8:
            return result("INVALID_FRAME")
        if data[0] != expected_ae:
            return result("AE_MISMATCH")
    first = frames[0][3]
    kind = first[1] >> 4
    if kind == 0:
        n = first[1] & 15
        if len(frames) != 1 or not 1 <= n <= 6 or len(first) < n+2:
            return result("INVALID_SINGLE_FRAME")
        payload = first[2:2+n]
    elif kind == 1:
        if len(first) != 8:
            return result("INVALID_FIRST_FRAME")
        n = ((first[1] & 15) << 8) | first[2]
        if not 7 <= n <= 255:
            return result("UNSUPPORTED_LENGTH")
        buf = bytearray(first[3:])
        seq = 1
        for frame in frames[1:]:
            data = frame[3]
            need = min(6, n-len(buf))
            if need <= 0:
                return result("EXTRA_FRAME")
            if data[1] != 0x20 | seq or len(data) < need+2:
                return result("SEQUENCE_OR_LENGTH")
            buf.extend(data[2:2+need])
            seq = (seq+1) & 15
        if len(buf) != n:
            return result("INCOMPLETE")
        payload = bytes(buf)
    else:
        return result("UNSUPPORTED_FRAME_TYPE")
    # Only application SID and byte count leave the tool; no identity bytes.
    return result("PDU_CANDIDATE", pdu_bytes=len(payload), sid=payload[0],
                  address_extension=expected_ae, padding_verified=False,
                  flow_control_verified=False)
