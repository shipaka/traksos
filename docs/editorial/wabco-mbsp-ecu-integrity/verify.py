"""Check the editor-only index and optionally compare original PDF positions."""
import csv, hashlib, re, subprocess, sys
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree

root=Path(__file__).resolve().parent
pdf_sha='4021189dfc5fedcc869b36ebc6330ac7556ba2eb03212ac77ba7722dbe7abcde'
row_re=re.compile(r'^\s*(\d{3,6})\s*-\s*(\d{1,2})\s*=')

def group(spn):
    if spn==523000: return 'parameter-validation'
    if 523100<=spn<=523119: return 'safety-monitor'
    return {524270:'nvm-524270',524271:'nvm-524271',524272:'nvm-524272'}[spn]

def source_rows(pdf):
    assert hashlib.sha256(Path(pdf).read_bytes()).hexdigest()==pdf_sha
    found={}
    for p,s in enumerate(subprocess.check_output(['pdftotext','-layout',pdf,'-'],text=True).split('\f'),1):
        if not 86<=p<=101: continue
        lines=s.splitlines()
        for i,line in enumerate(lines):
            m=row_re.match(line)
            if not m: continue
            spn,fmi=map(int,m.groups())
            if not (spn==523000 or 523100<=spn<=523119 or 524270<=spn<=524272): continue
            end=next((k for k in range(i+1,len(lines)) if row_re.match(lines[k])),len(lines))
            hint='reserved_in_first_column' if any('reserved' in l[:22].lower() for l in lines[i:end]) else 'scope_review'
            assert (spn,fmi) not in found
            found[spn,fmi]=(p,hint)
    return found

def existing():
    catalog=root.parents[2]/'mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/TruckVendorDtcCatalog.kt'
    return {(int(a),int(b)) for a,b in re.findall(r'\babs\((\d+),(\d+),"',catalog.read_text())}

def verify(pdf=None):
    rows=list(csv.DictReader((root/'index.tsv').read_text().splitlines(),delimiter='\t'))
    keys=[(int(r['spn']),int(r['fmi'])) for r in rows]
    assert len(rows)==len(set(keys))==113 and keys==sorted(keys)
    assert Counter(r['node'] for r in rows)=={'parameter-validation':6,'safety-monitor':37,'nvm-524270':31,'nvm-524271':31,'nvm-524272':8}
    assert Counter(r['source_label'] for r in rows)=={'reserved_in_first_column':59,'scope_review':54}
    foundation=existing()
    locators={}
    for key,r in zip(keys,rows):
        p=int(r['pdf_page'])
        assert 86<=p<=101 and group(key[0])==r['node']
        assert r['existing_mbsp_key']==('yes' if key in foundation else 'no')
        locators[key]=(p,r['source_label'])
    assert (523113,22) not in locators
    assert (524270,11) not in locators and (524271,11) not in locators
    assert locators[523000,2]==(86,'scope_review') and locators[523110,31]==(90,'scope_review')
    if pdf: assert locators==source_rows(pdf)
    assert ElementTree.parse(root/'ecu-index.svg').getroot().get('viewBox')=='0 0 320 229'
    print(f'113 exact locators; 59 first-column reserved labels; 5 groups; {sum(k in foundation for k in keys)} existing WABCO mBSP Mini keys; 1 original figure')

if __name__=='__main__': verify(sys.argv[1] if len(sys.argv)>1 else None)
