"""Build the general-search model index from the exact shipped shop snapshot."""
from pathlib import Path
import gzip, hashlib, json, sqlite3, sys
root=Path(sys.argv[1])
info=json.loads((root/'manifest.json').read_text())['index']
raw=gzip.decompress(b''.join((root/f'index.{i}.gzpart').read_bytes() for i in range(info['count'])))
if hashlib.sha256(raw).hexdigest()!=info['sha']:
    raise ValueError('catalog checksum mismatch')
db=sqlite3.connect(':memory:')
db.deserialize(raw)
db.execute('create index model_lookup on items(brand,article)')
# A series is a search hint only. No approval or supplier mapping comes from this table.
groups={}
for make,series,category,brand,article in db.execute("""
 select a.make,a.series,i.category,i.brand,i.article
 from applications a join items i using(brand,article)
 union
 select m.make,m.series,i.category,i.brand,i.article
 from model m join items i on m.make=i.brand and m.number=i.number and m.category=i.category
 order by 1,2,3,4,5"""):
    if not make or len(make)<2 or not series or series.strip().lower() in ('','серия не указана','-'):continue
    if category in ('kit','traksos'):continue
    groups.setdefault((make,series),[]).append((category,brand,article))
result=dict(index=info['sha'],groups=[[m,s,rows] for (m,s),rows in groups.items()])
payload=json.dumps(result,ensure_ascii=False,separators=(',',':')).encode()
print(len(groups),sum(map(len,groups.values())),len(payload))
(root/'models.json.gz').write_bytes(gzip.compress(payload,mtime=0))
