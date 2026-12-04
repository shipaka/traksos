"""Strict offline J1939 BAM assembly, isolated by bus and source.

SAE J1939-21 reference:
https://canlogger.csselectronics.com/tools-docs/decoders_txt/transportprotocol/j1939tp.html
Only broadcast BAM; RTS/CTS, ETP, CAN FD and active requests are not implemented.
Timestamps must be capture monotonic seconds per bus; gaps invalidate sessions.
"""
from dataclasses import dataclass, field
import math
from kamaz_j1939_dtc import decode_dm_payload

TP_CM, TP_DT = 0xEC00, 0xEB00


@dataclass
class Session:
    pgn: int
    length: int
    count: int
    start: float
    last: float
    payload: bytearray = field(default_factory=bytearray)
    next_sequence: int = 1


class BamAssembler:
    def __init__(self, gap_seconds=0.75, max_sessions=256):
        if not math.isfinite(gap_seconds) or gap_seconds <= 0 or not 1 <= max_sessions <= 1024:
            raise ValueError("invalid limits")
        self.gap_seconds = gap_seconds
        self.max_sessions = max_sessions
        self.sessions = {}
        self.last = {}

    def _expire(self, bus, timestamp):
        events = []
        for key, session in list(self.sessions.items()):
            if key[0] == bus and timestamp - session.last > self.gap_seconds:
                del self.sessions[key]
                events.append(self._event(key, "timeout", session))
        return events

    @staticmethod
    def _event(key, state, session=None, **extra):
        result = dict(bus=key[0], source=key[1], transport_state=state,
                      complete=False, evidence="reference_only", **extra)
        if session is not None:
            result.update(pgn=session.pgn, declared_length=session.length,
                          packets_received=session.next_sequence-1,
                          partial_payload=session.payload.hex())
        return result

    def feed(self, can_id, data, *, bus, timestamp, extended):
        if not isinstance(bus, str) or not bus or len(bus) > 128:
            raise ValueError("explicit capture bus required")
        if type(timestamp) not in (float, int) or not math.isfinite(timestamp) or timestamp < 0:
            raise ValueError("invalid capture timestamp")
        if extended is not True or type(can_id) is not int or not 0 <= can_id <= 0x1FFFFFFF:
            raise ValueError("invalid extended CAN identifier")
        if not isinstance(data, bytes) or len(data) != 8:
            raise ValueError("invalid classical CAN payload")
        previous = self.last.get(bus)
        if previous is None and len(self.last) >= 64:
            raise ValueError("too many capture buses")
        if previous is not None and timestamp < previous:
            events = []
            for key, session in list(self.sessions.items()):
                if key[0] == bus:
                    del self.sessions[key]
                    events.append(self._event(key, "time_reversal", session))
            # Do not consume reordered frames.
            return events + [dict(bus=bus, transport_state="invalid_timestamp", complete=False)]
        self.last[bus] = timestamp
        events = self._expire(bus, timestamp)
        if can_id & 0x02000000:
            return events
        pf = (can_id >> 16) & 255
        pgn = (can_id >> 8) & 0x3FFFF
        if pf < 240:
            pgn &= 0x3FF00
        destination = (can_id >> 8) & 255
        source = can_id & 255
        if pgn not in (TP_CM, TP_DT) or destination != 255 or source >= 254:
            return events
        key = (bus, source)
        if pgn == TP_CM:
            old = self.sessions.pop(key, None)
            if old:
                events.append(self._event(key, "superseded", old))
            if data[0] != 0x20:
                return events
            size = int.from_bytes(data[1:3], "little")
            count = data[3]
            target = int.from_bytes(data[5:8], "little")
            if not (9 <= size <= 1785 and count == (size+6)//7 and data[4] == 255
                    and 0 <= target <= 0x1FFFF
                    and (((target >> 8)&255) >= 240 or target & 255 == 0)):
                return events + [self._event(key, "invalid_announcement", raw=data.hex())]
            if len(self.sessions) >= self.max_sessions:
                return events + [self._event(key, "capacity_exceeded")]
            self.sessions[key] = Session(target, size, count, timestamp, timestamp)
            return events
        session = self.sessions.get(key)
        if session is None:
            return events + [self._event(key, "orphan_packet", raw=data.hex())]
        if data[0] != session.next_sequence:
            del self.sessions[key]
            return events + [self._event(key, "sequence_error", session,
                                        observed_sequence=data[0])]
        session.payload.extend(data[1:])
        session.last = timestamp
        session.next_sequence += 1
        if data[0] != session.count:
            return events
        del self.sessions[key]
        body = bytes(session.payload[:session.length])
        padding = session.payload[session.length:]
        if any(b != 255 for b in padding):
            return events + [self._event(key, "invalid_padding", session)]
        result = dict(bus=bus, source=source, pgn=session.pgn, destination=255,
                      start_timestamp=session.start, end_timestamp=timestamp,
                      complete=True, transport_state="assembled", raw=body.hex(),
                      evidence="reference_only")
        if session.pgn in (65226, 65227):
            try:
                result.update(decode_dm_payload(session.pgn, body))
            except ValueError as exc:
                result.update(complete=False, transport_state="invalid_diagnostic_payload",
                              error=str(exc))
        return events + [result]

    def finish(self):
        events = [self._event(key, "incomplete_at_eof", session)
                  for key, session in self.sessions.items()]
        self.sessions.clear()
        return events
