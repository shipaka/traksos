"""Append reviewed catalogue facts to an existing reference-only shop snapshot.

Usage: python supplied_catalogues.py OLD_SHOP_DATA INPUT.jsonl.gz OUTPUT_DIR

The destination must be new. Existing items, vehicle approvals, cross-reference
tables, reserve and review rules are never rewritten. The JSONL contains only
reviewed catalogue facts; PDF pages and photographs are not distributed here.
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import shutil
import sqlite3

from pack_batch21 import hard_nontruck

BATCH = 'supplied-20261226'
SOURCES = {'tangde':85, 'topcover':114, 'wabco':148, 'sinotruk':48,
           'luzar':52, 'oe_germany':14, 'krauf':249}
# Pin the whole-PDF digests declared for this immutable supplied batch.
# A digest attests identity, not redistribution permission or fitment.
SOURCE_SHA256 = {
    'tangde':'5c1bae70ebf286944bd25b0733a4df417a155dd6fdfa88ce280d4ea8084457f1',
    'topcover':'23fb3832caf1465bcb8b02e577831876c6faca33dcf1b9cf57901835524452e7',
    'wabco':'dac576da71c4c3fd1d5efcc262cbe59339dd35c212c0f9e525812b5366a6beba',
    'sinotruk':'0f4a438eca329e3a4edf997b1ef291f8a53fde8e466d94fb6a2d801999860671',
    'luzar':'769ac4ffc68a156baeba2ccec384ccbc1a10a7c30a040262536567f2bff90a47',
    'oe_germany':'28a264252c89cec163378ff90207360c6388304370eab9dfcc77a3f5d0797422',
    'krauf':'6e530495d5dec7858fca98381f0c2ed263b074305389daf754fb353fa57fd4f4',
}
CATEGORIES = frozenset(('engine fuel cooling filtration transmission drivetrain '
    'brakes steer suspension electric sensors exhaust hydraulic cabin wheels climate '
    'trailer_axles trailer_brakes trailer_ebs trailer_suspension trailer_coupling '
    'trailer_body trailer_lights trailer_air trailer_wheels socket plug cable light '
    'fuse air fasteners bearings seals tools other').split())
PROTECTED = ('model', 'comparison13', 'constraints14', 'factory', 'paths', 'specs', 'units')
CONTROL = re.compile(r'[\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]')
VIN = re.compile(r'\b[A-HJ-NPR-Z0-9]{17}\b', re.I)
NONFREIGHT = re.compile(r'\b(?:автобус\w*|микроавтобус\w*|электробус\w*|'
    r'легковуш\w*|passenger[ -]+cars?|city[ -]+bus|bus[ -]+only|for[ -]+bus(?:es)?|'
    r'military[ -]+vehicles?)\b', re.I)


def canonical(value):
    return re.sub(r'[ ._/-]', '', value.upper())


def identity(brand, article):
    return canonical(brand.strip()), canonical(article)


def digest(data):
    return hashlib.sha256(data).hexdigest()


def json_bytes(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(',', ':')).encode()


def check_text(value, limit, required=True):
    return (isinstance(value, str) and len(value) <= limit and
            (bool(value.strip()) or not required) and not CONTROL.search(value) and
            not value.startswith(('=', '+', '-', '@')))


def validate_record(row):
    if not isinstance(row, dict) or row.get('batch_id') != BATCH:
        raise ValueError('unknown supplied catalogue batch')
    for key, limit in [('product_id',80), ('brand',80), ('article',100), ('name',2000)]:
        if not check_text(row.get(key), limit):
            raise ValueError('invalid field: '+key)
    number = canonical(row['article'])
    if (not re.fullmatch(r'[A-ZА-ЯЁ0-9+]{4,24}', number) or
            not re.search(r'\d{3}', number) or VIN.search(number)):
        raise ValueError('article is outside the current exact-number lookup contract')
    if row.get('category') not in CATEGORIES or row.get('runtime_include') is not True:
        raise ValueError('unreviewed category or runtime scope')
    if NONFREIGHT.search(row['name']) or VIN.search(row['name']):
        raise ValueError('non-freight or identifier-like title requires review')
    source = row.get('source_id')
    pages = row.get('source_pages')
    if source not in SOURCES or not isinstance(pages, list) or not pages:
        raise ValueError('missing source locator')
    if any(type(p) is not int or p < 1 or p > SOURCES[source] for p in pages):
        raise ValueError('source page outside supplied PDF')
    if row.get('source_sha256') != SOURCE_SHA256[source]:
        raise ValueError('source checksum does not match supplied batch')
    if row.get('vin_verified') is not False or row.get('references_verified_as_analogs') is not False:
        raise ValueError('reference-only records must explicitly deny verified VIN or analog claims')
    apps = row.get('applications')
    if not isinstance(apps, list):
        raise ValueError('applications must be an explicit list')
    for app in apps:
        if not isinstance(app, dict):
            raise ValueError('application must be an object')
        for field in ('make','series','model','engine','dates','limits'):
            if not check_text(app.get(field), 3000, field in ('make','series','model')):
                raise ValueError('invalid application '+field)
        if hard_nontruck(app['make'], app['series']) or NONFREIGHT.search(app['series']):
            raise ValueError('non-freight model cannot enter runtime hints')
        if re.fullmatch(r'(?:19|20)\d{2}', app['series'].strip()):
            raise ValueError('year is not a vehicle model')
    return row


def read_records(path):
    raw = gzip.decompress(path.read_bytes())
    if len(raw) > 100_000_000:
        raise ValueError('catalogue payload too large')
    rows = [validate_record(json.loads(line)) for line in raw.splitlines() if line]
    ids, keys = set(), set()
    for row in rows:
        key = identity(row['brand'], row['article'])
        if row['product_id'] in ids or key in keys:
            raise ValueError('duplicate product or manufacturer/number identity')
        ids.add(row['product_id']); keys.add(key)
    if not rows:
        raise ValueError('empty catalogue payload')
    return sorted(rows, key=lambda row: (identity(row['brand'],row['article']),row['product_id'])), digest(raw)


def open_snapshot(root, key, spec):
    raw = gzip.decompress(b''.join((root/f'{key}.{i}.gzpart').read_bytes() for i in range(spec['count'])))
    if len(raw) != spec['size'] or digest(raw) != spec['sha']:
        raise ValueError(key+' manifest mismatch')
    db = sqlite3.connect(':memory:')
    db.deserialize(raw)
    db.execute('pragma trusted_schema=off')
    db.execute('pragma temp_store=memory')
    if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
        raise ValueError(key+' SQLite integrity')
    return db, raw


def table_digest(db, table):
    quoted = '"'+table.replace('"','""')+'"'
    columns = len(db.execute('pragma table_info('+quoted+')').fetchall())
    h = hashlib.sha256()
    for row in db.execute('select * from '+quoted+' order by '+','.join(str(i+1) for i in range(columns))):
        h.update(json_bytes(row)); h.update(b'\n')
    return h.hexdigest()


def merge_rows(db, reserve, rows, payload_sha, groups, diagnostic_keys=frozenset(), batch_id=BATCH):
    """Return a report without modifying any existing item/application row."""
    db.execute('create temp table supplied_old_items as select * from items')
    db.execute('create temp table supplied_old_applications as select * from applications')
    before = {name:table_digest(db,name) for name in PROTECTED}
    db.execute('''create table if not exists supplied_catalogue_evidence(
        batch_id text not null, product_id text not null, brand text not null,
        article text not null, source_id text not null, source_pages text not null,
        record_sha256 text not null, payload_sha256 text not null,
        primary key(batch_id, product_id)) without rowid''')
    # Full facts live once in the versioned JSONL. Runtime keeps compact locators
    # and canonical record hashes, avoiding tens of MB of duplicate JSON in SQLite.
    previous = dict(db.execute('select product_id,record_sha256 from supplied_catalogue_evidence where batch_id=?',(batch_id,)))
    expected = {r['product_id']:digest(json_bytes(r)) for r in rows}
    if previous and previous != expected:
        raise ValueError('this batch already exists with different records; use an explicit revision')
    existing = defaultdict(list)
    by_number = defaultdict(set)
    for category,brand,article in db.execute('select category,brand,article from items'):
        existing[identity(brand,article)].append((category,brand,article))
        by_number[canonical(article)].add(canonical(brand))
    reserve_keys = {identity(brand,article) for brand,article in reserve.execute(
        "select m.make,d.number from directory d join makes m on m.id=d.make_id where m.scope='commercial_directory'")}
    applications = set(db.execute('select * from applications'))
    status, by_source, details, added_apps = Counter(), Counter(), [], 0
    for row in rows:
        key = identity(row['brand'],row['article'])
        old = existing.get(key, [])
        if previous:
            state = 'already_applied'
        elif old:
            state = 'existing_archive' if any(r[0] == row['category'] for r in old) else 'existing_category_conflict'
        elif key in reserve_keys:
            state = 'existing_reserve'
        elif key in diagnostic_keys:
            state = 'existing_diagnostic_reference'
        else:
            state = 'added'
            words = ' '.join((row['name'],row['brand'],row['article'],row.get('search_aliases',''))).lower().replace('ё','е')
            db.execute('insert into items values(?,?,?,?,?,?)',
                (row['category'],row['brand'],row['article'],row['name'],canonical(row['article']),words))
            existing[key] = [(row['category'],row['brand'],row['article'])]
            for app in row['applications']:
                value = tuple(app[k] for k in ('make','series','model','engine','dates','limits'))+(row['brand'],row['article'])
                if value not in applications:
                    db.execute('insert into applications values(?,?,?,?,?,?,?,?)',value)
                    applications.add(value); added_apps += 1
                groups.setdefault((app['make'],app['series']),set()).add((row['category'],row['brand'],row['article']))
            by_source[row['source_id']] += 1
        status[state] += 1
        details.append({'product_id':row['product_id'],'brand':row['brand'],'article':row['article'],
            'state':state,'same_number_other_brand':bool(by_number[canonical(row['article'])]-{key[0]}),
            'existing_categories':sorted({x[0] for x in old})})
        if not previous:
            db.execute('insert into supplied_catalogue_evidence values(?,?,?,?,?,?,?,?)',
                (batch_id,row['product_id'],row['brand'],row['article'],row['source_id'],
                 json_bytes(row['source_pages']).decode(),expected[row['product_id']],payload_sha))
    db.commit()
    for table in ('items','applications'):
        lost = db.execute(f'select count(*) from (select * from supplied_old_{table} except select * from {table})').fetchone()[0]
        if lost:
            raise ValueError('lost existing '+table)
    for name,value in before.items():
        if table_digest(db,name) != value:
            raise ValueError('protected table changed: '+name)
    return {'batch':batch_id,'payload_sha256':payload_sha,'input_records':len(rows),
        'outcomes':dict(status),'added_by_source':dict(by_source),'added_applications':added_apps,
        'protected_table_sha256':before,'old_items_preserved':True,'old_applications_preserved':True,
        'new_vin_approvals':0,'new_analog_links':0,'new_prices':0,'new_stock_records':0,
        'details':details}


def pack(root, source, out):
    if out.exists():
        raise FileExistsError(out)
    manifest = json.loads((root/'manifest.json').read_text())
    protected_files = ('review.json.gz',*(f'reserve.{i}.gzpart' for i in range(manifest['reserve']['count'])))
    protected_bytes = {name:(root/name).read_bytes() for name in protected_files}
    db, initial_raw = open_snapshot(root,'index',manifest['index'])
    reserve,_ = open_snapshot(root,'reserve',manifest['reserve'])
    old_models = json.loads(gzip.decompress((root/'models.json.gz').read_bytes()))
    if old_models['index'] != manifest['index']['sha']:
        raise ValueError('model index does not match current snapshot')
    groups = {(make,series):{tuple(r) for r in values} for make,series,values in old_models['groups']}
    rows, payload_sha = read_records(source)
    diagnostic_keys = set()
    diagnostic_path = root/'diagnostic-references.json'
    if diagnostic_path.exists():
        diagnostic = json.loads(diagnostic_path.read_text())
        if diagnostic.get('version') != 1 or diagnostic.get('scope') != 'civilian-trailer-diagnostic-exact-reference-only':
            raise ValueError('unsupported diagnostic reference snapshot')
        diagnostic_keys = {identity(r['brand'],r['article']) for r in diagnostic['entries']}
    report = merge_rows(db,reserve,rows,payload_sha,groups,diagnostic_keys)
    if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
        raise ValueError('output SQLite integrity')
    raw = db.serialize()
    sha = digest(raw)
    model_payload = {'index':sha,'groups':[[make,series,sorted(values)] for (make,series),values in sorted(groups.items())]}
    model_bytes = json_bytes(model_payload)
    if len(model_bytes) > 16_000_000:
        raise ValueError('model payload exceeds existing runtime limit')
    existing_triples = set(db.execute('select category,brand,article from items'))
    if any(tuple(r) not in existing_triples for _,_,rs in model_payload['groups'] for r in rs):
        raise ValueError('model hint does not reference an actual item')
    report.update({'index_sha256_before':manifest['index']['sha'],'index_sha256_after':sha,
        'items_after':db.execute('select count(*) from items').fetchone()[0],
        'applications_after':db.execute('select count(*) from applications').fetchone()[0],
        'model_groups_after':len(groups),'models_uncompressed_bytes':len(model_bytes)})
    out.mkdir(parents=True,exist_ok=False)
    for path in root.iterdir():
        if path.is_file() and not re.fullmatch(r'index\.\d+\.gzpart',path.name) and path.name not in ('manifest.json','models.json.gz','supplied-catalogues-report.json'):
            shutil.copyfile(path,out/path.name)
    compressed = gzip.compress(raw,compresslevel=5,mtime=0)
    chunks = [compressed[i:i+900000] for i in range(0,len(compressed),900000)]
    for i,chunk in enumerate(chunks):
        (out/f'index.{i}.gzpart').write_bytes(chunk)
    manifest['index'] = {'count':len(chunks),'sha':sha,'size':len(raw)}
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    (out/'models.json.gz').write_bytes(gzip.compress(model_bytes,compresslevel=9,mtime=0))
    for name in protected_files:
        if protected_bytes[name] != (out/name).read_bytes():
            raise ValueError('protected file changed: '+name)
    db.close(); reserve.close()
    (out/'supplied-catalogues-report.json').write_text(json.dumps(report,ensure_ascii=False,indent=2)+'\n')
    return report


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    for name in ('baseline','source','output'):
        parser.add_argument(name,type=Path)
    args = parser.parse_args()
    report = pack(args.baseline,args.source,args.output)
    print(json.dumps({k:v for k,v in report.items() if k != 'details'},ensure_ascii=False,indent=2))
