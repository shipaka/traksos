import csv
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree
p=Path(__file__).resolve().parent
with (p/'index.tsv').open(encoding='utf-8') as f:
    rows=list(csv.DictReader(f,delimiter='\t'))
assert len(rows)==len({r['id'] for r in rows})==25
assert Counter(r['group'] for r in rows)=={'configuration':6,'pass-through':5,'light':8,'hold':3,'locator':3}
lights=[r for r in rows if r['group']=='light']
assert {int(r['id'].split('-')[1]) for r in lights}=={3,4,5,6,7,17,27,29}
assert all(r['variant']=='BBCHAS4' and r['page']=='22' for r in lights)
assert {r['id'] for r in rows if r['group']=='hold'}=={'bodylink-21','bodylink-22','bodylink-28'}
assert all('прочерк' in r['editorial_label'] for r in rows if r['group']=='hold')
assert {r['id'] for r in rows if r['variant']=='BBCHAS7'}=={'aux-3'}
for name in ['zones.svg','variants.svg']:
    assert ElementTree.parse(p/name).getroot().get('viewBox')=='0 0 320 295'
print('22 sourced references + 3 unassigned; distinct BodyLink, BBCHAS7 and RP1226')
