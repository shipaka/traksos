"""Append the reviewed-20261228-r4 catalogue batch to an immutable shop snapshot.

Usage: reviewed_catalogues.py BASELINE APPROVED_JSONL SOURCE_REGISTRY_JSONL OUTPUT

APPROVED_JSONL has one object per accepted manufacturer and exact article:
batch_id, product_id, brand, article, name, category, runtime_include=true,
vin_verified=false, references_verified_as_analogs=false, source_id,
source_pages, source_sha256 (required for PDF), evidence_refs and applications.
source_id identifies a registry entry and is also listed in evidence_refs.
source_pages uses one-based PDF pages. For a primary web page use [] and
omit source_sha256 or set it to null. Optional search_aliases is a string.
Each application has make, series, model, engine, dates, limits and scope
(truck, trailer or freight_lcv). Use [] for a source-only SKU.

SOURCE_REGISTRY_JSONL has one object per source:
- PDF: id, kind="pdf", url, publisher, sha256, pages (list of cited PDF pages).
- Web: id, kind="manufacturer_page", url, publisher, locator, facts (list
  of reviewed text extracts), snapshot_kind="extracted_facts".
The registry digest identifies the reviewed extracts and PDF declarations.
It is not a hash of a full web page or proof of its subsequent availability.

OUTPUT must be new. Protected data and separate exact-reference tables remain
byte-for-byte as supplied by BASELINE, and existing item rows are retained.
"""
from argparse import ArgumentParser
from collections import Counter, defaultdict
from contextlib import closing
import gzip
import json
from pathlib import Path
import re
import shutil
from urllib.parse import urlsplit

from supplied_catalogues import (
    CATEGORIES, NONFREIGHT, VIN, check_text, digest, hard_nontruck,
    identity, json_bytes, merge_rows, open_snapshot,
)

BATCH = 'reviewed-20261228-r4'
REPORT = 'reviewed-catalogues-r4-report.json'
SCOPES = {'truck', 'trailer', 'freight_lcv'}
APP_FIELDS = ('make', 'series', 'model', 'engine', 'dates', 'limits')
ROW_FIELDS = {
    'batch_id', 'product_id', 'brand', 'article', 'name', 'category',
    'runtime_include', 'vin_verified', 'references_verified_as_analogs',
    'source_id', 'source_pages', 'source_sha256', 'evidence_refs',
    'applications', 'search_aliases',
}
HEX_DIGEST = re.compile(r'[0-9a-f]{64}')
YEAR = re.compile(r'(?:19|20)\d{2}(?:\s*[-–—/]\s*(?:(?:19|20)\d{2})?|\+)?')
NONFREIGHT_APP = re.compile(
    r'\b(?:bus(?:es)?|mini[ -]?bus(?:es)?|coach(?:es)?|passenger|sedan|'
    r'легков(?:ой|ая|ые|ых)|минивэн\w*|седан\w*|MPV)\b', re.I,
)
EXACT_FILES = {
    'diagnostic-references.json': (
        'civilian-trailer-diagnostic-exact-reference-only', 'existing_diagnostic_reference'),
    'supplied-exact-references.json': (
        'commercial-exact-reference-only', 'existing_supplied_exact_reference'),
}


def required_text(value, limit, field, required=True):
    if not check_text(value, limit, required):
        raise ValueError(f'invalid {field}')


def read_jsonl(path):
    with path.open(encoding='utf-8') as stream:
        return [json.loads(line) for line in stream if line.strip()]


def secure_url(value):
    required_text(value, 2048, 'source URL')
    url = urlsplit(value)
    if (url.scheme != 'https' or not url.hostname or url.username is not None
            or url.password is not None or any(c.isspace() or c == '\\' for c in value)):
        raise ValueError('source URL must be HTTPS without credentials')


def pages_list(pages, required):
    if (not isinstance(pages, list) or (required and not pages)
            or any(type(page) is not int or page < 1 for page in pages)
            or len(set(pages)) != len(pages)):
        raise ValueError('invalid source pages')


def load_registry(path):
    registry = {}
    common = {'id', 'kind', 'url', 'publisher'}
    for source in read_jsonl(path):
        if not isinstance(source, dict):
            raise ValueError('source must be an object')
        required_text(source.get('id'), 120, 'source id')
        required_text(source.get('publisher'), 300, 'source publisher')
        secure_url(source.get('url'))
        key = source['id']
        if key in registry:
            raise ValueError('duplicate source id')
        kind = source.get('kind')
        if kind == 'pdf':
            if set(source) != common | {'sha256', 'pages'}:
                raise ValueError('invalid PDF source fields')
            if not isinstance(source['sha256'], str) or not HEX_DIGEST.fullmatch(source['sha256']):
                raise ValueError('invalid PDF source checksum')
            pages_list(source['pages'], required=True)
        elif kind == 'manufacturer_page':
            if set(source) != common | {'locator', 'facts', 'snapshot_kind'}:
                raise ValueError('invalid manufacturer page source fields')
            required_text(source['locator'], 2000, 'manufacturer page locator')
            if source['snapshot_kind'] != 'extracted_facts' or not isinstance(source['facts'], list) or not source['facts']:
                raise ValueError('missing extracted manufacturer facts')
            for fact in source['facts']:
                required_text(fact, 4000, 'manufacturer fact')
        else:
            raise ValueError('unknown source kind')
        registry[key] = source
    if not registry:
        raise ValueError('empty source registry')
    return registry, digest(json_bytes(registry))


def validate_app(app):
    if not isinstance(app, dict) or set(app) != set(APP_FIELDS) | {'scope'}:
        raise ValueError('invalid application fields')
    if not isinstance(app['scope'], str) or app['scope'] not in SCOPES:
        raise ValueError('application scope must be truck, trailer, or freight_lcv')
    for field in APP_FIELDS:
        value = app[field]
        required_text(value, 3000, 'application ' + field, field in ('make', 'series', 'model'))
        if VIN.search(value) or NONFREIGHT.search(value) or NONFREIGHT_APP.search(value):
            raise ValueError('non-freight or identifier-like application')
    for field in ('series', 'model'):
        if hard_nontruck(app['make'], app[field]):
            raise ValueError('non-freight application')
        if YEAR.fullmatch(app[field].strip()):
            raise ValueError('year is not a vehicle model')


def validate_record(row, registry):
    if not isinstance(row, dict) or set(row) - ROW_FIELDS or row.get('batch_id') != BATCH:
        raise ValueError('invalid reviewed batch or record fields')
    for field, limit in (('product_id', 80), ('brand', 80), ('article', 100), ('name', 2000)):
        required_text(row.get(field), limit, field)
    _, number = identity(row['brand'], row['article'])
    if (not re.fullmatch(r'[A-ZА-Я0-9+]{4,24}', number) or
            not re.search(r'\d{3}', number) or VIN.search(number)):
        raise ValueError('article is outside the current exact-number lookup contract')
    category = row.get('category')
    if not isinstance(category, str) or category not in CATEGORIES or row.get('runtime_include') is not True:
        raise ValueError('unreviewed category or runtime scope')
    if row.get('vin_verified') is not False or row.get('references_verified_as_analogs') is not False:
        raise ValueError('invalid reference-only flags')
    aliases = row.get('search_aliases', '')
    required_text(aliases, 2000, 'search aliases', required=False)
    for value in (row['name'], aliases):
        if VIN.search(value) or NONFREIGHT.search(value) or NONFREIGHT_APP.search(value):
            raise ValueError('non-freight or identifier-like title or search aliases')
    source_id = row.get('source_id')
    refs = row.get('evidence_refs')
    if (not isinstance(source_id, str) or not isinstance(refs, list)
            or any(not isinstance(ref, str) or ref not in registry for ref in refs)
            or source_id not in refs or len(set(refs)) != len(refs)):
        raise ValueError('invalid or unknown evidence references')
    source = registry[source_id]
    pages = row.get('source_pages')
    pages_list(pages, required=source['kind'] == 'pdf')
    if source['kind'] == 'pdf':
        if row.get('source_sha256') != source['sha256'] or not set(pages) <= set(source['pages']):
            raise ValueError('record PDF checksum or source page differs from registry')
    elif pages or row.get('source_sha256') is not None:
        raise ValueError('web source requires empty pages without a PDF checksum')
    apps = row.get('applications')
    if not isinstance(apps, list):
        raise ValueError('applications must be an explicit list')
    for app in apps:
        validate_app(app)


def load_records(path, registry, registry_sha):
    rows = read_jsonl(path)
    if not rows:
        raise ValueError('empty reviewed batch')
    ids, keys = set(), set()
    for row in rows:
        validate_record(row, registry)
        key = identity(row['brand'], row['article'])
        if row['product_id'] in ids or key in keys:
            raise ValueError('duplicate product or manufacturer/number identity')
        ids.add(row['product_id'])
        keys.add(key)
        # Feed the proof digest into the legacy per-record evidence hash.
        row['source_registry_sha256'] = registry_sha
    rows.sort(key=lambda row: row['product_id'])
    return rows, digest(json_bytes(rows))


def exact_protections(root):
    protected, counts = {}, {}
    for filename, (scope, state) in EXACT_FILES.items():
        path = root / filename
        if not path.exists():
            continue
        data = json.loads(path.read_bytes())
        if data.get('version') != 1 or data.get('scope') != scope or not isinstance(data.get('entries'), list):
            raise ValueError(f'unsupported exact-reference snapshot: {filename}')
        counts[filename] = len(data['entries'])
        for entry in data['entries']:
            required_text(entry.get('brand'), 100, 'exact-reference brand')
            aliases = entry.get('aliases', [])
            if not isinstance(aliases, list):
                raise ValueError(f'invalid aliases in exact-reference snapshot: {filename}')
            for spelling in [entry.get('article'), *aliases]:
                required_text(spelling, 100, 'exact-reference article')
                protected.setdefault(identity(entry['brand'], spelling), state)
    return protected, counts


def merge_reviewed(db, reserve, rows, payload_sha, groups, exact_keys):
    # Use original spellings only for an unambiguous single archive node.
    archive = defaultdict(list)
    for category, brand, article in db.execute('select category,brand,article from items'):
        archive[identity(brand, article)].append((category, brand, article))
    report = merge_rows(db, reserve, rows, payload_sha, groups, exact_keys, batch_id=BATCH)
    states, added_existing, added_new = Counter(), 0, 0
    for row, detail in zip(rows, report['details'], strict=True):
        key = identity(row['brand'], row['article'])
        old = archive.get(key, [])
        state = detail['state']
        added = 0
        if state != 'already_applied':
            if key in exact_keys:
                state = exact_keys[key]
            elif len(old) > 1:
                state = 'existing_ambiguous_archive'
            elif state == 'existing_archive':
                category, brand, article = old[0]
                old_apps = set(db.execute(
                    'select * from applications where brand=? and article=?', (brand, article)))
                for app in row['applications']:
                    value = tuple(app[field] for field in APP_FIELDS) + (brand, article)
                    if value not in old_apps:
                        db.execute('insert into applications values(?,?,?,?,?,?,?,?)', value)
                        old_apps.add(value)
                        added += 1
                    groups.setdefault((app['make'], app['series']), set()).add((category, brand, article))
                added_existing += added
            elif state == 'added':
                added = len({tuple(app[field] for field in APP_FIELDS) for app in row['applications']})
                added_new += added
        detail.update(state=state, added_applications=added, evidence_refs=row['evidence_refs'])
        states[state] += 1
    if report['added_applications'] != added_new:
        raise ValueError('unexpected new-item application count')
    db.commit()
    report.update(outcomes=dict(states), added_applications=added_new + added_existing,
                  added_applications_to_new=added_new, added_applications_to_existing=added_existing)
    return report


def pack(root, source, registry_path, out):
    if out.exists():
        raise FileExistsError(out)
    registry, registry_sha = load_registry(registry_path)
    rows, payload_sha = load_records(source, registry, registry_sha)
    exact_keys, exact_counts = exact_protections(root)
    manifest = json.loads((root / 'manifest.json').read_bytes())
    original_models = (root / 'models.json.gz').read_bytes()
    old_models = json.loads(gzip.decompress(original_models))
    if old_models['index'] != manifest['index']['sha']:
        raise ValueError('model index does not match current snapshot')
    groups = {(make, series): {tuple(item) for item in items} for make, series, items in old_models['groups']}
    protected_names = [
        'review.json.gz', *(f'reserve.{i}.gzpart' for i in range(manifest['reserve']['count'])),
        *exact_counts,
    ]
    protected_hashes = {name: digest((root / name).read_bytes()) for name in protected_names}
    db, initial_raw = open_snapshot(root, 'index', manifest['index'])
    with closing(db):
        reserve, _ = open_snapshot(root, 'reserve', manifest['reserve'])
        with closing(reserve):
            before_items = db.execute('select count(*) from items').fetchone()[0]
            before_apps = db.execute('select count(*) from applications').fetchone()[0]
            report = merge_reviewed(db, reserve, rows, payload_sha, groups, exact_keys)
        after_items = db.execute('select count(*) from items').fetchone()[0]
        after_apps = db.execute('select count(*) from applications').fetchone()[0]
        if after_items - before_items != report['outcomes'].get('added', 0) or after_apps - before_apps != report['added_applications']:
            raise ValueError('reviewed import counts disagree with index')
        if db.execute('pragma integrity_check').fetchall() != [('ok',)]:
            raise ValueError('output SQLite integrity')
        repeated = report['outcomes'] == {'already_applied': len(rows)}
        raw = initial_raw if repeated else db.serialize()
        sha = digest(raw)
        model_payload = {'index': sha, 'groups': [
            [make, series, sorted(items)] for (make, series), items in sorted(groups.items())]}
        model_bytes = json_bytes(model_payload)
        if len(model_bytes) > 16_000_000:
            raise ValueError('model payload exceeds existing runtime limit')
        existing_triples = set(db.execute('select category,brand,article from items'))
        if any(tuple(item) not in existing_triples for _, _, items in model_payload['groups'] for item in items):
            raise ValueError('model hint does not reference an actual item')

    report.update(
        source_registry_sha256=registry_sha, exact_reference_counts=exact_counts,
        preserved_file_sha256=protected_hashes, index_sha256_before=manifest['index']['sha'],
        index_sha256_after=sha, items_before=before_items, items_after=after_items,
        applications_before=before_apps, applications_after=after_apps,
        model_groups_after=len(groups), models_uncompressed_bytes=len(model_bytes),
    )
    out.mkdir(parents=True, exist_ok=False)
    for path in root.iterdir():
        if not path.is_file() or path.name == REPORT:
            continue
        if repeated or (path.name not in ('manifest.json', 'models.json.gz')
                        and not re.fullmatch(r'index\.\d+\.gzpart', path.name)):
            shutil.copyfile(path, out / path.name)
    if not repeated:
        compressed = gzip.compress(raw, compresslevel=5, mtime=0)
        chunks = [compressed[i:i + 900_000] for i in range(0, len(compressed), 900_000)]
        for i, chunk in enumerate(chunks):
            (out / f'index.{i}.gzpart').write_bytes(chunk)
        manifest['index'] = {'count': len(chunks), 'sha': sha, 'size': len(raw)}
        (out / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n')
        (out / 'models.json.gz').write_bytes(gzip.compress(model_bytes, compresslevel=9, mtime=0))
    if any(digest((out / name).read_bytes()) != sha for name, sha in protected_hashes.items()):
        raise ValueError('protected file changed')
    (out / REPORT).write_text(json.dumps(report, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    return report


if __name__ == '__main__':
    parser = ArgumentParser(description=__doc__)
    for arg in ('baseline', 'approved_jsonl', 'source_registry_jsonl', 'output'):
        parser.add_argument(arg, type=Path)
    args = parser.parse_args()
    report = pack(args.baseline, args.approved_jsonl, args.source_registry_jsonl, args.output)
    print(json.dumps({key: value for key, value in report.items() if key != 'details'}, ensure_ascii=False, indent=2))
