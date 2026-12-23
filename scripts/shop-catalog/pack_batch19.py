"""General browsing only. Pass pre-19 shop-data, Catalog-13 catalog.db and a fresh output directory.
Run pack_models.py on the output. Keep the existing reserve and review files.
"""
from collections import Counter, defaultdict
from pathlib import Path
import gzip, hashlib, json, re, sqlite3, sys

root, source, out = map(Path, sys.argv[1:])
manifest = json.loads((root / 'manifest.json').read_text())
db = sqlite3.connect(':memory:',uri=True)
db.execute("attach ':memory:' as ref")
for name, schema in [('index', 'main'), ('reserve', 'ref')]:
    info = manifest[name]
    raw = gzip.decompress(b''.join((root / f'{name}.{i}.gzpart').read_bytes() for i in range(info['count'])))
    if len(raw) != info['size'] or hashlib.sha256(raw).hexdigest() != info['sha']:
        raise ValueError(name)
    db.deserialize(raw, name=schema)
db.execute('attach ? as src', (source.resolve().as_uri()+'?mode=ro',))

def key(make, article):
    return make.upper().strip(), re.sub(r'[ ._/-]', '', article.upper())

known = {key(*r) for r in db.execute('select brand,article from items')}
blocked = {key(*r) for r in db.execute('select make,number from src.collision')}
sections = defaultdict(set)
parts = {}
for b,a,c in db.execute('select brand,article,category from items'):
    parts[b,a] = c
owners = defaultdict(set)
for n,m,b,a in db.execute('select * from comparison13'):
    k = key(m,n)
    owners[k[1]].add(k[0])
    c = parts.get((b,a))
    if c and c != 'other':
        sections[k].add(c)
for m,n,c in db.execute('select make,number,category from model'):
    sections[key(m,n)].add(c)

# Only unambiguous truck directory sections. Never derive a product title
# (e.g. "pad") from a system (e.g. "brakes").
labels = {
    'audio-systems':'аудиосистема','body-parts':'кузов','brakes':'тормоза',
    'clutch':'сцепление','cooling-system':'охлаждение','distance-systems':'контроль дистанции',
    'drive-shaft':'кардан','electrical-system':'электрика','engine':'двигатель',
    'engine-electrical-system':'электрика двигателя','engine-gearbox-mounts':'опоры двигателя кпп',
    'exhaust-system':'выпуск','filters':'фильтры','front-axle':'передняя ось',
    'fuel-system':'топливная система','glass-mirrors':'стекла зеркала',
    'heating-air-conditioning':'отопление кондиционирование','instruments':'приборы',
    'interior':'салон','lighting':'освещение','rear-axle':'задняя ось',
    'restraint-systems':'безопасность кабины','steering':'рулевое управление',
    'suspension':'подвеска','transmission':'трансмиссия','trim':'отделка',
    'wheels':'колеса','wipers':'стеклоочистители'}
rows = {}
def add(m,n,c,label):
    k = key(m,n)
    if k in known or k in blocked or sections[k] - {c}:
        return
    words = ' '.join((m,n,label)).lower()
    rows[k] = (c,m,n,'',n,words)

for m,n,c,s in db.execute("""select make,number,category,section from ref.makes m
 join ref.directory d on d.make_id=m.id join ref.sections s on s.id=d.section_id
 where scope='commercial_directory' and make in ('DAF','Iveco') and category!='other'"""):
    if re.fullmatch('[A-Z0-9]{6,13}',n) and re.search('[0-9]{3}',n) and len(set(n))>1:
        add(m,n,c,labels[s])
print('directory',Counter(r[1] for r in rows.values()),flush=True)

# Require an explicit series and a matching DT section. References shared
# across makes or with conflicting sections never create new catalogue keys.
patterns = {'MAN':r'\d{11}', 'Mercedes-Benz':r'A?\d{10}', 'Volvo':r'\d{6,8}',
            'Scania':r'\d{6,7}', 'DAF':r'\d{6,7}', 'Renault':r'(?:50|74|77)\d{8}',
            'Iveco':r'\d{6,9}'}
models = defaultdict(set)
for m,n,series,c,dt in db.execute('select make,number,model,category,dt from src.oe_models'):
    if m not in patterns or not re.fullmatch(patterns[m],n) or not series.strip():
        continue
    k = key(m,n)
    if c in ('other','kit','traksos') or parts.get(('Diesel Technic',dt)) != c:
        continue
    if owners[n] != {k[0]} or sections[k] != {c}:
        continue
    models[m,n,c].add(series)

links = set()
for (m,n,c),series in sorted(models.items()):
    k = key(m,n)
    if k not in rows:
        hit = db.execute("""select s.category from ref.makes m join ref.directory d on m.id=d.make_id
            join ref.sections s on s.id=d.section_id where m.make=? and d.number=?""",(m,n)).fetchone()
        if hit and hit[0] not in ('other',c):
            continue
        add(m,n,c,'')
    if k in rows and rows[k][0] == c:
        links.update((m,s,s,'','','Серия по каталогу DT',m,n) for s in series)
# applications feeds only general search. model, review rules and vehicle approvals stay untouched.
if not rows or not links:
    raise ValueError('empty batch')
print('batch',len(rows),Counter(r[1] for r in rows.values()),Counter(r[0] for r in rows.values()))
print('links',len(links),'series',len({a[:2] for a in links}),'linked items',len({(a[0],a[-1]) for a in links}),flush=True)
db.executemany('insert into items values(?,?,?,?,?,?)',sorted(rows.values()))
db.executemany('insert into applications values(?,?,?,?,?,?,?,?)',sorted(links))
db.commit()
if db.execute('pragma main.integrity_check').fetchall()!=[('ok',)]:
    raise ValueError('integrity')
out.mkdir(exist_ok=True,parents=True)
raw = db.serialize()
z = gzip.compress(raw,compresslevel=5,mtime=0)
chunks = [z[i:i+900000] for i in range(0,len(z),900000)]
for i,chunk in enumerate(chunks):
    (out/f'index.{i}.gzpart').write_bytes(chunk)
manifest['index'] = dict(count=len(chunks),sha=hashlib.sha256(raw).hexdigest(),size=len(raw))
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
