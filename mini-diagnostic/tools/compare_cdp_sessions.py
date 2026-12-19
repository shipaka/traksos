"""Offline only. Run with the directory of original USBPcap, support logs and HD/systems.csv."""
import csv
import re
import struct
import sys
import zipfile
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path


def frames(path, devices):
    buffers = {}
    with path.open('rb') as f:
        header = f.read(24)
        if header[:4] != bytes.fromhex('d4c3b2a1') or header[20:] != struct.pack('<I', 249):
            raise ValueError('Expected USBPcap')
        frame = 0
        while raw := f.read(16):
            frame += 1
            sec, us, n, original = struct.unpack('<4I', raw)
            if not 27 <= n == original <= 16777216:
                raise ValueError(frame)
            data = f.read(n)
            off = int.from_bytes(data[:2], 'little')
            if len(data) != n or not 27 <= off <= n:
                raise ValueError(frame)
            bus, dev, ep, kind = struct.unpack_from('<HHBB', data, 17)
            if bus != 1 or dev not in devices or kind != 3 or ep not in (2, 129):
                continue
            body = data[off:]
            if ep == 129:
                body = b''.join(body[i+2:i+64] for i in range(0, len(body), 64))
            if not body:
                continue
            start, buf = buffers.pop((dev, ep), (frame, b''))
            buf += body
            if len(buf) > 65536:
                raise ValueError('Unterminated line')
            while b'\r' in buf:
                line, buf = buf.split(b'\r', 1)
                yield dev, ep, start, sec + us / 1e6, line.decode('ascii')
                start = frame
            if buf:
                buffers[dev, ep] = start, buf
    if buffers:
        raise ValueError('Incomplete line')


def payload(tokens):
    fmt, target, tester, *body = (int(t, 16) for t in tokens)
    size = fmt & 63 or body.pop(0)
    if fmt >> 6 != 2 or not size or len(body) != size:
        raise ValueError('Layout mismatch')
    return target, tester, body


def usb(root):
    counts, switches, stamps, known = Counter(), Counter(), Counter(), {}
    for file, devices in [('actros.pcap', {9, 14}), ('b.pcap', {5})]:
        pending, setup = {}, {}
        for dev, ep, frame, time, line in frames(root / file, devices):
            if ep == 2:
                previous = setup.pop(dev, None)
                if previous and re.fullmatch(r'\*608_87_[0-9A-F]{2}_F2_21_03(?:_FF){5}', line):
                    addr, first, elapsed, ack = previous
                    if addr == int(line.split('_')[2], 16):
                        print(file, first, '%02X' % addr, 'setup_ms', round(1000*elapsed),
                              'gap_ms', round(1000*(time-ack)), 'read_frame', frame)
                if dev in pending:
                    raise ValueError('Overlapping requests')
                pending[dev] = frame, time, line
                continue
            if dev not in pending:
                counts['secondary', line == '*!'] += 1
                continue
            k, t, tx = pending.pop(dev)
            if not 0 <= time-t <= 10:
                raise ValueError(k)
            family, *fields = tx.split('_')
            if not fields:
                continue
            skip = {'*644': 1, '*64B': 1, '*609': 2}.get(family, 0)
            if family == '*608' and fields[0] == '08':
                skip = 1
            addr, tester, body = payload(fields[skip:])
            sid = body[0]
            key = file, dev, addr
            if family in ('*644', '*64B', '*607'):
                if family != '*607' and line == '*2':
                    setup[dev] = addr, k, time-t, time
                switches[family, fields[0], '%02X' % addr, '%02X' % tester, line] += 1
                known.pop(key, None)
                continue
            if line == '*!':
                print(file, k, 'negative')
                counts['negative', sid] += 1
                continue
            if not re.fullmatch(r'\*\d+(?: \d+)*', line):
                raise ValueError(frame)
            rx = bytes(map(int, line[1:].split()))
            if family == '*609':
                width = {'114': 4, '115': 5}[fields[0]]
                if rx[0] != len(rx) or rx[1] != sid+64 or (len(rx)-2) % width:
                    raise ValueError(k)
                counts['A1', width] += 1
                continue
            if rx[0] != sid + 64:
                counts['other', sid, rx[0]] += 1
                continue
            if body[:2] == [0x21, 3] and rx[1:2] != b'\x03':
                raise ValueError(k)
            counts['positive', '%02X' % sid] += 1
            if sid == 0x14:
                known.pop(key, None)
                print(file, k, '%02X' % addr, '14/54', datetime.fromtimestamp(t, timezone.utc).time())
            if sid == 0x18:
                if len(rx) != 2 + 3*rx[1]:
                    raise ValueError(k)
                known[key] = {rx[i:i+2]: rx[i+2] for i in range(2, len(rx), 3)}
                if len(known[key]) != rx[1]:
                    raise ValueError(k)
            if sid == 0x17:
                if len(rx) != 11 or rx[1] != 1 or rx[2:4] != bytes(body[1:]) or known[key][rx[2:4]] != rx[4]:
                    raise ValueError(k)
                s, x, y, month, day, hour, minute = rx[4:]
                if day % 4:
                    raise ValueError(k)
                stamp = datetime(2000, month, day//4, hour, minute).strftime('%d.%m %H:%M')
                stamps[stamp] += 1
                counts['bits', bool(s & 64) == (x == 0), s >> 7 == y >> 7] += 1
        if pending:
            raise ValueError('Missing reply')
    print(switches, counts, stamps, sep='\n')


def spp(root):
    sessions, pairs = {}, Counter()
    for path in sorted(root.glob('TrakSOS-*')):
        if path.suffix == '.zip':
            with zipfile.ZipFile(path) as archive:
                if 'autocom.txt' not in archive.namelist():
                    continue
                if archive.getinfo('autocom.txt').file_size > 32*1024*1024:
                    raise ValueError('Oversize journal')
                data = archive.read('autocom.txt').decode()
        elif path.suffix == '.txt':
            data = path.read_text(encoding='utf-8')
        else:
            continue
        for session in data.split('--- SESSION ')[1:]:
            records = re.findall(r'^\d+ (TX_ATTEMPT|RX) ([A-F0-9 ]+)$', session, re.M)
            name = session.split()[0]
            if sessions.setdefault(name, records) != records:
                raise ValueError('Conflicting journal copies')
    for records in sessions.values():
        command = None
        for direction, data in records:
            line = bytes.fromhex(data)
            if not line.endswith(b'\r') or (direction == 'TX_ATTEMPT') != (command is None):
                raise ValueError('Unexpected packet order')
            if command is None:
                command = line[:-1]
            else:
                pairs[command, line[:-1]] += 1
                command = None
        if command is not None:
            raise ValueError('Missing response')
    print(len(sessions), pairs)


def catalogue(path):
    counts = Counter()
    with path.open(encoding='utf-8-sig') as f:
        for row in csv.DictReader(f, delimiter=';'):
            if row['group'] != 'HD':
                continue
            fields = row['init'].split('_')
            if fields[:2] == ['4B', '03']:
                addr, tester, body = payload(fields[2:])
                counts['4B03', '%02X' % tester, '%02X' % body[0], row['systemId'] == '%02X' % addr] += 1
            else:
                counts['other'] += 1
    print(counts)


if __name__ == '__main__':
    folder = Path(sys.argv[1])
    usb(folder)
    spp(folder)
    catalogue(Path(sys.argv[2]))
