from pathlib import Path
from collections import Counter
from xml.etree import ElementTree
import csv,re,sys
d=Path(__file__).resolve().parent
def read(p):
 with Path(p).open() as f:return list(csv.DictReader(f,delimiter='\t'))
a=read(d/'index.tsv')
keys=lambda v:{(int(r['spn']),int(r['fmi'])) for r in v}
oids=lambda v:{r['oem'] for r in v}
assert len(a)==len(keys(a))==len(oids(a))==152
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in a)
assert Counter(int(r['pdf_page']) for r in a)==dict(zip(range(125,150),[3,5,6,5,6,5,9,9,9,8,5,6,6,5,7,6,5,6,6,5,5,7,6,6,6]))
assert len({r['node'] for r in a})==7
assert ElementTree.parse(d/'lookup.svg').getroot().get('viewBox')=='0 0 320 411'
assert [r for r in a if r['oem']=='B14FBE2']==[dict(oem='B14FBE2',spn='523156',fmi='2',node='monitor',pdf_page='126')]
if len(sys.argv)>4:
 p=[r for f in sys.argv[1:5] for r in read(f)] +a
 assert len(p)==len(keys(p))==len(oids(p))==672
if len(sys.argv)>5:
 out=[]
 for i,p in enumerate(Path(sys.argv[5]).read_text().split('\f')[:25]):
  l=p.splitlines()
  for j,s in enumerate(l[:-1]):
   if re.fullmatch('[PCBU][0-9A-F]{6}',s.strip()):
    m=re.match(r'^([0-9]{1,6})[-/]([0-9]{1,2})(?![\d/-])',l[j+1].strip());assert m,(i,s)
    out.append((s.strip(),m[1],m[2],str(i+125)))
 assert out==[(r['oem'],r['spn'],r['fmi'],r['pdf_page']) for r in a]
print('OK: unique keys, row format, page counts, grouping, SVG, slash and optional independent PDF/parts checks')
