"""Pack the shop runtime index from the internal TrakSOS SQLite snapshot and trailer catalog."""
import sqlite3,sys,re,json,hashlib,gzip,html,collections
from pathlib import Path
src=Path(sys.argv[1])
dest=Path(sys.argv[2])
dest.mkdir(exist_ok=True,parents=True)
db=sqlite3.connect(':memory:')
db.execute('attach ? as archive',(str(src/'catalog.db'),))
db.executescript('''pragma temp_store=memory;
create table items(category text,brand text,article text,name text,number text,words text,primary key(category,brand,article)) without rowid;
create table model(make text,series text,category text,number text,primary key(make,series,category,number)) without rowid;
create table comparison13(number text,make text,brand text,article text,primary key(number,make,brand,article)) without rowid;
''')
def canon(n):return re.sub(r'[ ._/-]','',n.upper())
def lower(s):return s.lower().replace('ё','е')
more=collections.defaultdict(set)
# Extract only single, paired rows. Never spread a page heading to adjacent parts.
if len(sys.argv)>3:
 for p in json.load(open(sys.argv[3],encoding='utf-8-sig'))['pages']['page']:
  s=' '.join(html.unescape(p.get('#text','')).split())
  if not s.startswith(('DT No. Replaces','Suitable for Description')):continue
  s=re.split('Reference numbers|www.dt-spareparts.com',s)[0]
  ids=list(re.finditer(r'(?<![./0-9])10\.\d{5}(?![.A-Z0-9])',s))
  titles=list(re.finditer(r'\bPT ([^;<>]{2,106}?) RU\b',s))
  if not ids or len(ids)!=len(titles) or len(re.findall(r'(?<![./0-9])\d{1,2}\.\d{5}\b',s))!=len(ids):continue
  for j,(n,t) in enumerate(zip(ids,titles)):
   if not re.search('[а-яА-Я]',t[1]) or re.search(r'\b(?:PT|DE|EN|NL|FR)\b',t[1]):continue
   if s.startswith('DT'):
    if not n.end()<t.start()<(ids[j+1].start() if j+1<len(ids) else len(s)):continue
   elif not (ids[j-1].end() if j else 0)<t.start()<n.start():continue
   more[n[0]].add(t[1])
rules={'trailer_brakes':'тормоз|суппорт|колодк|энергоаккум','trailer_lights':'фонарь|ламп|отражател|указатель поворот','trailer_suspension':'рессор|подвеск|амортизатор|пневмобаллон','trailer_wheels':'колес|ступиц|колёс','trailer_air':'воздух|пневм|клапан','trailer_coupling':'сцепн|седельн','trailer_axles':'ось|оси |балка моста','trailer_body':'двер|кузов|крыла|брызговик|бампер|замок'}
known=set(db.execute('select brand,article from archive.sku'))
parts=list(db.execute("""select s.brand,s.article,coalesce(min(nullif(c.category,'other')),'other'),coalesce(min(c.kind),'') from archive.sku s left join archive.category c using(brand,article) group by 1,2"""))
for n,v in sorted(more.items()):
 if len(v)!=1 or ('Diesel Technic',n) in known:continue
 title=next(iter(v))
 cat=next((k for k,s in rules.items() if re.search(s,title,re.I)),'other')
 parts.append(('Diesel Technic',n,cat,title))
print('parts',len(parts),'added',len(parts)-len(known),flush=True)
rows=[]
for b,a,k,t in parts:
 b=b.removeprefix('Каталог ')
 rows.append((k,b,a,t,canon(a),lower(t+' '+b+' '+a)))
db.executemany('insert or ignore into items values(?,?,?,?,?,?)',sorted(rows))
db.create_function('canon',1,canon)
db.executescript('''insert or ignore into model select make,model,category,number from archive.review_keys;
insert or ignore into comparison13 select canon(ref_number),catalog_make,brand,article from archive.comparison;
insert or ignore into comparison13 select canon(oe_number),oe_brand,brand,article from archive.xref;
create index find_number on items(number);
create index by_make on model(make,category,series);
''')
# Keep catalog applications separate from approvals and prices.
db.execute('create table applications as select distinct make,series,model,engine,dates,limits,brand,article from archive.fit order by brand,article')
db.execute('create index by_part on applications(brand,article)')
db.execute('create table specs as select * from archive.spec12')
db.execute('create table units as select * from archive.component12')
db.execute('create table factory as select * from archive.sheet13')
db.execute('create table paths as select * from archive.possible12')
db.execute('create table constraints14 as select distinct make,number,category,conditions from archive.unit_check where direct=1 order by make,number')
db.execute('create index by_oe on constraints14(make,number)')
db.commit()
manifest={}
for key,raw in [('reserve',(src/'reference.db').read_bytes()),('index',db.serialize())]:
 z=gzip.compress(raw,compresslevel=5,mtime=0)
 parts=[z[i:i+900000] for i in range(0,len(z),900000)]
 for i,chunk in enumerate(parts):(dest/f'{key}.{i}.gzpart').write_bytes(chunk)
 manifest[key]=dict(count=len(parts),sha=hashlib.sha256(raw).hexdigest(),size=len(raw))
 print(key,len(z),manifest[key],flush=True)
(dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
