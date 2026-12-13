"""Read-only editorial acceptance for six exact TSV snapshots. No importer."""
from collections import defaultdict
import csv,hashlib,re,sys
from pathlib import Path
from xml.etree import ElementTree

HERE=Path(__file__).resolve().parent
SCOPE=('ZF','sBSP',12,'MM060125-v1')
def read(path):
    with path.open(encoding='utf-8') as f:return list(csv.DictReader(f,delimiter='\t'))

class Draft:
    def __init__(self,folder):
        self.oem={};self.pair={};self.by_spn=defaultdict(list);self.coverage=defaultdict(list)
        previous=26; all_pages=set();locators=0
        for m in read(HERE/'sources.tsv'):
            src=folder/(m['part']+'.tsv')
            assert hashlib.sha256(src.read_bytes()).hexdigest()==m['sha256'],src.name
            first,last=int(m['first']),int(m['last']);assert first==previous+1
            previous=last;expected_pages=set(range(first,last+1)); seen=set()
            rows=read(src); assert len(rows)==int(m['rows'])
            for row in rows:
                code=row['oem'];spn=int(row['spn']);fmi=int(row['fmi'])
                assert re.fullmatch('[PCBU][0-9A-F]{6}',code) and spn>=0 and 0<=fmi<=31
                pages=tuple(map(int,(row.get('pdf_pages') or row['pdf_page']).split(',')))
                assert pages and set(pages)<=expected_pages and code not in self.oem and (spn,fmi) not in self.pair
                entry=(code,spn,fmi,m['part'],row['node'],pages)
                self.oem[code]=self.pair[spn,fmi]=entry;self.by_spn[spn].append(entry)
                self.coverage[m['part'],row['node']].extend(pages)
                seen.update(pages);locators+=len(pages)
            assert seen==expected_pages
            all_pages.update(seen)
        assert all_pages==set(range(27,167))
        self.locators=locators

    def lookup(self,scope,*,oem=None,spn=None,fmi=None):
        if scope!=SCOPE:return 'scope_needed',()
        if oem is not None:
            if spn is not None or fmi is not None or not isinstance(oem,str):return 'invalid_format',()
            code=oem.strip().upper()
            if not re.fullmatch('[PCBU][0-9A-F]{6}',code,re.ASCII):return 'invalid_format',()
            hit=self.oem.get(code)
        else:
            if type(spn) is not int or spn<0:return 'invalid_format',()
            if fmi is None:
                options=tuple(sorted(self.by_spn.get(spn,()),key=lambda e:e[2]))
                return ('needs_fmi',options) if options else ('not_in_reviewed_slice',())
            if type(fmi) is not int or not 0<=fmi<=31:return 'invalid_format',()
            hit=self.pair.get((spn,fmi))
        return ('exact_editorial_locator',(hit,)) if hit else ('not_in_reviewed_slice',())

if __name__=='__main__':
    assert len(sys.argv)==2, 'Usage: python verify.py DIRECTORY_WITH_I_THROUGH_VI_TSV'
    a=Draft(Path(sys.argv[1]))
    assert len(a.oem)==len(a.pair)==780 and a.locators==783
    assert len(a.by_spn)==239 and sum(len(v)>1 for v in a.by_spn.values())==138
    assert max(map(len,a.by_spn.values()))==22
    mixed={k for k,v in a.by_spn.items() if len({e[3] for e in v})>1}
    assert mixed=={1045,799}
    for code,e in a.oem.items():
        assert a.lookup(SCOPE,oem=code.lower())==('exact_editorial_locator',(e,))
    for (s,f),e in a.pair.items():
        assert a.lookup(SCOPE,spn=s,fmi=f)==('exact_editorial_locator',(e,))
    for s,v in a.by_spn.items():
        state,options=a.lookup(SCOPE,spn=s)
        assert state=='needs_fmi' and set(options)==set(v)
    assert [x[2] for x in a.lookup(SCOPE,spn=799)[1]]==[3,4,5,13]
    assert [x[3] for x in a.lookup(SCOPE,spn=1045)[1]]==['I','II']
    assert a.lookup(SCOPE,spn=799,fmi=0)==('not_in_reviewed_slice',())
    assert a.lookup(SCOPE,spn=799,fmi=32)==('invalid_format',())
    assert a.lookup(SCOPE,oem='P1F0305',spn=799)==('invalid_format',())
    for scope in [None,('ZF','sBSP',24,'MM060125-v1'),('ZF','mBSP',12,'MM060125-v1'),('ZF','sBSP',12,'unknown')]:
        assert a.lookup(scope,spn=799,fmi=5)==('scope_needed',())
    for code,locs in {'P160303':(48,49),'C10F1E3':(100,101),'B06F0EA':(118,118)}.items():
        assert a.oem[code][5]==locs
    assert ElementTree.parse(HERE/'lookup-flow.svg').getroot().get('viewBox')=='0 0 320 307'
    coverage_rows=read(HERE/'coverage.tsv')
    assert len(coverage_rows)==len(a.coverage)==40
    assert len({name for _,name in a.coverage})==29
    for row in coverage_rows:
        pages=a.coverage[row['part'],row['node']]
        assert (int(row['locators']),int(row['first_pdf']),int(row['last_pdf']))==(len(pages),min(pages),max(pages))
    assert len({(r['part'],r['node']) for r in coverage_rows})==40
    assert a.oem['B14FBE2'][5]==(126,)
    assert a.oem['U1B040C'][5]==(150,)
    print('780 unique / 783 locators; 1560 exact; 239 partial; 40 coverage branches; scope and boundaries OK')
