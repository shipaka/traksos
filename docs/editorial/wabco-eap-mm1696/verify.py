from pathlib import Path
from xml.etree import ElementTree
import csv,re

p=Path(__file__).resolve().parent
with (p/'pairs.tsv').open() as f:
    rows={(int(r['spn']),int(r['fmi'])):r for r in csv.DictReader(f,delimiter='\t')}
archive=(p.parents[2]/'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/WabcoAirRadarReference.kt').read_text()
assert len(rows)==22 and rows.keys()=={(int(a),int(b)) for a,b in re.findall(r'WABCO_EAP_MM1696,"SPN (\d+) FMI (\d+)"',archive)}
assert sum(len(r['mm1696_pdf_pages'].split(',')) for r in rows.values())==28
assert sum(bool(r['mmbsp_pdf']) for r in rows.values())==9 and sum(bool(r['abs_e_pdf']) for r in rows.values())==10
assert all(not (r['mmbsp_pdf'] and r['abs_e_pdf']) for r in rows.values())
assert rows[520310,7]['applicability']=='ecad_only' and rows[812,5]['applicability']=='hold_source_wording'
assert ElementTree.parse(p/'lookup.svg').getroot().get('viewBox') == '0 0 320 300'
print('5 checks: archive, occurrences, scoped links, explicit holds, original figure')
