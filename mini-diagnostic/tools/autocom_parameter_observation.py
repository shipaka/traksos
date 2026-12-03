"""Independent offline parser for the candidate CDP+ *97 parameter reply.
No hardware access, DTC interpretation, automatic radix inference or transmit.
A caller must establish the profile and numeric encodings independently.
"""
from dataclasses import dataclass
import re

@dataclass(frozen=True)
class ParameterObservation:
    status: str
    payload: bytes = b""

def parse_parameter_reply(frame, expected_index, index_base=None, byte_base=None):
    """Complete CR-terminated ASCII reply, with exact request correlation.
    Accepted payload remains unverified vehicle data, not a decoded parameter.
    """
    if not isinstance(frame, bytes) or not 1 <= len(frame) <= 1024:
        return ParameterObservation("INVALID_FRAME")
    if type(expected_index) is not int or not 0 <= expected_index <= 255:
        return ParameterObservation("INVALID_EXPECTED_INDEX")
    if not frame.endswith(b"\r") or b"\r" in frame[:-1]:
        return ParameterObservation("INCOMPLETE_OR_MULTIPLE")
    try:
        text = frame[:-1].decode("ascii")
    except UnicodeDecodeError:
        return ParameterObservation("INVALID_FRAME")
    if not re.fullmatch(r"\*[ -~]+", text):
        return ParameterObservation("INVALID_FRAME")
    parts = text.split(" ")
    if parts[0] != "*97":
        return ParameterObservation("UNEXPECTED_PREFIX")
    if len(parts) < 3 or len(parts) > 258 or any(not part for part in parts):
        return ParameterObservation("INVALID_FIELDS")
    if index_base not in (10, 16) or byte_base not in (10, 16):
        return ParameterObservation("ENCODING_UNESTABLISHED")
    def token(value, base):
        pattern = r"[0-9]{1,3}" if base == 10 else r"[0-9A-Fa-f]{1,2}"
        if not re.fullmatch(pattern, value):
            raise ValueError()
        result = int(value, base)
        if not 0 <= result <= 255:
            raise ValueError()
        return result
    try:
        observed = token(parts[1], index_base)
        payload = bytes(token(value, byte_base) for value in parts[2:])
    except ValueError:
        return ParameterObservation("INVALID_FIELDS")
    if observed != expected_index:
        return ParameterObservation("INDEX_MISMATCH")
    return ParameterObservation("OBSERVED_UNVERIFIED_PAYLOAD", payload)
