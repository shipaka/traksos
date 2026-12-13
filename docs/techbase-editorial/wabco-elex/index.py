"""Reconcile existing ELEX archive aliases with three exact WABCO PDF editions."""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import subprocess

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
ARCHIVE = 'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/WabcoElexReference.kt'
BASE = 'https://www.wabco-customercentre.com/catalog/docs/'
SOURCES = {
    'driver_en': ('8150101383', 'adb86d4b51752d0f3fda5078ce0fa73b7f8ee6980df3dc56bef02472f578f10c', (29, 41)),
    'system_en': ('8150102603', '87c2f08e65de0e1f3d0989ccb70dbe319a744b18067df807dda01d969f95d74d', (30, 34)),
    'system_ru': ('8150802603', '8080c5f29f1e0a9ff8c52e6aed88191e10a4ca3aad0cf50168fa5c405c4c4a22', (30, 34)),
}
PAIR = re.compile(r'(?<!\d)([0-9]{4}-[0-9]{2})[ \t]+([0-9]{7})(?!\d)')
ENTRY = re.compile(r'Entry\("([0-9]{4}-[0-9]{2})","([0-9]{7})","([^"]+)","[^"]+",([0-9]+)\)')
STAGED_ONLY = {
    '1648-03': 'needs_gio16_configuration_review',
    '1680-05': 'same_source_description_as_1680-04_do_not_merge',
    '4065-12': 'needs_exact_hardware_and_source_review',
    '4066-12': 'needs_exact_hardware_and_source_review',
    '4067-12': 'needs_exact_hardware_and_source_review',
    '4068-12': 'needs_exact_hardware_and_source_review',
    '4069-12': 'needs_exact_hardware_and_source_review',
    '4088-12': 'needs_exact_hardware_and_source_review',
}
NODE_LABELS = {
    'ultrasonic_main': 'Ультразвук · основной уровень',
    'ultrasonic_extra': 'Ультразвук · дополнительный уровень',
    'ultrasonic_gio16': 'Ультразвук · отдельная группа GIO16',
    'ultrasonic_unspecified': 'Датчики расстояния · уточнить группу',
    'sensor_link_power': 'Связь и питание датчиков',
    'tailguard_air_braking': 'TailGUARD · пневматика и торможение',
    'tailguard_controls': 'TailGUARD · состояние системы',
    'vehicle_signals': 'Сигналы движения и освещение',
    'vehicle_network': 'Обмен между блоками',
    'elex_power_configuration': 'ELEX · питание и конфигурация',
    'gio_and_subsystems': 'Входы GIO и Subsystems',
    'location_held': 'Положение датчика требует сверки',
}
RULES = (
    ('ultrasonic_main', r'основной уровень'),
    ('ultrasonic_extra', r'дополнительный уровень'),
    ('ultrasonic_gio16', r'ультразвуковой датчик.*GIO16'),
    ('sensor_link_power', r'^LIN |питание.*датчик|датчики GIO16'),
    ('ultrasonic_unspecified', r'ультразвуков.* датчик|датчик расстояния'),
    ('tailguard_air_braking', r'давлени|тормозн|торможен|пневмо'),
    ('tailguard_controls', r'TailGUARD'),
    ('vehicle_signals', r'сигнал|индикатор|огн|стоп'),
    ('vehicle_network', r'CAN|Связь с тягачом|Пульт управления'),
    ('elex_power_configuration', r'Питание ELEX|параметры|Расширение портов'),
    ('gio_and_subsystems', r'GIO|Subsystems'),
)


def nav_key(screen, component):
    if screen == '2182-12':
        return 'location_held'
    for node, pattern in RULES:
        if re.search(pattern, component, re.I):
            return node
    raise ValueError(('unmapped archive category', screen, component))


def read_original(key, pdf):
    code, digest, (start, end) = SOURCES[key]
    if hashlib.sha256(pdf.read_bytes()).hexdigest() != digest:
        raise ValueError(('wrong PDF bytes', code))
    raw = subprocess.check_output(['pdftotext', '-layout', '-f', str(start), '-l', str(end), str(pdf), '-'], text=True)
    locators = {}
    for page, content in enumerate(raw.split('\f'), start):
        for found in PAIR.finditer(content):
            pair = found.groups()
            if pair in locators:
                raise ValueError(('duplicate source key', code, pair))
            locators[pair] = page
    assert len(locators) == 206, (code, len(locators))
    return locators


def archive_rows():
    raw = (REPO / ARCHIVE).read_text()
    rows = ENTRY.findall(raw)
    assert len(rows) == len({x[0] for x in rows}) == len({x[1] for x in rows}) == 198
    return rows


def build(pdfs):
    sources = {key: read_original(key, pdfs[key]) for key in SOURCES}
    keys = sources['driver_en'].keys()
    assert all(f.keys() == keys for f in sources.values())
    rows = archive_rows()
    archived = {(screen, diagnostic) for screen, diagnostic, *_ in rows}
    assert archived <= keys
    extra = sorted(keys - archived)
    assert {s for s, _ in extra} == STAGED_ONLY.keys()
    assert all(sources['driver_en'][s, d] == int(p) for s, d, _, p in rows)
    def locators(s, d):
        return {key: table[s, d] for key, table in sources.items()}
    index = [
        dict(display=s, diagnostic=d, node=nav_key(s, component), pdf_page=locators(s, d),
             hold='sensor_level_side_mismatch' if s=='2182-12' else None)
        for s, d, component, _ in rows
    ]
    total = Counter(row['node'] for row in index)
    return dict(status='editorial_no_publication', namespace='WABCO_ELEX_SMARTBOARD',
        archive=ARCHIVE, vehicle_fitment='not_established',
        no_numeric_conversion=['SPN/FMI', 'ABS/EBS Code Reader', 'SmartBoard TEBS without ELEX'],
        sources={key:dict(id=id, url=BASE+id+'.pdf', sha256=digest, pdf_range=list(pages))
                 for key,(id,digest,pages) in SOURCES.items()},
        nodes={key:dict(label=label, count=total[key]) for key,label in NODE_LABELS.items()},
        index=index, source_only=[
            dict(display=s, diagnostic=d, pdf_page=locators(s, d), hold=STAGED_ONLY[s]) for s,d in extra])


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for key in SOURCES:
        parser.add_argument(key, type=Path)
    args = parser.parse_args()
    print(json.dumps(build(vars(args)), ensure_ascii=False, indent=2))
