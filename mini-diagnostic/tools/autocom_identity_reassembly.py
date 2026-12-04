"""Offline reassembly of one pre-isolated legacy identity transfer.
No commands, capture authenticity, physical routing or automatic ECU selection.
"""
from autocom_legacy_identity import j1939, printable, result

def j1587_sections(frames):
    if not isinstance(frames, (list, tuple)) or not 2 <= len(frames) <= 16:
        return result("SECTION_COUNT")
    data = bytearray()
    for i, frame in enumerate(frames):
        if not isinstance(frame, bytes) or not 7 <= len(frame) <= 21:
            return result("INVALID_FRAME")
        if sum(frame) % 256:
            return result("CHECKSUM_ERROR")
        mid, pid, n, target, section = frame[:5]
        if mid < 128 or pid != 192 or target not in (234,243) or n != len(frame)-4:
            return result("UNSUPPORTED_LAYOUT")
        if section >> 4 != len(frames)-1 or section & 15 != i:
            return result("SECTION_ORDER")
        if i == 0:
            sender, selected, total = mid, target, frame[5]
            if not 18 <= total <= 239 or len(frame) < 8:
                return result("TOTAL_LENGTH")
            chunk = frame[6:-1]
        else:
            if (mid,target) != (sender,selected):
                return result("MIXED_TRANSFER")
            chunk = frame[5:-1]
        if not 1 <= len(chunk) <= (14 if i == 0 else 15):
            return result("SECTION_LENGTH")
        data.extend(chunk)
        if len(data) > total:
            return result("TOTAL_LENGTH")
    if len(data) != total:
        return result("TOTAL_LENGTH")
    if selected == 234:
        fields = bytes(data).split(b"*")
        if not printable(data) or any(not f for f in fields):
            return result("UNSUPPORTED_SOFTWARE_LAYOUT")
        return result("SOFTWARE_CANDIDATE", sections=len(frames), bytes_count=total, fields=len(fields))
    fields = bytes(data[1:]).split(b"*")
    if data[0] < 128 or not printable(data[1:]) or len(fields)!=3 or len(fields[0]) not in (0,5):
        return result("UNSUPPORTED_COMPONENT_LAYOUT")
    return result("COMPONENT_CANDIDATE", sections=len(frames), bytes_count=total,
                  described_mid_differs=data[0]!=sender, make_present=bool(fields[0].strip()),
                  model_present=bool(fields[1]), serial_present=bool(fields[2]))

def j1939_bam(frames):
    """One selected global BAM announcement followed by all its extended data frames.
    Caller must independently establish boundaries, frame types, timing and source.
    """
    if not isinstance(frames,(list,tuple)) or not 3 <= len(frames) <= 256:
        return result("PACKET_COUNT")
    for item in frames:
        if not isinstance(item,(list,tuple)) or len(item)!=2:
            return result("INVALID_FRAME")
        ident, payload = item
        if type(ident) is not int or not 0 <= ident <= 0x1FFFFFFF or not isinstance(payload,bytes) or len(payload)!=8:
            return result("INVALID_FRAME")
    ident, header = frames[0]
    source = ident & 255
    if ident & 0x03FFFF00 != 0x00ECFF00 or source > 253 or header[0]!=32 or header[4]!=255:
        return result("UNSUPPORTED_ANNOUNCEMENT")
    size=int.from_bytes(header[1:3],"little")
    pgn=int.from_bytes(header[5:8],"little")
    count=header[3]
    if pgn not in (64965,65242,65259):
        return result("UNSUPPORTED_PGN")
    if not 9 <= size <= 1785 or count != (size+6)//7 or count != len(frames)-1:
        return result("PACKET_COUNT_OR_LENGTH")
    data=bytearray()
    for seq,(ident,payload) in enumerate(frames[1:],1):
        if ident & 0x03FFFFFF != 0x00EBFF00 | source:
            return result("MIXED_TRANSFER")
        if payload[0]!=seq:
            return result("PACKET_ORDER")
        data.extend(payload[1:])
    if any(x!=255 for x in data[size:]):
        return result("INVALID_PADDING")
    out=j1939(pgn,source,bytes(data[:size]))
    return dict(out, packets=count, bytes_count=size)
