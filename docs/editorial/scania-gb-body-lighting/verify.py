import json
from pathlib import Path
from collections import Counter
from xml.etree import ElementTree

p=Path(__file__).resolve().parent
data=json.loads((p/'routes.json').read_text())
archive=json.loads((p.parents[2]/data['archive']).read_text())
facts={x['id']:x for x in archive['facts']}
rows={x['id']:x for x in data['routes']}
refs=[ref for r in rows.values() for ref in r['archiveIds']]
assert len(rows)==5 and len(refs)==24 and len(set(refs))==15
assert all(ref in facts and not facts[ref]['publish'] for ref in refs)
assert rows['side-c450']['pages']==[4] and rows['side-c450']['archiveIds']==['UK19:C450-1','UK19:C450-2']
assert 'UK19:7176Z' in rows['side-tail-branch']['archiveIds'] and 'UK19:7176Z' not in rows['tail-twin']['archiveIds']
assert set(rows['beacon-preparation']['archiveIds']) >= {'UK19:1330A','UK19:1330B','UK19:3024A'}
assert data['status']=='editorial-review' and len(data['unknown'])==5
images=Counter(r['image'] for r in rows.values())
assert len(images)==4 and all(ElementTree.parse(p/im).getroot().get('viewBox')=='0 0 320 252' for im in images)
print('5 checks: edges, existing facts, branch applicability, holds, artwork')
