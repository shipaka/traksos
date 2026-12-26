"""Clean the truck-only runtime snapshot in an isolated output directory.

Usage: python pack_batch21.py OLD_SHOP_DATA CATALOG_13_DB OUTPUT_DIR

Inputs are immutable. Catalog 13 and the prior manifest are used to prove
that mixed-source manufacturer parts are not dropped when a surviving
application exists. This does not import the private OE lookup, create
new articles, change any VIN decisions, or contact a provider.
"""
from collections import Counter, defaultdict
import gzip
import hashlib
import json
from pathlib import Path
import re
import sqlite3
import sys

SOURCE_SHA = 'b52322c00b783cbeae110b4d3b6d36e81c9003958a2a3af409911ec9e559ad27'
PREVIOUS_INDEX = 'dfdebdc88c813538248f712b699c2a305ccb86d064b17ee4255ac3484ba01a55'
PREVIOUS_RESERVE = '51188969797aaa868b07b2eb21cafd30a3ad4fc1dca4f2f06ad9fe4f94752d0d'
PREVIOUS_MODELS = 'a66f290081b412d75e2f8298e3ebd955090c468bf28dc2f07b11f10f8c95491b'
PREVIOUS_REVIEW = '1f3871bccccfd47834646e3563ce038c1432358b71ddfeb0eaeeb29d3151def6'
BUS_MAKES = frozenset(('IVECO BUS', 'SETRA', 'BOVA', 'AUWÄRTER', 'NEOPLAN',
                      'IKARUS', 'IRISBUS', 'EVOBUS', 'VAN HOOL'))
BUS_GROUPS = frozenset(('Buses', 'Latin America Buses'))
COMMERCIAL_GROUPS = frozenset(('Trucks', 'European Trucks', 'North America Trucks',
    'Mexican Trucks', 'European Trucks, Vans', 'Trucks, Vans', 'South America Trucks, Vans'))
# Explicit bus / passenger designations only. Do not equate light commercial
# vans (e.g. Ducato, Daily, Transit, Sprinter) with passenger cars.
HARD = {
    'ISUZU': r'^TROOPER(?:\s|$)',
    'NISSAN': r'^CIVILIAN(?:\s|$)',
    'MITSUBISHI': r'^ROSA(?:\s|$)',
    'MERCEDES-BENZ': r'^(?:CITARO|TRAVEGO|TOURISMO|INTEGRO|CONECTO)(?:\s|$)|^O\s?[3456]\d{2}(?:\b|[A-Z])|^SPRINTER\b.*\bPASSAGEIRO\b',
    'VOLVO': r'^B\s?\d{1,4}(?:\b|[A-Z])|^CITY\s*BUS(?:\s|$)',
    'MAN': r'^LION[\'’]S\b|^750,\s*STANDARDBUS\b',
    'RENAULT': r'^(?:AGORA|ILIADE|RECREO|TRACER|FR1)(?:\s|$)',
    'SCANIA': r'^BUS(?:\s|$)',
}
TRUCK = {
    'DAF': r'^(?:CF|XF|LF|XG)(?:\b|\d)',
    'IVECO': r'^(?:STRALIS|EUROCARGO|EUROTECH|EUROTRAKKER|EUROSTAR|TRAKKER|DAILY|S-WAY|T-WAY|X-WAY)\b',
    'MAN': r'^(?:TGA|TGL|TGM|TGS|TGX)(?:\b|\d)',
    'MERCEDES-BENZ': r'^(?:ACTROS|AXOR|ATEGO|AROCS|ANTOS|ECONIC|UNIMOG|SPRINTER)\b',
    'RENAULT': r'^(?:MAGNUM|PREMIUM|MIDLUM|KERAX|MAXTER)(?:\b|\d)',
    'SCANIA': r'^[PGRT]\s?(?:\d{3}|SERIE|SERIES)\b',
    'VOLVO': r'^(?:FH|FM|FL|FE)(?:\b|\d)',
}
MIXED_BRANDS = frozenset(('Baldwin', 'Valeo'))


def label(value):
    return ' '.join(value.strip().upper().split())


def pair(make, series):
    return label(make), label(series)


def hard_nontruck(make, series):
    m, s = pair(make, series)
    if m in BUS_MAKES:
        return True
    if re.match(r'^(?:CITY\s*BUS|BUS|COACH)(?:\s|$)', s):
        return True
    if 'BUS CHASSIS' in s or 'URBANO BUS' in s:
        return True
    return bool(m in HARD and re.search(HARD[m], s))


def explicit_truck(make, series):
    m, s = pair(make, series)
    return not hard_nontruck(m, s) and bool(m in TRUCK and re.search(TRUCK[m], s))


def group_of(row):
    # row: make, series, model, engine, dates, limits, brand, article
    return row[5].split(' | ', 1)[0].strip() if row[6] == 'Baldwin' else ''


def protected_groups(rows):
    return {pair(r[0],r[1]) for r in rows
            if not hard_nontruck(r[0],r[1]) and (explicit_truck(r[0],r[1]) or group_of(r) in COMMERCIAL_GROUPS)}


def nontruck_reason(row, protected):
    m, s = row[:2]
    if hard_nontruck(m, s):
        return 'explicit_bus_or_passenger_label'
    # The source sometimes labels truck families (e.g. Magnum) as buses.
    # Do NOT discard that conflicting data or infer an entirely new model.
    if group_of(row) in BUS_GROUPS and pair(m,s) not in protected and not explicit_truck(m,s):
        return 'source_bus_group_only'
    return None


def clean_index(db, src, review):
    """Return reviewed data and explicit metrics; delete only proven nontruck rows."""
    apps = db.execute('select rowid,* from applications').fetchall()
    fit = src.execute('select make,series,model,engine,dates,limits,brand,article from fit').fetchall()
    source_protected = protected_groups(fit)
    protected = source_protected | protected_groups(r[1:] for r in apps)
    removed_apps, kept_groups, removed_groups = [], set(), set()
    app_reasons, deleted_skus, source_bad, source_good, runtime_bad, runtime_good = Counter(), set(), set(), set(), set(), set()
    for r in fit:
        sku = (r[6],r[7])
        (source_bad if nontruck_reason(r,protected) else source_good).add(sku)
    for rid,*r in apps:
        sku, g = (r[6],r[7]), pair(r[0],r[1])
        reason = nontruck_reason(r,protected)
        if reason:
            removed_apps.append((rid,)); removed_groups.add(g); runtime_bad.add(sku); app_reasons[reason]+=1
        else:
            kept_groups.add(g);runtime_good.add(sku)
    # A model association for a source-only bus group can only disappear if
    # all of its current applications disappeared. Protect explicit truck
    # references from DT truck editions in the older source model index.
    truck_docs=(1,2,5,6,9,10,11,12,17,19,20,21,22,23,26,28,30)
    dt_groups={pair(m,s) for m,s in src.execute('select make,model from oe_models where catalog in ('+','.join('?'*len(truck_docs))+')',truck_docs)}
    only_bad_groups=removed_groups-kept_groups-dt_groups-protected
    def invalid_group(m,s):
        return hard_nontruck(m,s) or pair(m,s) in only_bad_groups
    models=db.execute('select make,series,category,number from model').fetchall()
    deleted_models=[r for r in models if invalid_group(r[0],r[1])]
    old_review=len(review)
    review=[r for r in review if not invalid_group(r[0],r[1])]

    # Only the two known mixed catalogues may lose an actual item, and only
    # if ALL original source AND runtime application rows are disallowed.
    # Other brands retain their independently sourced item even when a bus
    # association is removed. Never strip a shared truck component.
    for sku in (source_bad & runtime_bad) - (source_good | runtime_good):
        if sku[0] in MIXED_BRANDS:
            deleted_skus.add(sku)
    removed_items=[r for r in db.execute('select category,brand,article from items')
                   if (r[1],r[2]) in deleted_skus or label(r[1]) in BUS_MAKES]
    deleted_skus={(r[1],r[2]) for r in removed_items}
    comps=db.execute('select number,make,brand,article from comparison13').fetchall()
    deleted_comps=[r for r in comps if label(r[1]) in BUS_MAKES or (r[2],r[3]) in deleted_skus]
    db.executemany('delete from applications where rowid=?',removed_apps)
    db.executemany('delete from model where make=? and series=? and category=? and number=?',deleted_models)
    db.executemany('delete from comparison13 where number=? and make=? and brand=? and article=?',deleted_comps)
    db.executemany('delete from items where category=? and brand=? and article=?',removed_items)
    db.commit()
    stats={
      'removed_application_rows':len(removed_apps), 'removed_application_reasons':dict(app_reasons),
      'removed_model_rows':len(deleted_models), 'removed_review_rows':old_review-len(review),
      'removed_comparison_rows':len(deleted_comps), 'removed_item_rows':len(removed_items),
      'removed_item_brand_article_pairs':len(deleted_skus),
      'removed_item_brands':dict(Counter(b for b,a in deleted_skus)),
      'retained_shared_items':len(runtime_bad & runtime_good),
      'retained_independent_source_items':len(runtime_bad & source_good),
      'protected_source_bus_conflicts':sum(group_of(r[1:]) in BUS_GROUPS and pair(r[1],r[2]) in protected and not hard_nontruck(r[1],r[2]) for r in apps),
      'new_article_pairs':0, 'new_analogs':0, 'new_vehicle_confirmations':0,
    }
    return review, stats


def sku_plural(db, reserve):
    union={(m,n) for m,n in db.execute('select brand,article from items')}
    for m,n in reserve.execute('select m.make,d.number from directory d join makes m on m.id=d.make_id'):
        union.add((m,n))
    # Use the runtime number normalization; distinct numeric/string values
    # are not the same metric as brand/article pairs, and leading zeros stay.
    return len(union), len({re.sub(r'[ ._/-]', '', n.upper()) for m,n in union})


def model_payload(db, index_sha):
    # Same actual model reader schema as pack_models.py. Scope remains
    # search hints only; no approval/fitment is inferred from this file.
    db.execute('create index if not exists model_lookup_for_pack on items(brand,article)')
    groups={}
    for make,series,category,brand,article in db.execute('''
     select a.make,a.series,i.category,i.brand,i.article
     from applications a join items i using(brand,article)
     union
     select m.make,m.series,i.category,i.brand,i.article
     from model m join items i on m.make=i.brand and m.number=i.number and m.category=i.category
     order by 1,2,3,4,5'''):
        if not make or len(make)<2 or not series or series.strip().lower() in ('','серия не указана','-'):continue
        if category in ('kit','traksos'):continue
        groups.setdefault((make,series),[]).append((category,brand,article))
    db.execute('drop index model_lookup_for_pack'); db.commit()
    return {'index':index_sha,'groups':[[m,s,rows] for (m,s),rows in groups.items()]}


def verify_input(root, key, info):
    raw=gzip.decompress(b''.join((root/f'{key}.{i}.gzpart').read_bytes() for i in range(info['count'])))
    if len(raw)!=info['size'] or hashlib.sha256(raw).hexdigest()!=info['sha']:
        raise ValueError(f'{key} checksum')
    db=sqlite3.connect(':memory:');db.deserialize(raw);db.execute('pragma temp_store=memory')
    if db.execute('pragma integrity_check').fetchall()!=[('ok',)]:raise ValueError(f'{key} integrity')
    return db


def run(root, source, out):
    if out.exists():raise FileExistsError(out)
    manifest=json.loads((root/'manifest.json').read_text())
    if manifest['index']['sha']!=PREVIOUS_INDEX or manifest['reserve']['sha']!=PREVIOUS_RESERVE:
        raise ValueError('rebase and verify exact runtime snapshot before packing')
    checksum=hashlib.sha256()
    with source.open('rb') as f:
        while block:=f.read(1048576): checksum.update(block)
    if checksum.hexdigest()!=SOURCE_SHA:raise ValueError('source archive checksum')
    if hashlib.sha256((root/'models.json.gz').read_bytes()).hexdigest()!=PREVIOUS_MODELS:
        raise ValueError('source model hints checksum')
    db=verify_input(root,'index',manifest['index']);reserve=verify_input(root,'reserve',manifest['reserve'])
    src=sqlite3.connect(source.resolve().as_uri()+'?mode=ro',uri=True);src.execute('pragma temp_store=memory')
    review_bytes=(root/'review.json.gz').read_bytes()
    if hashlib.sha256(review_bytes).hexdigest()!=PREVIOUS_REVIEW:raise ValueError('source review hints checksum')
    review=json.loads(gzip.decompress(review_bytes))
    before=sku_plural(db,reserve)
    review,stats=clean_index(db,src,review)
    after=sku_plural(db,reserve)
    stats['runtime_brand_article_pairs_before_after']=[before[0],after[0]]
    stats['runtime_distinct_normalized_numbers_before_after']=[before[1],after[1]]
    # Drop deleted records from SQLite freelists as well as result sets.
    db.execute('vacuum')
    if db.execute('pragma integrity_check').fetchall()!=[('ok',)]:raise ValueError('index integrity')
    raw=db.serialize();sha=hashlib.sha256(raw).hexdigest()
    model=model_payload(db,sha)
    # model_payload adds/drops a temp on-disk index; raw and SHA describe
    # the actual data before that scratch index, not its temporary pages.
    stats['model_groups']=len(model['groups']); stats['model_search_links']=sum(len(s[2]) for s in model['groups'])
    compressed=gzip.compress(raw,compresslevel=5,mtime=0)
    chunks=[compressed[i:i+900000] for i in range(0,len(compressed),900000)]
    out.mkdir(parents=True)
    for i,c in enumerate(chunks):(out/f'index.{i}.gzpart').write_bytes(c)
    for i in range(manifest['reserve']['count']):
        (out/f'reserve.{i}.gzpart').write_bytes((root/f'reserve.{i}.gzpart').read_bytes())
    manifest['index']={'count':len(chunks),'sha':sha,'size':len(raw)}
    (out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
    (out/'models.json.gz').write_bytes(gzip.compress(json.dumps(model,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
    (out/'review.json.gz').write_bytes(gzip.compress(json.dumps(review,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
    print(json.dumps(stats,ensure_ascii=False,indent=2))
    return stats


if __name__=='__main__':
    if len(sys.argv)!=4:raise SystemExit(__doc__)
    run(*map(Path,sys.argv[1:]))
