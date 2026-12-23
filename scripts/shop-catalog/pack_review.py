"""Generate private review hints, never buyer fitments. Arguments: catalog.db output.json.gz"""
import sqlite3, json, gzip, sys
from pathlib import Path
db = sqlite3.connect(Path(sys.argv[1]).resolve().as_uri()+'?mode=ro', uri=True)
# Require the same catalog row including the DT reference and conditions.
rows = db.execute("""
 select distinct r.make,r.model,r.category,r.number,e.code,'',''
 from review_keys r join unit_check m using(make,category,number)
 join unit_check e using(make,category,number,catalog,page,dt,conditions)
 where m.direct=1 and e.direct=1 and m.axis='model' and m.code=r.model and e.axis='engine'
 union
 select distinct k.make,k.model,k.category,k.number,f.engine,f.dates,f.unit
 from filter_check f join review_keys k using(make,model,number)
 where k.category='filtration' and (f.engine<>'' or f.dates<>'')
 order by 1,2,3,4,5,6,7""").fetchall()
# Use already disambiguated intervals. An open-ended date never implies current production.
periods = {(a,b,c,d,e,f):(lo,hi) for a,b,c,d,e,f,lo,hi in db.execute('select * from bounded')}
blocked=set(db.execute('select make,number from collision'))
data=[]
for make,model,category,num,code,dates,unit in rows:
 if (make,num) in blocked:continue
 lo,hi=periods.get((make,model,code,dates,unit,num),(0,0))
 if lo and not (190001<=lo<=hi<=210012 and 1<=lo%100<=12 and 1<=hi%100<=12):raise ValueError(dates)
 data.append([make,model,category,num,code,dates,unit,lo,hi])
print('rules',len(data),'keys',len({tuple(r[:4]) for r in data}),'bounded',sum(bool(r[-1]) for r in data),'makes',len({r[0] for r in data}))
Path(sys.argv[2]).write_bytes(gzip.compress(json.dumps(data,ensure_ascii=False,separators=(',',':')).encode(),mtime=0))
