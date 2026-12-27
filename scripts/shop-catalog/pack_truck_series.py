"""Append confirmed catalogue series to general search.

Usage: python pack_truck_series.py SHOP_DATA CATALOG_13_DB OUTPUT_DIR
"""
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys

from pack_batch21 import SOURCE_SHA
from supplied_catalogues import CATEGORIES, digest, identity, json_bytes, open_snapshot

# Printed publications in Catalog-13. Exclude bus editions even when a
# printed series name (e.g. Scania 4-SERIES) looks like a truck series.
CATALOGUES = {
    'DAF': {12}, 'Iveco': {16, 17}, 'MAN': {19, 20},
    'Mercedes-Benz': {21, 22, 23, 26, 27}, 'Renault': {28, 29, 30},
    'Scania': {1, 2, 5, 6}, 'Volvo': {9, 10, 11},
    'Fiat': {13}, 'Ford': {14},
}
FORMATS = {
    'DAF': r'\d{6,7}', 'Iveco': r'\d{6,9}', 'MAN': r'\d{11}',
    'Mercedes-Benz': r'A?\d{10}', 'Renault': r'(?:50|74|77)\d{8}',
    'Scania': r'\d{6,7}', 'Volvo': r'\d{6,8}',
}
LABELS = {
    ('Scania', 1): '2 / 3', ('Scania', 2): '4 (94-164)',
    ('Scania', 5): 'L / P / G / R / S', ('Scania', 6): 'P / G / R / T',
}


def enrich(root, source, out):
    if out.exists():
        raise FileExistsError(out)
    with source.open('rb') as raw:
        if hashlib.file_digest(raw, 'sha256').hexdigest() != SOURCE_SHA:
            raise ValueError('unsupported source snapshot')
    manifest = json.loads((root / 'manifest.json').read_text())
    db, previous = open_snapshot(root, 'index', manifest['index'])
    reserve, _ = open_snapshot(root, 'reserve', manifest['reserve'])
    old_models = json.loads(gzip.decompress((root / 'models.json.gz').read_bytes()))
    if old_models['index'] != manifest['index']['sha']:
        raise ValueError('model index checksum')
    groups = {(make, series): {tuple(row) for row in rows}
              for make, series, rows in old_models['groups']}

    parts = defaultdict(set)
    for category, brand, article in db.execute('select category,brand,article from items'):
        parts[identity(brand, article)].add((category, brand, article))
    sections = defaultdict(set)
    owners = defaultdict(set)
    dt_references = defaultdict(set)
    for number, make, brand, article in db.execute('select * from comparison13'):
        key = identity(make, number)
        owners[key[1]].add(key[0])
        if brand == 'Diesel Technic':
            dt_references[key].add(identity(brand, article))
        sections[key].update(row[0] for row in parts[identity(brand, article)] if row[0] != 'other')
    with sqlite3.connect(source.resolve().as_uri() + '?mode=ro', uri=True) as evidence:
        collisions = {identity(make, number) for make, number in
                      evidence.execute('select make,number from collision')}
        candidates = defaultdict(set)
        confirmed_references = set()
        for make, series, category, number, dt, catalog in evidence.execute("""
            select make,model,category,number,dt,catalog from oe_models
            union
            select make,'',category,number,dt,catalog from oe_series where make='Scania'
        """):
            if catalog not in CATALOGUES.get(make, ()):
                continue
            series = series or LABELS.get((make, catalog))
            if not series or category not in CATEGORIES or category == 'other':
                continue
            key = identity(make, number)
            if key in collisions or sections[key] - {category}:
                continue
            dt_key = identity('Diesel Technic', dt)
            dt_categories = {row[0] for row in parts[dt_key]}
            if dt_categories != {category}:
                continue
            candidates[key].add((make, number, category, series, catalog))
            if dt_key in dt_references[key]:
                confirmed_references.add(key)

    additions = []
    applications = set()
    linked = Counter()
    for key, rows in sorted(candidates.items()):
        categories = {row[2] for row in rows}
        if len(categories) != 1:
            continue
        category = next(iter(categories))
        make, number = min((m, n) for m, n, *_ in rows)
        matches = parts[key]
        if len(matches) == 1 and next(iter(matches))[0] == category:
            item = next(iter(matches))
        elif (not matches and key in confirmed_references and make in FORMATS and re.fullmatch(FORMATS[make], number)
              and owners[number] == {key[0]} and sections[key] == {category}):
            reserve_section = reserve.execute(
                'select category from reference where make=? and number=?', (make, number)).fetchone()
            if reserve_section and reserve_section[0] not in ('other', category):
                continue
            item = (category, make, number)
            additions.append((*item, '', number, f'{make.lower()} {number.lower()}'))
        else:
            continue
        for make, _, _, series, catalog in sorted(rows):
            members = groups.setdefault((make, series), set())
            if item in members:
                continue
            members.add(item)
            linked[make] += 1
            applications.add((make, series, series, '', '',
                              f'Серия по каталогу DT №{catalog}', item[1], item[2]))

    db.executemany('insert into items values(?,?,?,?,?,?)', additions)
    db.executemany('insert into applications values(?,?,?,?,?,?,?,?)', sorted(applications))
    db.commit()
    if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
        raise ValueError('invalid result database')
    raw = db.serialize() if additions or applications else previous
    sha = digest(raw)
    model_bytes = json_bytes({
        'index': sha, 'groups': [[m, s, sorted(values)] for (m, s), values in sorted(groups.items())],
    })
    if len(model_bytes) > 16_000_000:
        raise ValueError('model search exceeds runtime limit')
    compressed = gzip.compress(raw, compresslevel=5, mtime=0)
    chunks = [compressed[i:i+900000] for i in range(0, len(compressed), 900000)]
    out.mkdir(parents=True, exist_ok=False)
    for i, chunk in enumerate(chunks):
        (out / f'index.{i}.gzpart').write_bytes(chunk)
    manifest['index'] = {'count': len(chunks), 'sha': sha, 'size': len(raw)}
    (out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
    (out / 'models.json.gz').write_bytes(gzip.compress(model_bytes, mtime=0))
    print(json.dumps({
        'items_added': len(additions), 'items_by_make': Counter(row[1] for row in additions),
        'series_links_added': sum(linked.values()), 'links_by_make': linked,
        'items_with_new_links': len({row[-2:] for row in applications}),
        'items_total': db.execute('select count(*) from items').fetchone()[0],
        'chunks': len(chunks),
    }, ensure_ascii=False))
    db.close()
    reserve.close()


if __name__ == '__main__':
    enrich(*map(Path, sys.argv[1:]))
