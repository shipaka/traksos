"""Offline counts for a classic USBPcap file, full FTDI transfers as in #447.

Run python3 mini_usb_channel_audit.py capture.pcap [more.pcap ...].
No device access. An opened adapter is not proof of an ECU reply or pin pair.
Only complete single-command CR transfers are counted. No device IDs in output.
"""
from collections import Counter
import json
import re
import struct
import sys

PREP = b"*203 *20A *200 *201 *60b *60bc *203 *200 *201 *60b *60bc".split()
OPEN = re.compile(rb"^\*(66A|66B|66C|65B|644|64B)_([A-F0-9]{1,2})_")
SPEED = {b"125", b"250", b"500", b"1000"}


def transfers(stream):
    header = stream.read(24)
    if len(header) != 24 or header[:4] not in (b"\xd4\xc3\xb2\xa1", b"\x4d\x3c\xb2\xa1") or int.from_bytes(header[20:], "little") != 249:
        raise ValueError("Expected little-endian classic PCAP USBPcap (249)")
    while block := stream.read(16):
        if len(block) != 16:
            raise ValueError("Short record")
        size, original = struct.unpack_from("<II", block, 8)
        if size != original or not 27 <= size <= 16777216:
            raise ValueError("Truncated or oversized packet")
        p = stream.read(size)
        if len(p) != size:
            raise ValueError("Short packet")
        h = int.from_bytes(p[:2], "little")
        if not 27 <= h <= size:
            raise ValueError("Invalid USB header")
        if p[22] != 3 or h == size:
            continue
        endpoint = p[21]
        data = p[h:]
        if endpoint & 128:
            data = b"".join(data[i+2:i+64] for i in range(0, len(data), 64))
        if data:
            yield p[17:21], bool(endpoint & 128), data


def audit(stream):
    state = {}
    counts = Counter()
    for device, incoming, data in transfers(stream):
        if device not in state and (incoming or not data.startswith(b"*")):
            continue
        if device not in state:
            state[device] = [[], None, None, bytearray()]
        history, route, previous, rx = state[device]
        if incoming:
            if route and previous and len(rx) < 65536:
                rx.extend(data)
                if b"\r" in rx:
                    reply = bytes(rx).split(b"\r", 1)[0]
                    if previous == b"*608_1A_80" and reply == b"*! 0x02":
                        counts[route + " identity error 02"] += 1
                    if route.startswith("66A/") and previous == b"*608_17_FF_FF" and re.fullmatch(rb"\*87 [0-9 ]+", reply):
                        nums = [int(x) for x in reply.split()[1:] if len(x) <= 3]
                        if nums and len(nums) == len(reply.split())-1 == 1+10*nums[0] and max(nums) <= 255:
                            counts[route + " S6 list frame"] += 1
                    if route.startswith("66C/") and previous.startswith(b"*606_1_A1_") and reply.startswith(b"*225 254 "):
                        counts[route + " Knorr record prefix"] += 1
                    state[device][2] = None
            continue
        rx.clear()
        if not re.fullmatch(rb"\*[^\r\n]+\r", data):
            state[device] = [[], None, None, bytearray()]
            counts["unsupported TX transfers"] += 1
            continue
        cmd = data[:-1]
        history.append(cmd)
        del history[:-len(PREP)]
        if history == PREP:
            counts["common preparation"] += 1
        if cmd.startswith((b"*607", b"*66", b"*65", b"*64", b"*63", b"*20A")):
            route = None
        match = OPEN.match(cmd)
        if match:
            family, selector = match.groups()
            speed = cmd.split(b"_")[2]
            route = (family + b"/" + selector).decode()
            if family in (b"66A", b"66B", b"66C", b"65B") and speed in SPEED:
                route += "/" + speed.decode()
            counts[route + " open TX"] += 1
        state[device][1:3] = [route, cmd]
    return counts


if __name__ == "__main__":
    for number, path in enumerate(sys.argv[1:], 1):
        with open(path, "rb") as stream:
            print(json.dumps({"input": number, "counts": audit(stream)}, sort_keys=True))
