#!/usr/bin/env python3
"""Read-only evidence inventory of clear catalog names and USB text exports.

Searches literal ASCII/UTF-16LE names in supplied files, without attempting
format recovery. A hit is not a decoded table, profile association, or command.
USB copies are matched to original frame metadata and displayed VCI payloads.
No raw catalog or packet content is written or transmitted.
"""
import argparse
from collections import Counter
from decimal import Decimal
import hashlib
import json
import mmap
from pathlib import Path
import re
import struct
from autocom_clear_profile_matrix import read_csv, scan_text

MAX_DB = 512 * 1024 * 1024
MAX_TEXT = 64 * 1024 * 1024
MAX_PCAP = 256 * 1024 * 1024
MAX_FRAMES = 500000
MARKERS = ('e_cmds','r_cmds','e_hash','r_hash','EraseDtcLine','ClearDtc',
           'EraseDtc','ProtocolData','GetOBDProtocolData','QuickScanSystemId',
           'ProtocolSource','GetEncryptedProtocol')
WORD = frozenset('abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789_-')
DEVICES = {9, 14}  # original Actros(2) reference capture, not tool discovery
SUMMARY = re.compile(r'^\s*(\d+)\s+(\d+\.\d+)\s+(\S+)\s+(\S+)\s+(\S+)\s+(\d+)\s+([^\n]+)$', re.M)
FRAME = re.compile(r'^Frame (\d+): (\d+) bytes on wire \(\d+ bits\), (\d+) bytes captured', re.M)
EPOCH = re.compile(r'^    Epoch Time: (\d+\.\d+) seconds$', re.M)
HEX = re.compile(r'^\s*Leftover Capture Data: ([0-9a-fA-F]+)\s*$', re.M)


def encoded_names(data, names, encoding):
    width = 1 if encoding == 'ascii' else 2
    by_bytes = {x.encode(encoding): x for x in names}
    lengths = sorted({len(x) for x in by_bytes}, reverse=True)
    prefixes = {x[:3].encode(encoding) for x in names}
    literal, exact = set(), set()
    for prefix in prefixes:
        pos = 0
        while (i := data.find(prefix, pos)) >= 0:
            pos = i + len(prefix)
            for size in lengths:
                match = by_bytes.get(data[i:i+size])
                if match is None:
                    continue
                literal.add(match)
                before = data[max(0, i-width):i].decode(encoding, errors='ignore')
                after = data[i+size:i+size+width].decode(encoding, errors='ignore')
                if before not in WORD and after not in WORD:
                    exact.add(match)
                # Continue: an actual name may itself be a prefix of another.
    return literal, exact


def inspect_db(path, rows):
    if not 0 < path.stat().st_size <= MAX_DB:
        raise ValueError('Database size limit')
    names = {r['prot'] for r in rows}
    if len(names) > 20000 or any(not re.fullmatch(r'[A-Za-z0-9_-]{3,100}', n) for n in names):
        raise ValueError('Unexpected profile name schema')
    results = {}
    with path.open('rb') as f, mmap.mmap(f.fileno(), 0, access=mmap.ACCESS_READ) as data:
        for encoding in ('ascii','utf-16le'):
            literal, exact = encoded_names(data, names, encoding)
            results[encoding] = {
                'literal_name_hits': len(literal), 'bounded_name_hits': len(exact),
                'source_rows_with_literal_name': sum(r['prot'] in literal for r in rows),
                'markers': [x for x in MARKERS if data.find(x.encode(encoding)) >= 0],
            }
        digest = hashlib.sha256(data).hexdigest()
    return {'file': path.name, 'bytes': path.stat().st_size, 'sha256': digest,
            'search': results, 'table_decoded': False, 'clear_rows_extracted': 0}


def read_pcap(path):
    if not 24 <= path.stat().st_size <= MAX_PCAP:
        raise ValueError('Capture size limit')
    records = []
    with path.open('rb') as f:
        header = f.read(24)
        if header[:4] != bytes.fromhex('d4c3b2a1') or header[20:] != struct.pack('<I', 249):
            raise ValueError('Expected USBPcap')
        while h := f.read(16):
            if len(h) != 16 or len(records) >= MAX_FRAMES:
                raise ValueError('Invalid capture frame header/count')
            sec, us, n, original = struct.unpack('<4I', h)
            if us >= 1000000 or not 27 <= n == original <= 16777216:
                raise ValueError('Invalid capture frame metadata')
            b = f.read(n)
            if len(b) != n:
                raise ValueError('Truncated capture')
            off = int.from_bytes(b[:2], 'little')
            if not 27 <= off <= n:
                raise ValueError('Invalid USBPcap header size')
            bus, dev, ep, kind = struct.unpack_from('<HHBB', b, 17)
            vci = bus == 1 and dev in DEVICES and kind == 3 and ep in (2, 129)
            body = b[off:] if vci else None
            records.append((sec*1000000+us, n, bus, dev, ep, body))
    if not records:
        raise ValueError('Capture empty')
    return records


def compare_text(path, records):
    if not 0 < path.stat().st_size <= MAX_TEXT:
        raise ValueError('Text size limit')
    text = path.read_text(encoding='utf-8-sig')
    counts = Counter(); seen = set(); previous = 0
    summaries = list(SUMMARY.finditer(text))
    if not summaries or len(summaries) > MAX_FRAMES:
        raise ValueError('Missing/bad frame summaries')
    for i, summary in enumerate(summaries):
        frame = int(summary[1]); counts['frames'] += 1
        block = text[summary.end():summaries[i+1].start() if i+1<len(summaries) else len(text)]
        hdr = FRAME.search(block)
        if (not hdr or frame <= previous or not 1 <= frame <= len(records)
                or int(hdr[1]) != frame):
            counts['frame_identity_mismatch'] += 1
            continue
        previous = frame; seen.add(frame)
        stamp, length, bus, dev, ep, payload = records[frame-1]
        if (int(summary[6]) != length or int(hdr[2]) != length or int(hdr[3]) != length
                or abs(Decimal(summary[2])*1000000-(stamp-records[0][0])) > 1):
            counts['frame_metadata_mismatch'] += 1
            continue
        epoch = EPOCH.search(block)
        if epoch:
            if Decimal(epoch[1])*1000000 != stamp:
                counts['epoch_mismatch'] += 1
                continue
            counts['epoch_matches'] += 1
        counts['metadata_matches'] += 1
        if payload is None or not payload:
            continue
        counts['vci_payload_frames'] += 1
        # Wireshark USB labels use endpoint number, not the direction bit.
        address = f'{bus}.{dev}.{ep&0x7f}'
        src, dst = ('host', address) if ep == 2 else (address, 'host')
        if (summary[3],summary[4]) != (src,dst) or summary[5] != 'USB':
            counts['vci_direction_mismatch'] += 1
            continue
        fields = HEX.findall(block)
        if not fields:
            counts['vci_payload_not_displayed'] += 1
            continue
        try:
            same = len(fields) == 1 and bytes.fromhex(fields[0]) == payload
        except ValueError:
            same = False
        counts['vci_payload_matches' if same else 'vci_payload_mismatch'] += 1
    bad = sum(n for k,n in counts.items() if k.endswith('_mismatch'))
    metadata_match=not bad and counts['metadata_matches']==counts['frames']
    payload_match=metadata_match and counts['vci_payload_matches']>0
    return {'file':path.name, 'first':min(seen) if seen else None,
            'last':max(seen) if seen else None, 'counts':dict(counts),
            'metadata_subset_matches':metadata_match, 'displayed_vci_subset_matches':payload_match,
            'independent_capture_evidence':False if metadata_match else None}


def main():
    p=argparse.ArgumentParser(description=__doc__)
    p.add_argument('--scan-zip',type=Path,required=True)
    p.add_argument('--db',type=Path,nargs='+',required=True)
    p.add_argument('--pcap',type=Path,required=True)
    p.add_argument('--text',type=Path,nargs='+',required=True)
    a=p.parse_args()
    if len(a.db)>20 or len(a.text)>20:raise ValueError('Input count limit')
    rows=read_csv(scan_text(a.scan_zip),('prot','row','section'))
    capture=read_pcap(a.pcap)
    print(json.dumps({'databases':[inspect_db(f,rows) for f in a.db],
          'original_frames':len(capture),'text_exports':[compare_text(f,capture) for f in a.text],
          'live_authorization':False},ensure_ascii=False,indent=2))


if __name__=='__main__':
    main()
