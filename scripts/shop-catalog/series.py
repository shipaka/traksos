"""Generate truck catalogue increment 06 from verified local PDF editions."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

URL = {
    "act": "https://erqo.com.tr/mercedes-actros.pdf",
    "fml": "https://erqo.com.tr/man-fml.pdf",
    "e10": "https://erqo.com.tr/mercedes-l.pdf",
    "e14": "https://erqo.com.tr/mercedes-benz.pdf",
    "e23": "https://erqo.com.tr/man-tga.pdf",
    "vtp": "https://truckpartsdirect.co.nz/files/VTP_Volvo__2.13.2.pdf",
    "vts": "https://truckpartsdirect.co.nz/files/VTP_Scania_1.13.2_Web_Version.pdf",
    "alp0": "https://alpautomotive.com/catalogs/ALP%20-%20DAF%20NEW%20MODEL.pdf",
    "alp1": "https://alpautomotive.com/catalogs/ALP%20-%20DAF%20CATALOGUE.pdf",
    "alp2": "https://alpautomotive.com/catalogs/ALP%20-%20Volvo%20CATALOGUE.pdf",
    "alp3": "https://alpautomotive.com/catalogs/ALP%20-%20Mercedes%20CATALOGUE.pdf",
    "alp4": "https://alpautomotive.com/catalogs/ALP%20-%20MAN%20CATALOGUE.pdf",
    "alp5": "https://alpautomotive.com/catalogs/ALP%20-%20SCAANIA%20CATALOGUE.pdf",
    "alp6": "https://alpautomotive.com/catalogs/ALP%20-%20RENAULT%20CATALOGUE.pdf"
}
SHA = {
    'act': 'b98541532050bd2ec81baf613fe5020719e9a486a923acb4f287c505741da66b',
    'fml': '9e2da8c5235a2db5a7ca7be8c2a06ddb90eb3cf24f5a451a6671ffccdcb386d4',
    'e10': '54f260ab728f430401cd61808324561e67cc829d3e8c03f11f87bc1ef3ed540b',
    'e14': '1d0b6f66f52d5ff5a210bec0beca408809e20604bdb637b785d63c405c4c9c44',
    'e23': '90cfd569ee3fb3dcd11a3ce91f0629b86727607275f393603b65ff49de14391d',
    'vtp': '9b240a2bb282844482600d0f7628d7f38e5cf316459857a92de0a6049b11ffd0',
    'vts': '404ee0c0d4060a58cb8285494791663e8aa556d376bb1912af3976457ee11d52',
    'alp0': '3d8440f7e089879fe2187fb1d956633eddf24b86ef4287e67696f349a15252a6',
    'alp1': '863286cf99d690c7c3c4c1b6bac421d4bcac8f37acf6acdd9c15f532c66e1f1d',
    'alp2': 'a4b9fc1f5e52df1ae39c0efa3fbba0a19aa6284a9945872d339bbd84f5991376',
    'alp3': '11b6a24df09b5ae66d30bf3976bd99a6356e0781686fd6ebdc6f0b28617f760e',
    'alp4': '1babe1e24a6dfefd606df48a828c556c61d3abd908fb3b1d42d621a98d1795dd',
    'alp5': 'bbcf83540f15e12d4156709473729915645352f68ec0854556ae71f1df741eaa',
    'alp6': '0068b27bbea083dce5f80a829c9e7193e37ad0c07fb65b14944d8f4f83cce33a',
}

MODELS = {
    'act': ('Mercedes-Benz', r'ACTROS|AXOR|ANTOS'),
    'fml': ('MAN', r'[FML] *2000|[FMG] *90|F *[789]|CLA'),
    'e23': ('MAN', r'TG[ASXLM]'),
    'e14': ('Mercedes-Benz', r'SK|MK|NG'),
    'alp0': ('DAF', r'XF|CF|LF'),
    'alp1': ('DAF', r'XF|CF|LF'),
    'alp2': ('Volvo', r'FH|FMX|FM|FL|FE|NH'),
    'alp3': ('Mercedes-Benz', r'ACTROS|AXOR|ANTOS|ATEGO|AROCS'),
    'alp4': ('MAN', r'TG[ASXLM]|F *2000|F *90'),
    'alp6': ('Renault', r'PREMIUM|KERAX|MAGNUM|MIDLUM|MIDLINER|MASCOTT'),
}


def families(key, app):
    text = app.upper()
    if re.search(r'\b(EXCEPT|EXCLUDING|EXCL|NOT FOR)\b', text):
        return ('Scania' if key in ('vts','alp5') else 'Mercedes-Benz' if key == 'e10' else MODELS[key][0]), []
    if key == 'e10':
        return 'Mercedes-Benz', ['L (OM 300)']
    if key in ('alp5', 'vts'):
        groups = []
        if re.search(r'\b4 *SERIES|\b[PRT]{0,3}(?:94|114|124|144|164)\b', text):
            groups.append('4 (94-164)')
        if re.search(r'\b3/4 *SERIES|\b3 *SERIES|\b(?:93|113|143)\b', text):
            groups.append('3 (93-143)')
        if re.search(r'\b(?:P/G/R/T|PRT SERIES|[PRTG] SERIES|P/R/T)', text):
            groups.append('P-G-R-T')
        return 'Scania', groups
    make, regex = MODELS[key]
    if key == 'fml':
        text = re.sub(r'\b([FMLG](?:/[FMLG])+) +(2000|90)\b',
                      lambda m: ' '.join(x+m[2] for x in m[1].split('/')), text)
        text = re.sub(r'\bF *(7/8(?:/9)?)\b',lambda m:' '.join('F'+x for x in m[1].split('/')),text)
    return make, sorted({x.replace(' ', '') for x in re.findall(
        r'(?<![A-Z])(?:'+regex+r')(?![A-Z])', text)})


def items(key, app, part, refs):
    make, groups = families(key, app)
    yield part
    for series in groups:
        yield (make, series, app or series, '', '', '', 'Сверить исполнение по источнику', *part)
    for ref in refs:
        yield (make, ref, *part[:2], 'comparison', part[-1])


def erqo(key, page, url):
    lines = page.splitlines()
    header = next((l for l in lines if all(t in l for t in ('Application','Description','Erqo No.','Ref.'))), None)
    if not header:
        return
    col = header.index('Description')
    for i, line in enumerate(lines):
        en = re.search(r'\bEN +', line)
        article = re.search(r'\s(0[12]\.\d{5})\s*$', line)
        if not article or not en or abs(en.start()-col)>3:
            continue
        name = re.split('  +', line[en.end():].strip())[0]
        if len(name)<2 or len(name)>100:
            continue
        ref = re.search(r'\s(\d{3} \d{3} \d{4}|\d\d\.\d{5}\.\d{4})\s*$', line[:article.start()])
        app = []
        for row in lines[i:i+18]:
            if not row.strip() or 'T H E O R' in row or 'Copyright' in row:
                break
            if row != line and re.search(r'\bEN +', row):
                break
            value = re.sub(r'^\d{1,2} {3,}', '', row[:en.start()].strip())
            if value and not re.fullmatch(r'\d{1,2}', value) and len(value)<=38 and 'www.' not in value:
                app.append(value)
        part = ('ERQO', article[1], name, url)
        yield from items(key, ' '.join(app), part, [ref[1]] if ref else [])


MONTH = 'Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split()
PERIOD = re.compile(r'\b(FH12|FH13|FH16|FM7|FM9|FM10|FM12|FM13):(1994|[A-Z][a-z]{2}\d{2})>([A-Z][a-z]{2}\d{2})\b')
SKU = re.compile(r'^(?:\d{1,2})? {3,13}([12]\d{5}[A-Z]*)(?: +Alternatives;.*)? *$')


def vtp(key, page, url):
    if 'Suffix Key' not in page or 'VTP ' not in page:
        return
    lines = page.split('Suffix Key')[0].splitlines()
    starts = [i for i,l in enumerate(lines) if SKU.match(l)]
    for start, stop in zip(starts, starts[1:]+[len(lines)]):
        article = SKU.match(lines[start])[1]
        rows = [l.strip() for l in lines[start+1:stop] if l.strip() and not re.fullmatch(r'\d{1,2}',l.strip())]
        refs = []
        while rows and re.fullmatch(r'\d{5,9}(?: +\d{5,9})*',rows[0]):
            refs.extend(rows.pop(0).split())
        if not rows or not re.search('[a-zA-Z]{2}',rows[0]) or len(rows[0])>110 or PERIOD.search(rows[0]):
            continue
        name = re.sub(r' {3,}\d{1,2}$', '', rows.pop(0))
        app = ' '.join(' '.join(rows).split())
        if len(app)>650 or 'Alternatives;' in app:
            continue
        part = ('VTP',article,name,url)
        if key == 'vts':
            yield from items(key, app, part, refs)
            continue
        yield part
        for ref in refs:
            yield ('Volvo',ref,*part[:2],'comparison',url)
        for series, a, b in PERIOD.findall(app):
            if (a != '1994' and a[:3] not in MONTH) or b[:3] not in MONTH:
                continue
            first = '01/94' if a=='1994' else f'{MONTH.index(a[:3])+1:02}/{a[-2:]}'
            last = f'{MONTH.index(b[:3])+1:02}/{b[-2:]}'
            def period(value):
                year = int(value[-2:])
                return (1900+year if year>35 else 2000+year, int(value[:2]))
            if period(first)>period(last):
                continue
            limits = ('Начало с точностью до года. ' if a=='1994' else '')+app
            yield ('Volvo',series,series,'',first+' → '+last,'',limits,*part)


def grid(key, page, url):
    lines = page.splitlines()
    for i, row in enumerate(lines):
        if not i or 'Oem No.' not in row:
            continue
        cols = [m.start() for m in re.finditer(r'Oem No\.',row)]
        end = next((n for n in range(i+1,min(i+10,len(lines))) if 'Description.' in lines[n]),None)
        if not end or end+1>=len(lines):
            continue
        for a,b in zip(cols,cols[1:]+[500]):
            if not lines[end][a:b].strip().startswith('Description.'):
                continue
            app = lines[i-1][a:b].strip()
            name = lines[end+1][a:b].strip()
            refs = [l[a:b].strip() for l in lines[i+1:end] if re.fullmatch(r'\d{5,12}',l[a:b].strip())]
            if not refs or '   ' in name or not re.search('[A-Za-z]{2}', name) or len(name)>90:
                continue
            if key in ('alp1','alp5'):
                code = re.match(r'((?:SC|D)\d-\d{4,7})\b',app)
                if code:
                    yield from items(key,app[code.end():].strip(),('ALP',code[1],name,url),refs)
            else:
                brand = 'Каталог '+MODELS[key][0]
                yield from items(key,app,(brand,refs[0],name,url),[])


def table(key, page, url):
    size = {'alp2':'6,8', 'alp3':'10', 'alp4':'11'}[key]
    if 'DESCRIPTION' not in page:
        return
    for line in page.splitlines():
        row = re.fullmatch(r' *(\d{'+size+r'}) {2,}([A-Z][A-Z0-9 ,./&()-]*?)(?: {2,}(.+?))? *', line)
        if not row:
            continue
        article, name, app = row.groups()
        if (not re.search('[A-Z]{3}',name) or len(name)>56 or name.endswith(',')
                or re.match(r'^(?:TG[ASXLM]|MAN|ACTROS|AXOR|ATEGO|MERCEDES|VOLVO|F[HM]\d+)\b',name)):
            continue
        if app and re.search(r'\d{7,}',app):
            continue
        yield from items(key,(app or '').strip(),('Каталог '+MODELS[key][0],article,name,url),[])


def extract(key, text):
    parse = {'alp2':table,'alp3':table,'alp4':table}.get(key)
    if not parse:
        parse = grid if key.startswith('alp') else vtp if key.startswith('vt') else erqo
    for n, page in enumerate(text.split('\f'),1):
        yield from parse(key,page,URL[key]+'#page='+str(n))


def build(folder, target):
    rows = set()
    for key in URL:
        pdf = folder / (key+'.pdf')
        if hashlib.sha256(pdf.read_bytes()).hexdigest() != SHA[key]:
            raise ValueError(f'Unexpected edition: {pdf}')
        text = subprocess.check_output(['pdftotext','-layout',str(pdf.resolve()),'-'],encoding='utf8')
        batch = set(extract(key,text))
        if not batch:
            raise ValueError(f'No rows: {pdf}')
        rows.update(batch)
    print(Counter(map(len,rows)))
    tmp = target.with_suffix('.tmp')
    tmp.write_text(''.join(json.dumps(r,ensure_ascii=False)+'\n' for r in sorted(rows)),encoding='utf8')
    tmp.replace(target)


if __name__ == '__main__':
    build(*map(Path,sys.argv[1:]))
