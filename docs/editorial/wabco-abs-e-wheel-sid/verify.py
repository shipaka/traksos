"""Validate only the editorial locators; optional exact two-PDF cross-check."""
import csv, hashlib, re, subprocess, sys
from collections import Counter
from pathlib import Path
from xml.etree import ElementTree
root=Path(__file__).resolve().parent
def pdf_pages(path,hash_):
    assert hashlib.sha256(Path(path).read_bytes()).hexdigest()==hash_
    return subprocess.check_output(['pdftotext','-layout',path,'-'],text=True).split('\f')

def sources(epdf,mpdf):
    e=pdf_pages(epdf,'d11da9af6769e456a092f09ce369b90696a51b9609dd5bf88d4b17983c9fea9d')
    m=pdf_pages(mpdf,'4021189dfc5fedcc869b36ebc6330ac7556ba2eb03212ac77ba7722dbe7abcde')
    out={}
    for p,s in enumerate(e,1):
        if not 93<=p<=107: continue
        for a,b,c in re.findall(r'^\s*(7(?:89|9\d)|800)\s{2,}(\d{1,2})\s{2,}(\d{1,2})(?:\s|$)',s,re.M):
            k=tuple(map(int,(a,b,c)))
            assert k not in out
            out[k]=p
    adjacent={}
    for p,s in enumerate(m,1):
        if not 32<=p<=44: continue
        for a,b in re.findall(r'^\s*(7(?:89|9\d)|800)\s*-\s*(\d{1,2})\s*=',s,re.M):
            adjacent[int(a),int(b)]=p
    assert len(adjacent)==84
    return out,adjacent

def node(k):
    if (k[0],k[2])==(789,13): return 'brake-performance-disputed'
    return 'wheel-speed-locator' if k[0]<=794 else 'abs-modulator-locator'

def verify(args):
    rows=list(csv.DictReader((root/'index.tsv').read_text().splitlines(),delimiter='\t'))
    triples=[tuple(int(r[c]) for c in ('spn','sid','fmi')) for r in rows]
    pairs=Counter((k[0],k[2]) for k in triples)
    assert len(triples)==len(set(triples))==92 and sorted(triples)==triples
    assert len(pairs)==91 and {k for k,n in pairs.items() if n>1}=={(789,13)}
    assert Counter(r['node'] for r in rows)=={'wheel-speed-locator':72,'abs-modulator-locator':18,'brake-performance-disputed':2}
    assert sorted((k[1],int(r['mm0112_pdf_page'])) for k,r in zip(triples,rows) if (k[0],k[2])==(789,13))==[(1,94),(3,98)]
    matching={(k[0],k[2]) for k,r in zip(triples,rows) if r['mm1719_pdf_page_same_numbers']}
    assert len(matching)==61
    if args:
        assert len(args)==2
        e,m=sources(*args)
        assert e=={k:int(r['mm0112_pdf_page']) for k,r in zip(triples,rows)}
        assert len(set(m)-set(pairs))==23 and len(set(pairs)-set(m))==30
        assert all(r['mm1719_pdf_page_same_numbers']==str(m.get((k[0],k[2]),'')) for k,r in zip(triples,rows))
    assert all(r['node']==node(k) for k,r in zip(triples,rows))
    assert all(r['review']==('ambiguous_sid' if pairs[k[0],k[2]]>1 else 'scope_review') for k,r in zip(triples,rows))
    assert ElementTree.parse(root/'namespace.svg').getroot().get('viewBox')=='0 0 320 198'
    print('92 triplets, 91 pair codes, 61 shared numbers, 1 two-SID pair, 1 original figure')
if __name__=='__main__':verify(sys.argv[1:])
