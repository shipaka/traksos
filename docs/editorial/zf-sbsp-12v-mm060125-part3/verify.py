from pathlib import Path
from collections import Counter
from xml.etree import ElementTree
import csv,re,sys
d=Path(__file__).resolve().parent
def read(path):
    with Path(path).open() as f:return list(csv.DictReader(f,delimiter='\t'))
a=read(d/'index.tsv')
keys=lambda l:{(int(r['spn']),int(r['fmi'])) for r in l}
oids=lambda l:{r['oem'] for r in l}
assert len(a)==len(keys(a))==len(oids(a))==141
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in a)
assert Counter(int(r['pdf_page']) for r in a)==dict(zip(range(70,100),[5,5,4,3,4,6,5,6,7,7,6,6,8,4,4,4,2,4,6,4,4,4,4,5,3,4,5,3,4,5]))
expected={'pressure':22,'supply':12,'esc':3,'inputs':17,'messages':16,'linings':9,'wheels':62}
assert Counter(r['node'] for r in a)==expected
svg=ElementTree.parse(d/'lookup.svg').getroot()
assert svg.get('viewBox')=='0 0 320 414' and len(svg.findall('{http://www.w3.org/2000/svg}rect'))==8
if len(sys.argv)>1:
    b,c=read(sys.argv[1]),read(sys.argv[2])
    assert len(b)==116 and len(c)==113 and len(oids(b+c+a))==len(keys(b+c+a))==370
if len(sys.argv)>3:
    pages=Path(sys.argv[3]).read_text().split('\f')
    found=[]
    for ix,p in enumerate(pages[:30]):
        lines=p.splitlines()
        for j,s in enumerate(lines[:-1]):
            if re.fullmatch('[PCBU][0-9A-F]{6}',s.strip()):
                m=re.match(r'^(\d{1,6})[-/](\d{1,2})(?![\d/-])',lines[j+1].strip())
                assert m,(ix,s)
                found.append((s.strip(),int(m[1]),int(m[2]),ix+70))
    assert found==[(r['oem'],int(r['spn']),int(r['fmi']),int(r['pdf_page'])) for r in a]
print('OK: unique keys, identifier format, page counts, group counts, SVG map, optional disjoint and PDF checks')
