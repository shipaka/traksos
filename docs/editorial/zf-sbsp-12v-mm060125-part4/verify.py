from pathlib import Path
from collections import Counter
from xml.etree import ElementTree
import csv,re,sys
d=Path(__file__).resolve().parent
def read(p):
 with Path(p).open() as f:return list(csv.DictReader(f,delimiter='\t'))
rows=read(d/'index.tsv')
keys=lambda l:{(int(r['spn']),int(r['fmi'])) for r in l}
oids=lambda l:{r['oem'] for r in l}
assert len(rows)==len(keys(rows))==len(oids(rows))==150
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in rows)
pages=Counter(int(p) for r in rows for p in r['pdf_pages'].split(','))
assert pages==dict(zip(range(100,125),[7,7,5,6,6,4,7,7,4,6,6,7,6,6,7,7,7,8,6,6,6,5,6,5,5]))
assert {r['oem']:r['pdf_pages'] for r in rows if ',' in r['pdf_pages']}=={'C10F1E3':'100,101','B06F0EA':'118,118'}
assert Counter(r['node'] for r in rows)=={'monitor':51,'network':40,'chassis':27,'abs':14,'controller':10,'pressure':8}
assert ElementTree.parse(d/'lookup.svg').getroot().get('viewBox')=='0 0 320 371'
if len(sys.argv)>3:
 b=[r for p in sys.argv[1:4] for r in read(p)] + rows
 assert len(b)==len(keys(b))==len(oids(b))==520
if len(sys.argv)>4:
 ps=Path(sys.argv[4]).read_text().split('\f')
 found=[]
 for ix,p in enumerate(ps[:25]):
  lines=p.splitlines()
  for j,s in enumerate(lines[:-1]):
   if re.fullmatch('[PCBU][0-9A-F]{6}',s.strip()):
    m=re.match(r'^(\d{1,6})[-/](\d{1,2})(?![\d/-])',lines[j+1].strip())
    if not m and (ix+100,s.strip())==(120,"B0CFBE2"):continue # repeat in the right-hand prose column, not a table row
    assert m,(ix,s)
    found.append((s.strip(),int(m[1]),int(m[2]),ix+100))
 assert Counter(found)==Counter((r['oem'],int(r['spn']),int(r['fmi']),int(p)) for r in rows for p in r['pdf_pages'].split(','))
print('OK: identifiers, keys, pages, two repeats, groups, SVG; optional cross-batch and secondary PDF extraction')
