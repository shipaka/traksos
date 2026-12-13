from pathlib import Path
from collections import Counter
from xml.etree import ElementTree
import csv,re
d=Path(__file__).resolve().parent
with (d/'index.tsv').open() as f: rows=list(csv.DictReader(f,delimiter='\t'))
ids={r['oem']:r for r in rows}
pairs={(r['spn'],r['fmi']) for r in rows}
assert len(ids)==len(pairs)==len(rows)==116
assert all(re.fullmatch('[PCBU][0-9A-F]{6}',r['oem']) and 0<=int(r['fmi'])<=31 for r in rows)
assert Counter(int(r['pdf_page']) for r in rows)==dict(zip(range(27,48),[7,5,4,6,6,7,5,5,6,7,8,5,4,5,5,6,7,4,5,5,4]))
assert {(k,ids[k]['spn'],ids[k]['fmi']) for k in ('P100711','P14F4E5','P150307')}=={('P100711','1808','17'),('P14F4E5','521236','5'),('P150307','789','7')}
assert len({r['node'] for r in rows})==6 and ElementTree.parse(d/'lookup.svg').getroot().get('viewBox')=='0 0 320 372'
print('5 assertions: unique identities, formats, pages, split-format anchors, navigation graphic')
