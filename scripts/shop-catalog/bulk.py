"""Rebuild the 05 increment using pdftotext -layout and local PDFs."""
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess
import sys

URL = {
    "marall": "https://marshall-parts.com/downloads/marshall-parts-catalogue-en.pdf",
    "marv": "https://marshall-parts.com/downloads/marshall-volvo-catalogue-en.pdf",
    "daf": "https://marshall-parts.com/downloads/marshall-daf-catalogue-en.pdf",
    "man": "https://marshall-parts.com/downloads/marshall-man-catalogue-en.pdf",
    "iveco": "https://marshall-parts.com/downloads/marshall-iveco-catalogue-en.pdf",
    "mercedes-benz": "https://marshall-parts.com/downloads/marshall-mercedes-benz-catalogue-en.pdf",
    "scania": "https://marshall-parts.com/downloads/marshall-scania-catalogue-en.pdf",
    "renault": "https://marshall-parts.com/downloads/marshall-renault-catalogue-en.pdf",
    "er": "https://erqo.com.tr/scania.pdf",
    "euro": "https://eurosanparts.com.tr/Storage/Hotload/Upload/document/EurosanpartsCatalogue.pdf"
}
SHA = {
    'marall': '7efb7b5eb1b2cbc5143baa6e426210b3c1dd1524ff0a2a3973ffc5813379c707',
    'marv': '05bb9256efab5670fcdae58f17fd1221c45a66b88cc3b8971fdc9e4067875842',
    'daf': 'd71abfa27ca8cad0ed32ccf92c173b4221992a4c7ce976d60b2e006f0761b963',
    'man': '042c1dc89aaea56a4194b68779ad643dc840fdd911e70a1deaee73c1b09403ee',
    'iveco': '912242bdda6fecff532ee3bf4e6ac297bf89f1344da6d854afca9bbef7341aeb',
    'mercedes-benz': '3bee1fa9b463e878d230a76020abc94f5aec274dda54e7f74b5bc2c2a5d025bb',
    'scania': 'fbc8d1eae8a7e3e40bf00ce9aa213a86cd1ef160114c64bfdef4ea86eb555f25',
    'renault': '4ab5f02f8ccfa161599070bcb513c186752da52dee6ec335a594bc7fb439a6a6',
    'er': '09d8802334dc1733998e87019f4dfb05aab1f6807634a115193fa3c4f5208bb3',
    'euro': 'cda7d4a37c3f6b51cb1e0b5cd33af15b86573b2d47da84f5c7096431dafb59ba',
}
MAKES = ('Volvo', 'DAF', 'MAN', 'Iveco', 'Mercedes-Benz', 'Scania', 'Renault')
CODES = {m.upper(): m for m in MAKES + ('Ford', 'BPW', 'SAF', 'Meritor', 'Jost', 'ROR',
                                        'Knorr-Bremse', 'WABCO', 'Haldex', 'Schmitz', 'Fruehauf')}
OE = re.compile(r'([A-Za-z-]+) +([A-Za-z0-9][A-Za-z0-9./ -]*)')
ARTICLE = re.compile(r'(?:M|0|TA)[-A-Z0-9.]*\d[-A-Z0-9.]*')


def pages(folder, key):
    path = folder / (key + '.pdf')
    if hashlib.sha256(path.read_bytes()).hexdigest() != SHA[key]:
        raise ValueError(f'Check edition: {path}')
    data = subprocess.check_output(['pdftotext', '-layout', str(path.resolve()), '-'], encoding='utf8')
    for n, page in enumerate(data.split('\f'), 1):
        yield page, URL[key] + '#page=' + str(n)


def marshall(page):
    if not page.strip().startswith('Trucks and trailers'):
        return
    lines = page.splitlines()
    header = next(l for l in lines if 'ARTICLE' in l)
    a, b, d = (header.index(k) for k in ('NAME', 'FITS', 'OE NUMBERS'))
    article = ''
    for line in lines[lines.index(header)+1:]:
        if line[:a].strip():
            article = line[:a].strip()
            if not ARTICLE.fullmatch(article):
                article = ''
                continue
            name = line[a:b].strip()
            if not name or not line[b:d].strip():
                raise ValueError(line)
            yield article, name, None
        if article:
            for cell in re.split(r' +(?=[A-Za-z][A-Za-z-]{1,} +)', line[d:].strip()):
                ref = OE.fullmatch(cell)
                if ref and ref[1].upper() in CODES:
                    number = ref[2].replace(' ', '')
                    if (3 <= len(number) <= 17 and re.search(r'\d', number)
                            and not re.search(r'[a-z]{3}|DEFEKT|\d{6}/\d{6}', number)):
                        yield article, name, (CODES[ref[1].upper()], number)


def erqo(page, url):
    if 'Erqo No.' not in page or 'Description' not in page:
        return
    # Match the product line only, never the three-column reference index.
    lines = page.splitlines()
    for i, line in enumerate(lines):
        if ' EN ' not in line or '03.' not in line:
            continue
        match = re.search(r' EN +(.+?)  .*?\b(\d{5,9}) +(03\.\d{5}) *$', line)
        if not match:
            continue
        name, ref, article = match.groups()
        app = [line[:match.start()].strip()]
        for row in lines[i+1:i+10]:
            if re.search(r' +EN +', row):
                break
            lang = re.search(r' +(DE|FR|ES|PT|RU|NL) +(.+?)\s*$', row)
            if lang:
                app.append(row[:lang.start()].strip())
                if lang[1] == 'RU':
                    ru = re.split('  +', lang[2])[0]
                    if re.search('[а-яА-Я]', ru):
                        name = ru
                if lang[1] == 'NL':
                    break
        limits = ' '.join(x for x in app if x)
        yield ('Scania', '4 (94-164)', '4 Series', '', '', '', limits, 'ERQO', article, name, url)
        yield ('Scania', ref, 'ERQO', article, 'comparison', url)


MODELS = {
    'Mercedes-Benz': 'ACTROS AXOR ATEGO AROCS ANTOS',
    'MAN': 'TGA TGX TGS TGL TGM F2000 F90',
    'DAF': 'XF CF LF', 'Volvo': 'FH FM FMX FL FE',
    'Renault': 'PREMIUM MAGNUM KERAX MIDLUM',
    'Iveco': 'STRALIS EUROCARGO TRAKKER',
}


def eurosan(page, url):
    lines = page.splitlines()
    header = next((l for l in lines if 'Eurosanparts No' in l and 'Suitable For' in l), None)
    if not header:
        return
    a, b, c = (header.index(k) for k in ('Description', 'Replaces', 'Suitable For'))
    for i, line in enumerate(lines):
        article = line[:a].strip()
        if not re.fullmatch(r'\d{2}\.\d{3}\.\d{6}', article):
            continue
        make = CODES.get(line[c-2:].strip().upper())
        name = line[a-2:b-2].strip()
        if not make or len(name) < 2:
            continue
        part = ('Eurosanparts', article, name, url)
        yield part
        # The comparison column can include third-party numbers.
        for row in [line, *lines[i+1:i+7]]:
            if row != line and (not row.strip() or row[:a-2].strip()):
                break
            ref = row[b-2:c-2].strip()
            if re.fullmatch(r'[A-Z0-9.-]{5,22}', ref) and re.search(r'\d', ref):
                yield (make, ref, *part[:2], 'comparison', url)
        if i+1 == len(lines) or lines[i+1][:a-2].strip():
            continue
        model = lines[i+1][c-2:].strip()
        for series in MODELS.get(make, '').split():
            if re.search(r'(?<![A-Z])'+series+r'(?![A-Z])', model.upper()):
                yield (make, series, model, '', '', '', 'Проверить исполнение по каталогу', *part)


def collect(folder):
    parts, cross = {}, {}
    for key in ('marall','marv','daf','man','iveco','mercedes-benz','scania','renault'):
        seen = set()
        for page, url in pages(folder, key):
            for article, name, ref in marshall(page):
                if ref:
                    cross.setdefault((*ref, 'MARSHALL', article), url)
                    continue
                seen.add(article)
                parts.setdefault(article, ('MARSHALL', article, name, url))
                if key != 'marall':
                    make = 'Volvo' if key == 'marv' else CODES[key.upper()]
                    yield (make, 'Серия не указана', 'Только марка', '', '', '',
                           'Уточнить модель и исполнение', 'MARSHALL', article, parts[article][2], url)
        expected = dict(marall=7755, marv=2000, daf=1182, man=1813, iveco=1288,
                        scania=1568, renault=1385, **{'mercedes-benz': 2928})
        if len(seen) != expected[key]:
            raise ValueError(f'Incomplete MARSHALL edition: {key}')
    yield from parts.values()
    for pair, url in cross.items():
        yield (*pair, url)
    for key, parse in [('er', erqo), ('euro', eurosan)]:
        for page, url in pages(folder, key):
            yield from parse(page, url)


if __name__ == '__main__':
    folder, dest = map(Path, sys.argv[1:])
    rows = sorted(set(collect(folder)))
    print(Counter(map(len, rows)))
    tmp = dest.with_suffix('.tmp')
    tmp.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in rows), encoding='utf8')
    tmp.replace(dest)
