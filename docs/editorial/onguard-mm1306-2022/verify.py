from collections import Counter
import csv
import re
from pathlib import Path
from xml.etree import ElementTree

folder = Path(__file__).resolve().parent
with (folder/'reference.tsv').open() as f:
    rows = list(csv.DictReader(f, delimiter='\t'))
pairs = [(int(r['spn']),int(r['fmi'])) for r in rows]
assert len(rows) == len(set(pairs)) == 89
archive = {p:int(r['pdf_2018']) for p,r in zip(pairs,rows) if r['state']=='archive_locator'}
actual = (folder.parents[2]/'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/WabcoAirRadarReference.kt').read_text()
assert archive == {(int(a),int(b)):int(c) for a,b,c in re.findall(r'WABCO_ONGUARD_MM1306,"SPN (\d+) FMI (\d+)"[^\n]*#page=(\d+)',actual)}
holds = {p for p,r in zip(pairs,rows) if r['state']=='hold_new_edition' and not r['pdf_2018'] and r['pdf_2022']=='38'}
assert holds == {(516528,2),(516529,2),(516530,2),(516531,12)}
assert Counter(int(r['pdf_2022']) for r in rows) == dict(zip(range(31,42), [10,11,10,9,6,8,10,8,5,8,4]))
assert len(Counter(r['node'] for r in rows)) == 7
assert ElementTree.parse(folder/'lookup.svg').getroot().get('viewBox') == '0 0 320 431'
print('5 checks: unique keys, prior catalog alignment, edition holds, page shape, node map')
