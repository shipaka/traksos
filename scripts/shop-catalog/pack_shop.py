"""Pack the shop runtime index from the internal TrakSOS SQLite snapshot and trailer catalog."""
import sqlite3,sys,re,json,hashlib,gzip,html,collections
from pathlib import Path
from pack_commercial import pack_reserve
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
 for p in (page for path in sorted(sys.argv[3:]) for page in json.load(open(path,encoding='utf-8-sig'))['pages']['page']):
  s=' '.join(html.unescape(p.get('#text','')).split())
  if not s.startswith(('DT No. Replaces','DTNo. Replaces','Suitable for Description')):continue
  s=re.split('Reference numbers|www.dt-spareparts.com',s)[0]
  ids=list(re.finditer(r'(?<![./0-9])\d{1,2}\.\d{5}(?![.A-Z0-9])',s))
  titles=list(re.finditer(r'\bPT ([^;<>]{2,106}?) RU\b',s))
  if not ids or len(ids)!=len(titles) or len(re.findall(r'(?<![./0-9])\d{1,2}\.\d{5}\b',s))!=len(ids):continue
  for j,(n,t) in enumerate(zip(ids,titles)):
   if not re.search('[а-яА-Я]',t[1]) or re.search(r'\b(?:PT|DE|EN|NL|FR)\b',t[1]):continue
   if s.startswith('DT'):
    if not n.end()<t.start()<(ids[j+1].start() if j+1<len(ids) else len(s)):continue
   elif not (ids[j-1].end() if j else 0)<t.start()<n.start():continue
   more[n[0]].add(t[1])
rules={'trailer_brakes':'вал разжимного кулака|тормоз|суппорт|колодк|энергоаккум','trailer_lights':'фонарь|ламп|отражател|указатель поворот','trailer_suspension':'рессор|подвеск|амортизатор|пневмобаллон','trailer_wheels':'колес|ступиц|колёс','trailer_air':'воздух|пневм|клапан','trailer_coupling':'сцепн|седельн','trailer_axles':'ось|оси |балка моста','trailer_body':'двер|кузов|крыла|брызговик|бампер|замок'}
known=set(db.execute('select brand,article from archive.sku'))
parts=list(db.execute("""select s.brand,s.article,coalesce(min(nullif(c.category,'other')),'other'),coalesce(min(c.kind),'') from archive.sku s left join archive.category c using(brand,article) group by 1,2"""))
for n,v in sorted(more.items()):
 if len(v)!=1 or ('Diesel Technic',n) in known:continue
 title=next(iter(v))
 cat=next((k for k,s in rules.items() if re.search(s,title,re.I)),'other') if n.startswith('10.') else 'other'
 parts.append(('Diesel Technic',n,cat,title))
# Only refine unclassified items. Ambiguous names stay in "other".
refine={
 'seals':r'^(?:oil seal|o-ring|seal ring|gasket|сальник|уплотнительное кольцо|кольцо уплотнительное|прокладка|кольцо круглого сечения)\b',
 'brakes':r'вал разжимного кулака|тормозно[йягем]|тормозных|тормозная|суппорт тормоз|brake (?:pad|disc|shoe|drum|lining|chamber)|brake camshaft',
 'suspension':r'рессор|втулка стабилизатора|амортизатор подвески|^амортизатор$|shock absorber$|stabilizer bush|leaf spring',
 'engine':r'^v-belt|^multiribbed belt|^клиновой ремень|^поликлиновой ремень|^поршень двигателя|^гильза цилиндра',
 'fuel':r'^injection line|топливн|топливопровод|fuel (?:pipe|pump|tank)',
 'wheels':r'ступица колеса|колесный болт|болт колеса|колёсный болт|wheel (?:bolt|bearing|hub|nut|stud)',
 'light':r'^bulb\b|^лампа\b|^задний фонарь|^фара\b|^указатель поворота|^headlight|^tail light',
 'electric':r'^генератор\b|^стартер\b|^alternator\b|^starter motor',
 'cooling':r'^водяной насос|^водяная помпа|^water pump|^радиатор охлаждения',
 'exhaust':r'выхлопная труба|^exhaust (?:pipe|manifold)|глушитель выхлоп',
 'transmission':r'выжимной подшипник|диск сцепления|clutch (?:disc|kit|cover)|комплект сцепления',
 'steer':r'рулев[оа]|рулевой тяги|steering (?:wheel|column|rack)',
 'filtration':r'^(?:масляный|воздушный|салонный) фильтр|^(?:air|oil|fuel) filter$',
 'sensors':r'^датчик\b',
}
for i,(b,a,k,t) in enumerate(parts):
 if k!='other':continue
 found={c for c,r in refine.items() if re.search(r,t,re.I)}
 if len(found)==1:
  c=found.pop()
  if b=='Diesel Technic' and a.startswith('10.') and c in ('brakes','suspension','wheels','light'):
   c='trailer_'+('lights' if c=='light' else c)
  parts[i]=(b,a,c,t)
print('parts',len(parts),'added',len(parts)-len(known),flush=True)
# Promote reference numbers to general search only. Require a single DT link
# and agreement of both catalog sections. Never create a vehicle approval here.
from parts_terms import classify
blocked=set(db.execute('select make,number from archive.collision'))
seen={(b.removeprefix('Каталог '),canon(a)) for b,a,_,_ in parts}
dt={a:(k,t) for b,a,k,t in parts if b=='Diesel Technic'}
initial=len(parts)
for make,num,cat,ref in db.execute("""select make,number,min(category),min(dt)
 from archive.oe_series group by make,number
 having count(distinct category)=1 and count(distinct dt)=1
 and min(category) not in ('kit','traksos','other') and min(length(trim(description)))>0
 order by make,number"""):
 if (make,num) in seen or (make,num) in blocked or not re.fullmatch(r'[A-Z0-9]{5,16}',num) or not re.search(r'[0-9]{3}',num):continue
 linked,title=dt.get(ref,(None,None))
 if linked!=cat or not title:continue
 seen.add((make,num))
 parts.append((make,num,cat,title))
print('general references',len(parts)-initial,flush=True)
rows=[]
for b,a,k,t in parts:
 b=b.removeprefix('Каталог ')
 suggested,alias=classify(t)
 if k=='other':k=suggested
 words=lower(t+' '+b+' '+a)
 if alias and alias not in words:words+=' '+alias
 rows.append((k,b,a,t,canon(a),words))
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
manifest={'reserve':pack_reserve(dest,(src/'reference.db').read_bytes())}
raw=db.serialize()
z=gzip.compress(raw,compresslevel=5,mtime=0)
parts=[z[i:i+900000] for i in range(0,len(z),900000)]
for i,chunk in enumerate(parts):(dest/f'index.{i}.gzpart').write_bytes(chunk)
manifest['index']=dict(count=len(parts),sha=hashlib.sha256(raw).hexdigest(),size=len(raw))
print(manifest,flush=True)
(dest/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n')
