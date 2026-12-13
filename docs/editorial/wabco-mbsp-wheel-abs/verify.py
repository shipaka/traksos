import csv,re
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree
p=Path(__file__).resolve().parent
with (p/'index.tsv').open() as f: rows=list(csv.DictReader(f,delimiter='\t'))
pairs={(int(r['spn']),int(r['fmi'])) for r in rows}
assert len(rows)==len(pairs)==84
assert Counter(r['node'] for r in rows)=={'wheel-speed-sensor':60,'abs-pressure-modulation-valve':24}
assert len({(r['node'],r['axle'],r['side']) for r in rows})==12
assert all(32<=int(r['pdf_page'])<=44 for r in rows)
old=(p.parents[2]/'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/TruckVendorDtcCatalog.kt').read_text()
assert {(int(r['spn']),int(r['fmi'])) for r in rows if r['status']=='existing_exact_key'}==pairs & {(int(a),int(b)) for a,b in re.findall(r'\babs\((\d+),(\d+),"',old)}
assert Counter(r['status'] for r in rows)=={'existing_exact_key':12,'new_editorial_locator':72}
assert ElementTree.parse(p/'axles.svg').getroot().get('viewBox')=='0 0 320 291'
print('5 checks: exact pairs, device branches, axle dispatch, archive keys, original figure')
