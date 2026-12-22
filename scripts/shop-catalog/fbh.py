"""Extract model-specific catalog references from the FBH 2022 truck PDF."""
import collections
import json
from pathlib import Path
import re
import subprocess
import sys

URL = 'https://fbh.ch/media/attachments/2021/12/28/fbh-truck-teilekatalog-2022.pdf'
SECTIONS = [
    (8, 44, 'DAF', r'(?:LF|CF|XF)'),
    (46, 78, 'Iveco', 'EuroCargo|EuroTech|EuroStar|Stralis|Trakker'),
    (80, 114, 'MAN', 'TG[ALMSX]|F2000'),
    (116, 158, 'Mercedes-Benz', 'Atego|Axor|Actros|Antos|Arocs|Econic|Zetros'),
    (160, 192, 'Renault', 'Midlum|Magnum|Premium|Kerax|Serie [TKCD]'),
    (194, 222, 'Scania', 'Serie [43GPRT]|[GPRT](-Serie|,|$)'),
    (224, 252, 'Volvo', 'FH|FM|FL|FE|NH'),
]
NAMES = dict(line.split(':') for line in """Ölfilter:Масляный фильтр
Luftfilter:Воздушный фильтр
Kraftstofffilter:Топливный фильтр
Innenraumfilter:Салонный фильтр
Keilrippenriemen:Поликлиновой ремень
Riemenspanner:Натяжитель ремня
Spann-/Umlenkrolle:Ролик ремня
Wasserpumpe:Водяной насос
Thermostat:Термостат
Motorkühler (Wasserkühler):Радиатор охлаждения
Ladeluftkühler:Интеркулер
Turbolader:Турбокомпрессор
Anbau-Satz Turbolader:Монтажный комплект турбокомпрессора
Starter:Стартер
Generator:Генератор
Wischerblatt:Щётка стеклоочистителя
Wischermotor:Мотор стеклоочистителя
Lenkhelfpumpe:Насос ГУР
Lenkstangen:Продольная рулевая тяга
Spurstangen:Поперечная рулевая тяга
Kupplungs-Satz:Комплект сцепления
Schwungrad:Маховик
Kupplungsverstärker:Усилитель сцепления
Lufttrockner:Осушитель воздуха
Relaisventil:Ускорительный клапан
Mehrkreisschutzventil:Защитный клапан
Handbremsventil:Кран стояночного тормоза
Scheibenbremsbelag:Тормозные колодки
Bremstrommel:Тормозной барабан
Bremsscheibe:Тормозной диск
Bremssattel/Zuspanneinheit:Суппорт
Stossdämpfer:Амортизатор
Fahrerhausdämpfung:Подвеска кабины
Achsstreben:Реактивная тяга
Hauptscheinwerfer:Фара
Heckleuchte:Задний фонарь
Blinkleuchte:Указатель поворота
Zusatzblinkleuchte:Дополнительный указатель поворота
Nebelscheinwerfer:Противотуманная фара
Seitenmarkierungsleuchte:Габаритный фонарь""".splitlines())


def parse(text):
    rows = set()
    pages = text.split('\f')
    for start, end, make, pattern in SECTIONS:
        for page in range(start, min(end, len(pages)) + 1):
            lines = [s.strip() for s in pages[page-1].splitlines() if s.strip()]
            kind = None
            for i, line in enumerate(lines):
                if 'Art.-Nr.' in line or 'Beschreibung/Hinweise' in line:
                    kind = None
                    if i >= 3 and 'Art.-Nr.' in line and 'Fahrzeug' in line:
                        key = lines[i-3] if lines[i-1] == '–' else lines[i-1]
                        kind = NAMES.get(key)
                    continue
                if not kind:
                    continue
                cells = re.split(r'\s{2,}', line)
                if len(cells) < 2:
                    continue
                model, article = cells[-2].strip(' ,'), cells[-1]
                if not re.fullmatch(r'\d{2,4}(?:[.-]\d{1,5}){1,5}[A-Z]?', article):
                    continue
                if not re.match(pattern, model, re.I) or len(model) > 65:
                    continue
                # Preserve the source's joint designation. Never assign years from chapter covers.
                rows.add((make, model, model, '', '', '', 'Сверить исполнение по странице FBH',
                          'FBH', article, kind, URL+'#page='+str(page)))
    conflicts = collections.defaultdict(set)
    for row in rows:
        conflicts[row[8]].add(row[9])
    return sorted(r for r in rows if len(conflicts[r[8]]) == 1)


if __name__ == '__main__':
    pdf, dest = map(Path, sys.argv[1:])
    data = subprocess.check_output(['pdftotext', '-layout', str(pdf.resolve()), '-'], encoding='utf8')
    rows = parse(data)
    if len(rows) < 500 or len(set(r[0] for r in rows)) != 7:
        raise SystemExit('Incomplete source or changed layout')
    temp = dest.with_suffix('.tmp')
    temp.write_text(''.join(json.dumps(r, ensure_ascii=False)+'\n' for r in rows), encoding='utf8')
    temp.replace(dest)
    print(len(rows), len(set(r[8] for r in rows)), collections.Counter(r[0] for r in rows))
