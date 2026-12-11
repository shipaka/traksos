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
assert len(a)==len(keys(a))==len(oids(a))==108
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in a)
assert Counter(int(r['pdf_page']) for r in a)==dict(zip(range(150,167),[6]*14+[8,9,7]))
assert Counter(r['node'] for r in a)=={'abs':1,'memory-a':44,'memory-b':17,'memory-c':18,'config':7,'software':18,'temperature':2,'version':1}
assert ElementTree.parse(d/'lookup.svg').getroot().get('viewBox')=='0 0 320 450'
if len(sys.argv)>5:
 all_rows=[r for path in sys.argv[1:6] for r in read(path)] + a
 assert len(all_rows)==len(keys(all_rows))==len(oids(all_rows))==780
 pages=[int(n) for r in all_rows for n in (r.get('pdf_pages') or r['pdf_page']).split(',')]
 assert len(pages)==783 and set(pages)==set(range(27,167))
if len(sys.argv)>6:
 observed=[]
 for ix,p in enumerate(Path(sys.argv[6]).read_text().split('\f')[:17]):
  lines=p.splitlines()
  for j,s in enumerate(lines[:-1]):
   if re.fullmatch('[PCBU][0-9A-F]{6}',s.strip()):
    m=re.match(r'^([0-9]{1,6})[-/]([0-9]{1,2})(?![\d/-])',lines[j+1].strip())
    assert m,(ix,s)
    observed.append((s.strip(),m[1],m[2],str(ix+150)))
 assert observed==[(r['oem'],r['spn'],r['fmi'],r['pdf_page']) for r in a]
print('108 exact pairs, SVG, optional complete 780/783 table and independent extraction OK')
