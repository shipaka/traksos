"""Verify editor-only references; optional pinned OEM PDF cross-check."""
import csv, hashlib, re, subprocess, sys
from collections import Counter, defaultdict
from pathlib import Path
from xml.etree import ElementTree

root = Path(__file__).resolve().parent
pdf_sha = '4021189dfc5fedcc869b36ebc6330ac7556ba2eb03212ac77ba7722dbe7abcde'
esc = {1807:'steering-angle',1808:'yaw-rate',1809:'lateral-acceleration',1810:'longitudinal-acceleration'}
def group(spn):
    if spn in esc:
        return esc[spn]
    assert 520501 <= spn <= 520516
    return f'polewheel-axle-{(spn - 520501)//2 + 1}-{"left" if spn % 2 else "right"}'

def source_rows(pdf):
    assert hashlib.sha256(Path(pdf).read_bytes()).hexdigest() == pdf_sha
    out = defaultdict(list)
    for page, data in enumerate(subprocess.check_output(['pdftotext','-layout',pdf,'-'], text=True).split('\f'),1):
        for spn, fmi in re.findall(r'^\s*(\d{3,6})\s*-\s*(\d{1,2})\s*=',data,re.M):
            spn, fmi = int(spn), int(fmi)
            if spn in esc or 520501 <= spn <= 520516:
                out[spn,fmi].append(page)
    return out

def archive():
    k = root.parents[2] / 'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/TruckVendorDtcCatalog.kt'
    return {(int(a),int(b)) for a,b in re.findall(r'\babs\((\d+),(\d+),"',k.read_text())}

def verify(pdf=None):
    rows = list(csv.DictReader((root/'index.tsv').read_text().splitlines(), delimiter='\t'))
    keys = [(int(r['spn']),int(r['fmi'])) for r in rows]
    assert len(rows) == len(set(keys)) == 134 and keys == sorted(keys)
    assert Counter(a for a,b in keys if a in esc) == {1807:12,1808:13,1809:8,1810:5}
    assert all({b for a,b in keys if a == spn} == {2,7,9,10,13,14} for spn in range(520501,520517))
    assert len({r['node'] for r in rows}) == 20
    old = archive()
    pages = {}
    for key,r in zip(keys,rows):
        assert r['node'] == group(key[0])
        entries = list(map(int,r['pdf_pages'].split(',')))
        assert all((47 <= p <= 53) if key[0] in esc else (56 <= p <= 80) for p in entries)
        assert r['archive_exact_key'] == ('yes' if key in old else 'no')
        assert r['review'] == ('source_has_two_entries' if len(entries)>1 else 'locator_only')
        pages[key] = entries
    assert {k for k,v in pages.items() if len(v)>1} == {(1807,2)}
    assert pages[1807,2] == [47,47]
    if pdf:
        assert pages == source_rows(pdf)
    for f in ('esc.svg','axles.svg'):
        d=ElementTree.parse(root/f).getroot()
        assert d.get('viewBox','').startswith('0 0 320 ')
        assert d.find('{http://www.w3.org/2000/svg}title') is not None
    archived=sum(r['archive_exact_key']=='yes' for r in rows)
    print(f'134 exact locator pairs, 135 source rows; {archived} exact keys already present, {134-archived} index-only; 20 groups; 2 author figures')
if __name__ == '__main__':
    verify(sys.argv[1] if len(sys.argv)>1 else None)
