import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {archivePage,archiveSeed,numberKey} from '../src/services/shopArchive.ts';
import {makeKey,modelSearch,seriesKey} from '../src/services/shopModels.ts';
import {catalogAdmissionReason,referenceExactQueryNumber} from '../src/domain/shopSearchTerms.ts';

const sourcePages={tangde:85,topcover:114,wabco:148,sinotruk:48,luzar:52,oe_germany:14,krauf:249} as const;
type SourceId=keyof typeof sourcePages;
type Application={make:string;series:string;model:string;engine:string;dates:string;limits:string;source_page?:number};
type SourceRow={
  batch_id:string;product_id:string;source_id:SourceId;source_pages:number[];source_sha256:string;
  brand:string;article:string;category:string;name:string;search_aliases:string;
  runtime_include:boolean;vin_verified:boolean;references_verified_as_analogs:boolean;
  applications:Application[];
};
type Triple=[category:string,brand:string,article:string];
type Sample=readonly [source:SourceId,brand:string,article:string,category:string];
const sourceFile=new URL('../../scripts/shop-catalog/data/supplied-20261226.jsonl.gz',import.meta.url);
const rows:SourceRow[]=gunzipSync(readFileSync(sourceFile),{maxOutputLength:100_000_000})
  .toString('utf8').trim().split('\n').map(line=>JSON.parse(line));
const identity=(brand:string,article:string)=>JSON.stringify([numberKey(brand),numberKey(article)]);
const sourceByIdentity=new Map(rows.map(row=>[identity(row.brand,row.article),row]));
const modelLabel=(make:string,series:string)=>JSON.stringify([makeKey(make),seriesKey(series)]);
function sourceRow(brand:string,article:string){
  const row=sourceByIdentity.get(identity(brand,article));
  assert.ok(row,`missing source row: ${brand} ${article}`);
  return row;
}
function modelHas(query:string,brand:string,article:string,category:string){
  const match=modelSearch(query);
  const triples:Triple[]=match?JSON.parse(match.ids):[];
  return triples.some(row=>row[0]===category&&row[1]===brand&&row[2]===article);
}

// Every sample was state=added in supplied-catalogues-report.json against
// base 41ce6a0ee545c2b113bd10218407512a143d6730, not an existing WABCO duplicate.
// The CI test uses versioned input/runtime only; it needs no scratch report.
const addedSamples:readonly Sample[]=[
  ['krauf','KRAUF','KR0000P','fuel'],
  ['krauf','KRAUF','KR0001P','fuel'],
  ['luzar','LUZAR','LB 0226','engine'],
  ['luzar','LUZAR','LB 0302','engine'],
  ['oe_germany','OE Germany','02 0100 083400','engine'],
  ['oe_germany','OE Germany','02 0100 083600','engine'],
  ['sinotruk','Sinotruk','0501.215.163','filtration'],
  ['sinotruk','Sinotruk','0501.224.620','engine'],
  ['sinotruk','Sinotruk','712W12210-0101+001','fuel'],
  ['tangde','TangDe','TD01-02-002CL','light'],
  ['tangde','TangDe','TD01-50-001AL','light'],
  ['tangde','TangDe','TD01-50-009AL','light'],
  ['tangde','TangDe','TD01-51-001AL','light'],
  ['tangde','TangDe','TD06-51-008','cabin'],
  ['topcover','TopCover','T0002-1001','suspension'],
  ['topcover','TopCover','T0002-1002','suspension'],
  ['wabco','WABCO','10 410 849','brakes'],
  ['wabco','WABCO','40 100 001','brakes'],
];

test('all supplied rows pass the public admission and exact-number gates without verified claims',()=>{
  assert.ok(rows.length>0);
  const sources=new Set<string>(),ids=new Set<string>(),identities=new Set<string>();
  for(const row of rows){
    const context=`${row.source_id} ${row.brand} ${row.article}`;
    assert.equal(row.batch_id,'supplied-20261226',context);
    assert.equal(row.runtime_include,true,context);
    assert.equal(row.vin_verified,false,context);
    assert.equal(row.references_verified_as_analogs,false,context);
    assert.equal(catalogAdmissionReason({brand:row.brand,article:row.article,name:row.name,
      searchTerms:row.search_aliases}),null,context);
    const exact=referenceExactQueryNumber(row.article);
    assert.notEqual(exact,null,context);
    assert.equal(exact,numberKey(row.article),context);
    assert.ok(Object.hasOwn(sourcePages,row.source_id),context);
    assert.match(row.source_sha256,/^[a-f0-9]{64}$/,context);
    assert.ok(Array.isArray(row.source_pages)&&row.source_pages.length>0,context);
    for(const page of row.source_pages){
      assert.ok(Number.isInteger(page)&&page>=1&&page<=sourcePages[row.source_id],context);
    }
    assert.ok(row.product_id&&!ids.has(row.product_id),context);
    const key=identity(row.brand,row.article);
    assert.ok(!identities.has(key),`duplicate manufacturer/number: ${context}`);
    ids.add(row.product_id);identities.add(key);sources.add(row.source_id);
  }
  assert.deepEqual([...sources].sort(),Object.keys(sourcePages).sort());
});

test('the packer validates supplied model scope and runs its seven synthetic regressions in CI',()=>{
  // Pure input validation plus temporary synthetic databases, never a runtime repack.
  // -B avoids writing Python cache files into the checkout.
  execFileSync('python3',['-B','-c',[
    'import sys, unittest',
    'from pathlib import Path',
    'from supplied_catalogues import read_records',
    'read_records(Path("data/supplied-20261226.jsonl.gz"))',
    'suite = unittest.defaultTestLoader.loadTestsFromName("test_supplied_catalogues")',
    'assert suite.countTestCases() >= 7, "missing supplied catalogue regression coverage"',
    'result = unittest.TextTestRunner(verbosity=2).run(suite)',
    'sys.exit(0 if result.wasSuccessful() else 1)',
  ].join('\n')],{
    cwd:fileURLToPath(new URL('../../scripts/shop-catalog/',import.meta.url)),
    encoding:'utf8',timeout:60_000,maxBuffer:1_000_000,stdio:['ignore','pipe','pipe'],
  });
});

test('new SKUs from each supplied catalogue resolve as inactive exact-number references',()=>{
  const checked=new Map<SourceId,number>();
  for(const [source,brand,article,category] of addedSamples){
    const row=sourceRow(brand,article),context=`${source}: ${brand} ${article}`;
    assert.equal(row.source_id,source,context);
    assert.equal(row.category,category,context);
    for(const query of [article,numberKey(article)]){
      const part=archivePage('all',query,0,100).rows.find(part=>part.brand===brand&&part.article===article);
      assert.ok(part,`${context}, query=${query}`);
      assert.equal(part.category,category,context);
      assert.ok(part.name.trim(),context);
      const seed=archiveSeed(part);
      assert.equal(seed.active,false,context);
      assert.equal(seed.inStock,false,context);
      assert.equal(seed.price,0,context); // Existing unavailable-reference sentinel, not an offer.
    }
    checked.set(source,(checked.get(source)??0)+1);
  }
  for(const source of Object.keys(sourcePages) as SourceId[]){
    assert.ok((checked.get(source)??0)>=2,`two added samples required for ${source}`);
  }
});

test('leading zeroes and compound plus identifiers survive exact lookup',()=>{
  for(const [article,exact,lossy] of [
    ['0501.215.163','0501215163','501215163'],
    ['712W12210-0101+001','712W122100101+001','712W122100101001'],
  ]){
    assert.equal(referenceExactQueryNumber(article),exact);
    assert.ok(archivePage('all',exact,0,100).rows.some(p=>p.brand==='Sinotruk'&&p.article===article));
    assert.ok(!archivePage('all',lossy,0,100).rows.some(p=>p.brand==='Sinotruk'&&p.article===article),lossy);
  }
});

test('new source model hints retain Cyrillic makes and exact truck generations',()=>{
  for(const [query,brand,article,category] of [
    ['Nissan D21 L4','KRAUF','KR0000P','fuel'],
    ['ГАЗ 3302','LUZAR','LB 0302','engine'],
    ['ИЖ 2715','LUZAR','LB 0226','engine'],
    ['Sinotruk C7H MAX','Sinotruk','0501.215.163','filtration'],
    ['Mercedes-Benz ACTROS MP1','TangDe','TD01-50-001AL','light'],
    ['Mercedes-Benz ACTROS MP2','TangDe','TD01-50-009AL','light'],
    ['Volvo FH12','TangDe','TD01-51-001AL','light'],
    ['Volvo FH16','TangDe','TD06-51-008','cabin'],
    ['DAF XF 105','TopCover','T0002-1001','suspension'],
    ['MAN L2000','WABCO','40 100 001','brakes'],
  ])assert.ok(modelHas(query,brand,article,category),`${query}: ${brand} ${article}`);

  for(const [query,article] of [
    ['Mercedes-Benz ACTROS MP2','TD01-50-001AL'],
    ['Mercedes-Benz ACTROS MP1','TD01-50-009AL'],
    ['Mercedes-Benz ACTROS','TD01-50-001AL'],
    ['Volvo FH16','TD01-51-001AL'],
    ['Volvo FH','TD01-51-001AL'],
  ])assert.ok(!modelHas(query,'TangDe',article,'light'),`${query} must not inherit ${article}`);
  assert.ok(!modelHas('ГАЗ 2217','LUZAR','LB 0302','engine'));
  assert.ok(!modelHas('Sinotruk C7H','Sinotruk','0501.215.163','filtration'));
});

test('source dates and engine limitations remain text rather than vehicle model labels',()=>{
  const rejectedLabels=new Set([
    ['ГАЗ','2217'],['ГАЗ','3221'],['Volvo','2002'],['Volvo','2005'],
    ['MAN','D0834'],['MAN','D0836'],['Volvo','B10M Mk2'],
    ['Mercedes-Benz','Citaro'],['MAN','LION’S COACH'],['IVECO BUS','MIDYS'],
  ].map(([make,series])=>modelLabel(make,series)));
  for(const row of rows){
    for(const app of row.applications){
      const context=`${row.brand} ${row.article}: ${app.make} ${app.series}`;
      for(const field of ['make','series','model','engine','dates','limits'] as const){
        assert.equal(typeof app[field],'string',`${context}, ${field}`);
      }
      assert.ok(app.make.trim()&&app.series.trim()&&app.model.trim(),context);
      assert.doesNotMatch(app.series,/^(?:19|20)\d{2}$/,context);
      assert.ok(!rejectedLabels.has(modelLabel(app.make,app.series)),context);
    }
  }
  assert.ok(sourceRow('KRAUF','KR0000P').applications.some(app=>app.make==='Nissan'&&app.series==='D21 L4'
    &&app.dates==='1992-1994'&&app.limits.includes('1992-1994')));
  assert.ok(sourceRow('TopCover','T0002-1001').applications.some(app=>app.series==='XF 105'&&app.dates==='2005>'));
  assert.ok(sourceRow('LUZAR','LB 0302').applications.some(app=>app.make==='ГАЗ'&&app.series==='3302'
    &&app.engine==='ЗМЗ 402'&&app.limits.includes('ЗМЗ 402')));
});

test('runtime model groups contain only explicit new source links and no engine-only OE fitments',()=>{
  const expected=new Map<string,Set<string>>();
  for(const [,brand,article,category] of addedSamples){
    expected.set(JSON.stringify([category,brand,article]),
      new Set(sourceRow(brand,article).applications.map(app=>modelLabel(app.make,app.series))));
  }
  const oeRows=rows.filter(row=>row.source_id==='oe_germany');
  assert.ok(oeRows.length>0);
  for(const row of oeRows){
    assert.deepEqual(row.applications,[],`engine data is not vehicle fitment: ${row.article}`);
    expected.set(JSON.stringify([row.category,row.brand,row.article]),new Set());
  }
  const actual=new Map([...expected.keys()].map(key=>[key,new Set<string>()]));
  const data:{groups:[make:string,series:string,items:Triple[]][]}=JSON.parse(gunzipSync(
    readFileSync(new URL('../src/shop-data/models.json.gz',import.meta.url)),{maxOutputLength:16_000_000}).toString('utf8'));
  for(const [make,series,items] of data.groups){
    for(const item of items)actual.get(JSON.stringify(item))?.add(modelLabel(make,series));
  }
  for(const [item,labels] of expected){
    assert.deepEqual([...actual.get(item)!].sort(),[...labels].sort(),item);
  }
});
