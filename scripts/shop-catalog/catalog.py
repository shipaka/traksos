"""Private CSV to TrakSOS reference catalog. No network unless --origin is supplied."""
import argparse
import csv
import json
import os
from collections import Counter, defaultdict
from http.client import HTTPSConnection
from pathlib import Path
from urllib.parse import urlsplit

ROUTE = '/api/admin/shop/catalog/import'
RULES = {
    'brakes': 'ТОРМОЗ КОЛОДК СУППОРТ ЭНЕРГОАКК BRAKE CALIPER',
    'filtration': 'ФИЛЬТР FILTER',
    'cooling': 'COOLING RADIATOR INTERCOOLER ОХЛАЖД ВЕНТИЛЯТОР РАДИАТОР ИНТЕРКУЛЕР ТЕРМОСТАТ',
    'transmission': 'СЦЕПЛЕН КПП CLUTCH GEARBOX TRANSMISSION МАХОВИК',
    'suspension': 'ПОДВЕСК РЕССОР АМОРТИЗ SPRING SHOCK SUSPENSION',
    'steer': 'РУЛЕВ ГУР STEERING',
    'air': 'ПНЕВМ РЕСИВЕР ОСУШИТЕЛ ВОЗДУХА COMPRESSOR',
    'sensors': 'SENSOR ДАТЧИК',
    'cabin': 'КАБИН CABIN MIRROR DOOR',
    'electric': 'ГЕНЕРАТОР СТАРТЕР ALTERNATOR STARTER',
    'light': 'ФАРА ФОНАРЬ HEADLAMP',
    'engine': 'ДВИГАТЕЛ ГБЦ ФОРСУН ENGINE ПОРШЕНЬ PISTON TURBO CAMSHAFT CRANKSHAFT CYLINDER INJECTOR РЕМНЯ РЕМЕНЬ',
    'fuel': 'FUEL ТОПЛИВН',
    'drivetrain': 'DRIVE-SHAFT DIFFERENTIAL',
    'hydraulic': 'HYDRAULIC',
    'wheels': 'СТУПИЦ WHEEL',
    'exhaust': 'ВЫПУСКНО EXHAUST',
    'seals': 'УПЛОТНИТ САЛЬНИК ПРОКЛАДК GASKET',
}


def category(name):
    upper = name.upper()
    for key, phrases in (
        ('steer', ('DRAG LINK', 'KING PIN', 'ШКВОРН')),
        ('suspension', ('TORQUE ROD', 'STABILISER', 'V-STAY')),
        ('brakes', ('SLACK ADJUSTER',)),
        ('cooling', ('FAN IMPELLER', 'WATER PUMP', 'THERMOSTAT', 'ВОДЯНОЙ НАСОС')),
        ('transmission', ('ПГУ', 'СИНХРОНИЗАТОР')),
        ('air', ('AIR FITTING', 'УСКОРИТЕЛЬНЫЙ КЛАПАН')),
        ('cabin', ('BUMPER', 'BODY PART', 'CAB TILT')),
        ('engine', ('POLY-V BELT', 'BELT TENSIONER', 'РАСПРЕДЕЛИТЕЛЬНЫЙ ВАЛ', 'МАСЛЯНЫЙ НАСОС')),
    ):
        if any(phrase in upper for phrase in phrases):
            return key
    if 'TIE ROD' in upper:
        return 'steer'
    if 'AIR DRYER' in upper or 'AIR COMPRESSOR' in upper:
        return 'air'
    if upper in ('ABS ПРИЦЕПА', 'EBS ПРИЦЕПА'):
        return 'trailer_ebs'
    if upper == 'ТОРМОЗА ПРИЦЕПА':
        return 'trailer_brakes'
    if upper == 'ПОДВЕСКА ПРИЦЕПА':
        return 'trailer_suspension'
    for key, words in RULES.items():
        if any(word in upper for word in words.split()):
            return key
    return 'other'


def read(path, fields):
    with path.open(encoding='utf-8-sig', newline='') as f:
        reader = csv.DictReader(f, delimiter=';')
        if reader.fieldnames != fields.split():
            raise ValueError(f'Unexpected header: {path.name}')
        for row in reader:
            if None in row or None in row.values():
                raise ValueError(f'{path.name}:{reader.line_num}')
            yield row


def prepare(folder):
    products = defaultdict(set)
    counts, excluded = Counter(), Counter()
    for r in read(folder/'part.csv', 'brand article kind source'):
        brand, article, title, source = (' '.join(x.split()) for x in r.values())
        url = urlsplit(source)
        if not (1 <= len(brand) <= 80 and 2 <= len(article) <= 100 and
                2 <= len(title) <= 120 and url.scheme == 'https' and url.hostname
                and not url.username and not url.query and len(source) <= 300):
            raise ValueError('Invalid part or source')
        products[brand.upper(), article.upper()].add((brand, article, title, source))
    if not products:
        raise ValueError('Empty catalog')
    grouped = defaultdict(list)
    for identity, records in sorted(products.items()):
        brand, article, name, url = min(records)
        if brand.startswith('Каталог ') or brand == 'FBH':
            excluded['catalog_number_only'] += 1
            continue
        if len({r[:3] for r in records}) != 1:
            excluded['ambiguous'] += 1
            continue
        if brand == 'WABCO':
            # The WABCO page index provides a section, not the name of a specific part.
            excluded['section_only'] += 1
            continue
        cat = category(name)
        if brand == 'KLÖTZE TECHNIC' and name.endswith(' пневмокомпрессора'):
            cat = 'air'
        if brand == 'KURPAR':
            for word, group in [('СТАБИЛИЗАТОР', 'suspension'), ('КАБИН', 'cabin'),
                                ('МАСЛОЗАЛИВ', 'engine'), ('ДИФФЕРЕНЦИАЛ', 'drivetrain'),
                                ('ВОДЯНАЯ ТРУБКА', 'cooling')]:
                if word in name.upper():
                    cat = group
                    break
        counts[cat] += 1
        # Keep page-level provenance in CSV but batch by document for the admin API.
        if brand in ('MARSHALL', 'ERQO', 'Eurosanparts', 'ALP', 'VTP', 'KLÖTZE TECHNIC') and urlsplit(url).fragment.startswith('page='):
            url = url.split('#', 1)[0]
        grouped[brand, url].append(dict(brand=brand, article=article, name=name, category=cat))
    batches = []
    for (brand, url), rows in sorted(grouped.items()):
        for i in range(0, len(rows), 200):
            batches.append(dict(sourceNote=url, rows=rows[i:i+200]))
    coverage = dict(categories=dict(counts), held=dict(excluded), batches=len(batches),
                    candidates=sum(counts.values()), with_description_or_section=len(products))
    for file, fields in [('fit','make series model engine dates kw limits brand article kind source'),
                         ('xref','oe_brand oe_number brand article source'),
                         ('comparison','catalog_make ref_number brand article relation source')]:
        per_make = Counter()
        models = defaultdict(set)
        for row in read(folder/(file+'.csv'), fields):
            per_make[row[fields.split()[0]]] += 1
            if file == 'fit':
                models[row['make'], row['series']].add((row['brand'], row['article']))
        if models:
            coverage['series'] = {}
            for (make, series), pairs in models.items():
                coverage['series'].setdefault(make, {})[series] = len(pairs)
        coverage[file] = dict(per_make)
    return batches, coverage


def request(origin, token, body):
    u = urlsplit(origin)
    if (u.scheme != 'https' or not u.hostname or u.username is not None
            or u.query or u.fragment or u.path not in ('', '/')):
        raise ValueError('Expected an HTTPS origin without a path')
    conn = HTTPSConnection(u.hostname, u.port, timeout=60)
    try:
        conn.request('POST', ROUTE, json.dumps(body).encode(), {
            'Content-Type': 'application/json', 'Authorization': 'Bearer '+token})
        res = conn.getresponse()
        if res.status != 200:
            raise RuntimeError(f'Import stopped: HTTP {res.status}')
        return json.load(res)
    finally:
        conn.close()


def submit(batches, send, apply=False):
    for dry in ([True, False] if apply else [True]):
        for n, batch in enumerate(batches, 1):
            result = send(dict(batch, dryRun=dry, rightsConfirmed=True))
            if (result.get('dryRun') is not dry or result.get('published') != 0
                    or result.get('processed') != len(batch['rows'])):
                raise RuntimeError(f'Unexpected response at batch {n}')
            if dry and result.get('existingRows') != 0:
                raise RuntimeError(f'Existing entries in batch {n}. Review overlaps before writing.')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('folder', type=Path)
    parser.add_argument('--origin')
    parser.add_argument('--brand')
    parser.add_argument('--rights-confirmed', action='store_true')
    parser.add_argument('--apply', action='store_true')
    args = parser.parse_args()
    batches, coverage = prepare(args.folder)
    if args.origin is None:
        if args.apply or args.rights_confirmed or args.brand:
            parser.error('Network options require --origin')
        print(json.dumps(coverage, ensure_ascii=False, sort_keys=True, indent=2))
        return
    if not args.rights_confirmed or not args.brand:
        parser.error('Specify --brand and confirm rights for that source')
    selected = [b for b in batches if b['rows'][0]['brand'] == args.brand]
    if not selected:
        parser.error('No eligible rows')
    token = os.environ['TRAKSOS_ADMIN_TOKEN']
    submit(selected, lambda b: request(args.origin, token, b), args.apply)
    print('Batches:', len(selected), 'apply:', args.apply)


if __name__ == '__main__':
    main()
