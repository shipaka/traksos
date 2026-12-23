"""Extend a copy of the pre-18 snapshot. Run pack_models.py on the result.
Usage: python pack_batch18.py server/src/shop-data build/catalog.db /tmp/output
"""
from collections import defaultdict, Counter
from pathlib import Path
import gzip, hashlib, json, re, sqlite3, sys
from parts_terms import classify

root,archive,out=map(Path,sys.argv[1:])
manifest=json.loads((root/'manifest.json').read_text())
info=manifest['index']
raw=gzip.decompress(b''.join((root/f'index.{i}.gzpart').read_bytes() for i in range(info['count'])))
if hashlib.sha256(raw).hexdigest()!=info['sha']:
    raise ValueError('catalog checksum mismatch')
db=sqlite3.connect(':memory:')
db.deserialize(raw)
db.execute('attach ? as src',(str(archive),))
def canon(n):
    return re.sub(r'[ ._-]','',n.upper())
def key(make,n):
    return make.upper().strip(),canon(n)
known={key(*row) for row in db.execute('select brand,article from items')}
blocked={key(*row) for row in db.execute('select make,number from src.collision')}
old=known.copy()
# Catalog headings can refer to a truck even when the comparison number
# belongs to its component supplier. Limit those rows to a narrow subset.
formats={'MAN':r'\d{11}', 'Mercedes-Benz':r'A?\d{10}', 'Volvo':r'\d{6,8}',
         'Scania':r'\d{6,7}', 'DAF':r'\d{6,7}', 'Renault':r'(?:50|74|77)\d{8}',
         'Iveco':r'\d{6,9}'}
owners=defaultdict(set)
for m,n in db.execute('select make,number from comparison13'):
    owners[canon(n)].add(m.upper())
for m,n in known: owners[n].add(m)
def comparison_ok(make,ref):
    n=canon(ref)
    if make not in formats or not re.fullmatch(formats[make],n):return False
    if owners[n]-{make.upper()}:return False
    if make=='Mercedes-Benz':
        base=n.removeprefix('A')
        if (make.upper(),base) in known or (make.upper(),'A'+base) in known:return False
        if n.startswith('A') and owners.get(base):return False
        if base.startswith(('4','9')) and not n.startswith('A'):return False
    return True
parts={(b,a):(c,t) for b,a,c,t in db.execute('select brand,article,category,name from items')}
models=defaultdict(set)
titles=defaultdict(set)
sections=defaultdict(set)
aliases=defaultdict(set)
def consider(make,ref,series,category,name):
    n=canon(ref)
    k=key(make,n)
    if k in known or k in blocked or not re.fullmatch('[A-Z0-9]{5,16}',n) or not re.search('[0-9]{3}',n):return
    if not name or not series or series.strip().lower() in ('','-','серия не указана','только марка'):return
    if category in ('kit','traksos','other',''):return
    sections[k].add(category)
    models[k].add((make,series))
    titles[k].add(' '.join(name.split()))
    aliases[k].add(classify(name)[1])

# A comparison alone is insufficient. Require matching manufacturer, reference
# article, vehicle make and identical source page on the application row.
for make,ref,brand,article,series in db.execute("""
 with refs as (
 select catalog_make as make,ref_number as ref,brand,article,source from src.comparison
 union all select oe_brand,oe_number,brand,article,source from src.xref)
 select distinct r.make,r.ref,r.brand,r.article,f.series from refs r
 join src.fit f using(make,brand,article,source)
 where r.source<>'' and f.series<>'' and f.series<>'Серия не указана'
 """):
    if (brand,article) in parts and comparison_ok(make,ref):
        cat,title=parts[brand,article]
        consider(make,ref,series,cat,title)

# Direct model entries. Do not spread an engine or clutch cross to all
# applications. Preserve the OE/model/section key reviewed in the source.
for make,n,series,cat,dt in db.execute("""
 select distinct m.make,m.number,m.model,m.category,m.dt from src.oe_models m
 join src.review_keys r using(make,number,model,category)"""):
    c,title=parts.get(('Diesel Technic',dt),('',''))
    if c==cat:consider(make,n,series,cat,title)
for make,n,series,unit in db.execute("""
 select distinct f.make,f.number,f.model,f.unit from src.filter_check f
 join src.review_keys r using(make,model,number)
 where r.category='filtration' and f.number<>'' and f.unit<>'' """):
    consider(make,n,series,'filtration','Фильтр · '+unit)

# Veto conflicting categories even where the second catalog has no series.
for make,n,brand,article in db.execute('select make,number,brand,article from comparison13'):
    k=key(make,n)
    if k not in sections:continue
    cat=parts.get((brand,article),('',''))[0]
    if cat and cat!='other':sections[k].add(cat)
for make,cat,n in db.execute('select make,category,number from model'):
    k=key(make,n)
    if k in sections:sections[k].add(cat)
translations={
 'air tank':'воздушный ресивер','air dryer':'осушитель воздуха','disc brake pad kit':'комплект тормозные колодки',
 'air compressor piston & ring set':'поршень кольца воздушного компрессора','air dryer desiccant kit haldex':'картридж осушителя',
 'фильтр · топливо':'топливный фильтр','фильтр · впуск':'воздушный фильтр',
 'фильтр · масло двигателя':'масляный фильтр двигателя','фильтр · салон':'салонный фильтр',
 'фильтр · трансмиссия':'фильтр кпп коробки передач','фильтр · осушитель воздуха':'картридж осушителя',
 'фильтр · гур':'фильтр гидроусилителя руля','фильтр · гидравлика':'гидравлический фильтр',
 'outside rearview mirror':'зеркало заднего вида','cab shock absorber front - air suspension':'амортизатор кабины передний',
 'fan blade (with clutch)':'крыльчатка вентилятора с муфтой','bumper bracket left':'кронштейн бампера левый',
 'bumper bracket right':'кронштейн бампера правый'}
totals=Counter()
links=[]
added=[]
for k in sorted(models):
    if len(sections[k])!=1 or len(titles[k])!=1:continue
    cat=next(iter(sections[k]))
    title=next(iter(titles[k]))
    make=sorted(models[k])[0][0]
    n=k[1]
    if not re.search('[A-Za-zА-Яа-я]',title):continue
    words=' '.join([title,make,n,translations.get(title.lower(),''),*sorted(aliases[k])]).lower().replace('ё','е')
    added.append((cat,make,n,title,n,words))
    links.extend((make,series,cat,n) for _,series in sorted(models[k]))
    totals[make]+=1
    known.add(k)
if len(known)-len(old)!=len(added):raise ValueError('duplicate item')
print('new',len(added),'series keys',len(set(links)),totals,flush=True)
if not added:raise ValueError('nothing to import')
db.executemany('insert into items values(?,?,?,?,?,?)',added)
# Candidate rows stay private until an administrator verifies the VIN sheet.
db.executemany('insert or ignore into model values(?,?,?,?)',links)
db.commit()
db.execute('create temp table batch(make,number,category,primary key(make,number))')
db.executemany('insert into batch values(?,?,?)',[(b,n,c) for c,b,n,*_ in added])
db.execute('create index temp.by_model_number on batch(number,make)')
unmapped=db.execute('''select count(*) from (select b.make,b.number from batch b left join (select distinct make,number,category from model) m using(make,number) group by b.make,b.number having count(m.category)<>1 or min(m.category)<>min(b.category))''').fetchone()[0]
if unmapped:raise ValueError('missing or conflicting model section')
db.commit()
print('items',db.execute('select count(*) from items').fetchone()[0], 'models',db.execute('select count(*) from model').fetchone()[0],flush=True)
if db.execute('pragma main.integrity_check').fetchall()!=[('ok',)]:raise ValueError('integrity')
out.mkdir(exist_ok=True,parents=True)
raw=db.serialize()
z=gzip.compress(raw,compresslevel=5,mtime=0)
chunks=[z[i:i+900000] for i in range(0,len(z),900000)]
for i,chunk in enumerate(chunks):(out/f'index.{i}.gzpart').write_bytes(chunk)
manifest['index']=dict(count=len(chunks),sha=hashlib.sha256(raw).hexdigest(),size=len(raw))
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
