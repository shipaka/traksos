"""Read-only CDP evidence. Python 3.10+. Input: USBPcap classic LE (FTDI),
or paired CSV msk;request;response [;session;source], or ZIP with obd.csv.
No vehicle I/O. Only complete single-slot *01 responses. No VIN output.
"""
import csv
import io
import json
import re
import struct
import sys
import zipfile
from pathlib import Path

# North American N-Series bulletin anchors, not verified Mode 09 IDs.
# Never infer a firmware range by ordering numbers. No automatic ECU selection.
BULLETINS = {
    'SB14-L-002A': 'https://static.nhtsa.gov/odi/tsbs/2014/SB-10056916-8382.pdf',
    'SB16-L-001': 'https://static.nhtsa.gov/odi/tsbs/2016/SB-10081141-0335.pdf',
    'SB18-L-002C': 'https://static.nhtsa.gov/odi/tsbs/2024/MC-11001117-0001.pdf',
}


def anchors():
    rows = {}
    def add(number, year, unit, engine, gearbox, bulletin):
        rows[str(number)] = dict(year=year, unit=unit, engine=engine,
                                transmission=gearbox, bulletin=bulletin,
                                source=BULLETINS[bulletin])
    for year, manual, auto, small in (
        (2011, 21, 22, 23), (2012, 24, 25, 26), (2013, 27, 28, 30),
        (2014, None, 29, 32), (2015, None, 31, None)):
        for end, engine, trans in ((manual,'4HK1','MT'), (auto,'4HK1','AT'), (small,'4JJ1','AT')):
            if end is not None:
                add(98276600 + end, year, 'DCU', engine, trans, 'SB14-L-002A')
    for year in range(2016, 2020):
        add(97536098 + year - 2016, year, 'DCU', '4HK1', 'AT', 'SB18-L-002C')
    for year, number in ((2016,98357584), (2017,98357581)):
        add(number, year, 'ECM', '4HK1', 'AT', 'SB16-L-001')
    return rows


def require(ok):
    if not ok:
        raise ValueError('invalid record')


def decode(tx, rx):
    """No guessing addresses, no parsing raw CAN/ISO-TP as a CDP answer."""
    if tx == '*608 02 09 02':
        return 'excluded', None
    if not re.fullmatch(r'\*608 (?:01 (?:03|07|0A)|02 (?:01 (?:00|01|0C|1C|20|40|41|4D)|09 (?:00|04|06|0A)))', tx):
        return 'other', None
    req = bytes.fromhex(tx[5:])
    if rx in ('*FF','*255','*No respons',''):
        return 'unavailable', req[1:].hex().upper()
    require(len(rx) <= 1540 and re.fullmatch(r'\*01(?: [0-9A-Fa-f]{2})+',rx))
    data = bytes.fromhex(rx[1:])
    require(data[1] == req[1] + 64)
    if req[0] == 1:
        require(len(data) >= 3 and len(data) == 3 + 2 * data[2])
        result = []
        for hi, lo in zip(data[3::2], data[4::2]):
            require(hi or lo)
            result.append('PCBU'[hi >> 6] + f'{hi & 63:02X}{lo:02X}')
        return {3:'stored',7:'pending',10:'permanent'}[req[1]], result
    pid = req[2]
    require(len(data) >= 3 and data[2] == pid)
    value = data[3:]
    if pid in (0,32,64):
        require(len(value)==4)
        return f'mask_{req[1]:02X}_{pid:02X}', [
            f'{pid+i+1:02X}' for i in range(32) if value[i//8] & (128 >> (i%8))]
    if req[1] == 9:
        width = {4:16,6:4,10:20}[pid]
        require(value and value[0] > 0 and len(value)==1+width*value[0])
        if pid == 10:
            require(value[0]==1)
        fields=[]
        for i in range(1,len(value),width):
            chunk=value[i:i+width]
            if pid==6:
                fields.append(chunk.hex().upper())
            else:
                if pid==10:
                    chunk=chunk.replace(b'\0',b' ')
                text=chunk.rstrip(b'\0 ').decode('ascii')
                require(text and text.isprintable())
                fields.append(text)
        return {4:'calid',6:'cvn',10:'ecu_name'}[pid],fields
    require(len(value)=={1:4,12:2,28:1,65:4,77:2}[pid])
    if pid==1:
        return 'mil',dict(on=bool(value[0]&128),stored_count=value[0]&127)
    if pid==12:
        return 'rpm',int.from_bytes(value,'big')/4
    if pid==77:
        return 'mil_minutes_raw',int.from_bytes(value,'big')
    return f'pid_{pid:02X}',value.hex().upper()


def usb(stream):
    h=stream.read(24)
    require(len(h)==24 and h[:4] in (b'\xd4\xc3\xb2\xa1', b'\x4d\x3c\xb2\xa1')
            and int.from_bytes(h[20:],'little')==249)
    scale=10**(9 if h[0]==77 else 6)
    pending={}
    epoch={}
    while header:=stream.read(16):
        require(len(header)==16)
        sec,sub,n,orig=struct.unpack('<4I',header)
        require(n==orig and 27<=n<=16777216)
        buf=stream.read(n)
        require(len(buf)==n)
        off=int.from_bytes(buf[:2],'little')
        require(27<=off<=n)
        if buf[22]!=3 or off==n or buf[21] not in (2,129):
            continue
        dev=buf[17:21]
        data=buf[off:]
        if buf[21]==2:
            if dev in pending:
                stamp,tx,_=pending.pop(dev)
                yield (dev,epoch[dev]),stamp,tx,''
            if not (data.startswith(b'*608 ') and data.endswith(b'\r') and data.count(b'\r')==1):
                epoch[dev]=epoch.get(dev,0)+1
                continue
            epoch.setdefault(dev,0)
            pending[dev]=(round(sec+sub/scale,3),data[:-1].decode('ascii','replace'),bytearray())
        elif dev in pending:
            stamp,tx,rx=pending[dev]
            rx.extend(b''.join(data[j+2:j+64] for j in range(0,len(data),64)))
            if b'\r' not in rx and len(rx)<=4096:
                continue
            del pending[dev]
            valid=rx.endswith(b'\r') and rx.count(b'\r')==1 and len(rx)<=4096
            yield (dev,epoch[dev]),stamp,tx,rx[:-1].decode('ascii','replace') if valid else 'invalid'
    for dev,(stamp,tx,_) in pending.items():
        yield (dev,epoch[dev]),stamp,tx,''


def records(path):
    if path.suffix.lower()=='.pcap':
        with path.open('rb') as stream:
            yield from usb(stream)
        return
    if zipfile.is_zipfile(path):
        with zipfile.ZipFile(path) as z:
            require(z.getinfo('obd.csv').file_size<=16000000)
            raw=z.read('obd.csv')
    else:
        require(path.stat().st_size<=16000000)
        raw=path.read_bytes()
    reader=csv.DictReader(io.StringIO(raw.decode('utf-8-sig')),delimiter=';')
    require({'request','response'}<=set(reader.fieldnames or []))
    for number,row in enumerate(reader,1):
        stamp=row.get('msk') or ''
        yield (row.get('session'),row.get('source')),stamp if re.fullmatch(r'\d\d:\d\d:\d\d',stamp) else number,row['request'] or '',row['response'] or ''


def audit(rows):
    results=[]
    previous=None
    for group,stamp,tx,rx in rows:
        try:
            kind,value=decode(tx,rx)
        except ValueError:
            kind,value='invalid',None
        if kind in ('other','excluded'):
            if group!=previous or kind=='other':
                previous=None
            continue
        if not results or group!=previous:
            previous=group
            events=[]
            results.append(events)
        if events and events[-1]['type']==kind and events[-1]['value']==value:
            events[-1]['count']+=1
            events[-1]['last']=stamp
        else:
            events.append(dict(first=stamp,type=kind,value=value,count=1))
    summaries=[]
    for events in results:
        candidates=[]
        last_mil=None
        summary=dict(exchanges=sum(e['count'] for e in events),
                     comparisons=[], calibration_candidates=candidates)
        for event in events:
            kind=event['type']
            val=event['value']
            if kind=='mil':
                last_mil=val['stored_count']
            elif kind in ('invalid','unavailable'):
                last_mil=None
            elif kind=='stored' and last_mil is not None:
                summary['comparisons'].append(dict(mil_count=last_mil,listed=len(val),
                                                   equal=last_mil==len(val)))
                last_mil=None
            elif kind=='calid':
                candidates.extend(number for number in val if number in anchors())
        summaries.append(summary)
    return dict(sessions=results, summaries=summaries, isuzu_reference_only=anchors())


if __name__=='__main__':
    print(json.dumps(audit(records(Path(sys.argv[1]))),ensure_ascii=False,indent=2))

