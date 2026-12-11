"""Generate review-only SPN/FMI locators from the exact OEM publication and Mini archive."""
import argparse
import hashlib
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
ARCHIVE = 'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/WabcoCodeReaderReference.kt'
URL = 'https://www.wabco-customercentre.com/catalog/docs/8159802423.pdf'
DIGEST = '35a093a8f92ef3fc48889cee1889f23e082b9c1a15e23b9a7efaf828921bd084'
FAMILIES = ('VCSII', 'TEBS-D', 'TEBS-E')
# English print pp.19–25 are PDF pp.20–26. Subsequent language editions
# are not counted as separate rows and their pagination must not be inferred.
LAYOUT = {
    19: ((r'^VCSII\s*\nSPN[^\n]*', None, 'VCSII', 'SPN'),),
    20: ((r'^\s*SPN[^\n]*', r'^\s*VCSII\s*$', 'VCSII', 'SPN'),
         (r'^\s*FMI[^\n]*', r'^\s*TEBS-D\s*$', 'VCSII', 'FMI'),
         (r'^\s*TEBS-D\s*\n\s*SPN[^\n]*', None, 'TEBS-D', 'SPN')),
    21: ((None, r'^TEBS-D\s*$', 'TEBS-D', 'SPN'),
         (r'^TEBS-D\s*\nFMI[^\n]*', None, 'TEBS-D', 'FMI')),
    22: ((r'^\s*FMI[^\n]*', r'^\s*TEBS-E\s*$', 'TEBS-D', 'FMI'),
         (r'^\s*TEBS-E\s*\n\s*SPN[^\n]*', None, 'TEBS-E', 'SPN')),
    23: ((None, None, 'TEBS-E', 'SPN'),),
    24: ((None, None, 'TEBS-E', 'SPN'),),
    25: ((None, r'^TEBS-E\s*$', 'TEBS-E', 'SPN'),
         (r'^TEBS-E\s*\nFMI[^\n]*', None, 'TEBS-E', 'FMI')),
}
# Only keys and original editorial navigation labels are serialized.
GROUPS = (
    ('колёсные датчики и скорость', r'wheel sensor|rotational speed sensor|speed signal|speed switch|abs sensor'),
    ('питание и сигнализация', r'power supply|voltage|lamp|buzzer|brake light'),
    ('магистрали, давление и модулятор', r'redundan|solenoid|pressure|pneumatic|modulator|spring chamber'),
    ('подвеска, оси и нагрузка', r'ecas|etasc|lifti?ng axle|axle load|height sensor|normal level|unloading level'),
    ('сеть и внешние блоки', r'data link|j2497|j1708|smartboard|router/repeater|telematics|ivtm|subsystem|extension module|external elm'),
    ('настройки и ГИО', r'genericio|\bgio\b|logic|programmable|configurable|parameter|calibration'),
)


def nav_key(label):
    for group, pattern in GROUPS:
        if re.search(pattern, label, re.I):
            return group
    return 'прочие узлы и функции'


def fields_from_pdf(pdf):
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != DIGEST:
        raise ValueError('Different OEM publication bytes; review edition and page offsets first')
    pages = subprocess.check_output(
        ['pdftotext', '-layout', '-f', '20', '-l', '26', str(pdf), '-'], text=True
    ).split('\f')
    entries = {}
    for printed, blocks in LAYOUT.items():
        page = pages[printed - 19]
        for start, end, family, field in blocks:
            region = page
            if start:
                found = re.search(start, region, re.M)
                if not found:
                    raise ValueError((printed, start))
                region = region[found.end():]
            if end:
                found = re.search(end, region, re.M)
                if not found:
                    raise ValueError((printed, end))
                region = region[:found.start()]
            for match in re.finditer(r'^[ \t]*(\d+)[ \t]{2,}(\S[^\n]*)', region, re.M):
                key = family, field, int(match[1])
                if key in entries:
                    raise ValueError(('duplicate exact source key', key))
                entries[key] = printed, match[2].strip()
    return entries


def archive_fields():
    raw = (REPO / ARCHIVE).read_text()
    out = set()
    for family, marker in zip(FAMILIES, ('vcs', 'd', 'ePages')):
        data = raw.split(f'private val {marker}=mapOf(', 1)[1].split('\n    )', 1)[0]
        if marker == 'ePages':
            values = [int(x) for group in re.findall(r'listOf\(([^)]*)\)', data) for x in group.split(',')]
        else:
            values = [int(x) for x in re.findall(r'^\s*(\d+) to "', data, re.M)]
        assert len(values) == len(set(values))
        out.update((family, 'SPN', value) for value in values)
        # Kotlin stores shared TEBS FMI descriptions; OEM locators stay separate.
        types = 'vcsTypes' if marker == 'vcs' else 'tebsTypes'
        values = re.findall(r'"[^"\n]*"', raw.split(f'private val {types}=listOf(', 1)[1].split('")', 1)[0]+'"')
        assert len(values) == 16
        out.update((family, 'FMI', type_id) for type_id in range(len(values)))
    return out


def build(pdf):
    source = fields_from_pdf(pdf)
    archive = archive_fields()
    not_found = archive - source.keys()
    if not_found:
        raise ValueError(('archive key not located in OEM table', sorted(not_found)))
    excluded = source.keys() - archive
    if excluded != {('TEBS-E', 'SPN', 255)}:
        raise ValueError(('unexpected unmatched OEM keys', sorted(excluded)))
    entries = []
    for family, field, value in sorted(archive, key=lambda x: (FAMILIES.index(x[0]), x[1] != 'SPN', x[2])):
        page, label = source[family, field, value]
        node = nav_key(label) if field == 'SPN' else 'тип сигнала/неисправности (отдельное поле)'
        entries.append(dict(family=family, field=field, value=value,
                            printed_page=page, pdf_page=page+1, node=node))
    shared_spn = [
        dict(value=v, families=[f for f in FAMILIES if (f, 'SPN', v) in archive])
        for v in sorted({v for _, field, v in archive if field == 'SPN'})
        if sum((f, 'SPN', v) in archive for f in FAMILIES) > 1
    ]
    return dict(status='editorial_no_publication', source=dict(id='8159802423', url=URL,
        revision='Edition 2 / EN Version 1 (12.2019)', sha256=DIGEST),
        archive=ARCHIVE, vehicle_fitment='not_established', confirmed_pairings=[],
        no_auto_join=['SmartBoard', 'Compact Tester', 'ABS C', 'SAE J1939'],
        index=entries, family_selection_required=shared_spn,
        exclusions=[dict(family='TEBS-E', field='SPN', value=255,
                         printed_page=25, pdf_page=26, reason='unassigned_not_a_component')])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('pdf', type=Path, help='local original WABCO PDF, not added to Git')
    args = parser.parse_args()
    print(json.dumps(build(args.pdf), ensure_ascii=False, indent=2))
