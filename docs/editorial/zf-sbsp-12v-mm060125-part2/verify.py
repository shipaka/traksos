from pathlib import Path
from collections import Counter
from xml.etree import ElementTree
import csv,re,sys

def read(path):
    with path.open() as f: return list(csv.DictReader(f,delimiter='\t'))
d=Path(__file__).resolve().parent
rows=read(d/'index.tsv')
codes={r['oem'] for r in rows}
pairs={(r['spn'],r['fmi']) for r in rows}
assert len(rows)==len(codes)==len(pairs)==113
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in rows)
pages=Counter(int(p) for r in rows for p in r['pdf_pages'].split(','))
assert pages==dict(zip(range(48,70),[5,5,4,5,5,4,5,5,7,6,5,4,6,6,4,3,7,6,4,4,7,7]))
assert [(r['oem'],r['spn'],r['fmi'],r['pdf_pages']) for r in rows if ',' in r['pdf_pages']]==[('P160303','790','3','48,49')]
assert len({r['node'] for r in rows})==6 and ElementTree.parse(d/'lookup.svg').getroot().get('viewBox')=='0 0 320 372'
if len(sys.argv)==2:
    previous=read(Path(sys.argv[1]))
    assert len(previous)==116
    assert not codes.intersection(r['oem'] for r in previous)
    assert not pairs.intersection((r['spn'],r['fmi']) for r in previous)
print('6 checks: identities, format, page counts, duplicate locator, node map, disjoint prior batch' if len(sys.argv)==2 else '5 checks')
