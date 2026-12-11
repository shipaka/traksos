from pathlib import Path
import json
from xml.etree import ElementTree

folder = Path(__file__).resolve().parent
package = json.loads((folder / 'cards.json').read_text())
low, high = package['cards']
assert package['status'] == 'review-only' and package['printedPages'] == [17,18]
assert set(low['options']) == {'353-022','353-023'} and set(high['options']) == {'353-026','353-027'}
for c,count in ((low,9),(high,10)):
    pins = [r[0] for r in c['rows']]
    assert len(pins) == len(set(pins)) == count and not set(pins) & set(c['notListed'])
    assert sorted(pins + c['notListed']) == list(range(1,c['cavities']+1))
    root = ElementTree.parse(folder / c['illustration']).getroot()
    assert root.attrib.get('viewBox') == '0 0 320 376'
assert all(row[-2:] == [None,None] for row in low['rows'])
assert {tuple(row[-2:]) for row in high['rows'] if row[-2]} == {(1,4),(2,1),(3,5),(4,2),(5,6),(6,3)}
assert high['variantHolds'] == [dict(signal='120B',defaultCavity=8,earlyCavity=17,confirmedOnVehicle=False)]
print('5 checks: scope, editions, contact partition, circuit separation, original SVG and early variant')
