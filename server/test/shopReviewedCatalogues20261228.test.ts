import {test} from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {gunzipSync} from 'node:zlib';
import {archivePage, archiveSeed, numberKey, safePart} from '../src/services/shopArchive.ts';
import {catalogAdmissionReason, referenceExactQueryNumber} from '../src/domain/shopSearchTerms.ts';

type Application = {make:string;series:string;model:string;engine:string;dates:string;limits:string;scope:string};
type Row = {
  batch_id:string;product_id:string;brand:string;article:string;category:string;name:string;
  runtime_include:boolean;vin_verified:boolean;references_verified_as_analogs:boolean;
  source_id:string;evidence_refs:string[];applications:Application[];
};
const data = new URL('../../scripts/shop-catalog/data/', import.meta.url);
const rows:Row[] = readFileSync(new URL('supplied-review-20261228-r4.jsonl',data),'utf8')
  .trim().split('\n').map(line=>JSON.parse(line));
const rowFor=(article:string)=>{
  const found=rows.find(row=>row.article===article);
  assert.ok(found, article);
  return found;
};

test('reviewed batch passes the runtime admission contract and resolves every exact SKU',()=>{
  assert.equal(rows.length,251);
  const counts:Record<string,number>={};
  const identities=new Set<string>();
  for(const row of rows){
    const context=`${row.brand} ${row.article}`;
    assert.equal(row.batch_id,'reviewed-20261228-r4',context);
    assert.equal(row.runtime_include,true,context);
    assert.equal(row.vin_verified,false,context);
    assert.equal(row.references_verified_as_analogs,false,context);
    assert.equal(catalogAdmissionReason(row),null,context);
    assert.equal(referenceExactQueryNumber(row.article),numberKey(row.article),context);
    const key=numberKey(row.brand)+':'+numberKey(row.article);
    assert.ok(!identities.has(key),context);
    identities.add(key);
    counts[row.brand]=(counts[row.brand]??0)+1;
    for(const query of [row.article,numberKey(row.article)]){
      const found=archivePage('all',query,0,100).rows.filter(part=>
        part.brand===row.brand&&numberKey(part.article)===numberKey(row.article));
      assert.equal(found.length,1,`${context}: ${query}`);
      assert.deepEqual({...found[0]},{brand:row.brand,article:row.article,category:row.category,name:row.name});
      assert.equal(safePart(found[0]),true,context);
      const seed=archiveSeed(found[0]);
      assert.equal(seed.active,false,context);
      assert.equal(seed.inStock,false,context);
      assert.equal(seed.price,0,context);
    }
  }
  assert.deepEqual(counts,{TangDe:240,KRAUF:3,LUZAR:8});
});

test('only explicit application rows add model hints; source-only and conflicted rows do not',()=>{
  const manifest=JSON.parse(readFileSync(new URL('../src/shop-data/manifest.json',import.meta.url),'utf8'));
  const models:{index:string;groups:[string,string,[string,string,string][]][]}=JSON.parse(gunzipSync(
    readFileSync(new URL('../src/shop-data/models.json.gz',import.meta.url)),{maxOutputLength:16_000_000}).toString('utf8'));
  assert.equal(models.index,manifest.index.sha);
  const membership=new Map<string,Set<string>>();
  for(const [make,series,items] of models.groups){
    for(const [category,brand,article] of items){
      const key=JSON.stringify([category,brand,article]);
      const groups=membership.get(key)??new Set<string>();
      groups.add(JSON.stringify([make,series]));
      membership.set(key,groups);
    }
  }
  for(const row of rows){
    const expected=new Set(row.applications.map(app=>JSON.stringify([app.make,app.series])));
    const found=membership.get(JSON.stringify([row.category,row.brand,row.article]))??new Set<string>();
    assert.deepEqual(found,expected,`${row.brand} ${row.article}`);
    for(const app of row.applications)assert.equal(app.scope,'freight_lcv');
  }
  assert.equal(rows.reduce((sum,row)=>sum+row.applications.length,0),23);
  assert.equal(rows.filter(row=>row.applications.length>0).length,10);
  assert.deepEqual(rowFor('LRAC 1504').applications,[]);
  for(const article of ['LRc HUPr96100','LRc HUPr96250']){
    const app=rowFor(article).applications[0];
    assert.equal(app.engine,'');
    assert.match(app.limits,/соответствие между ними не задано/);
  }
  for(const app of rowFor('KR1068F').applications){
    assert.equal(app.dates,'');
    assert.equal(app.engine,'');
    assert.match(app.limits,/Дата приведена буквально/);
  }
  assert.equal(rowFor('LRc 081H5').article.includes('\u0441'),false);
});

test('reviewed importer validates versioned input and runs its preservation regressions in CI',()=>{
  execFileSync('python3',['-B','-c',[
    'import sys, unittest',
    'from pathlib import Path',
    'from reviewed_catalogues import load_registry, load_records',
    'registry, sha = load_registry(Path("data/supplied-source-evidence-20261228-r4.jsonl"))',
    'rows, _ = load_records(Path("data/supplied-review-20261228-r4.jsonl"), registry, sha)',
    'assert len(rows) == 251',
    'suite = unittest.defaultTestLoader.loadTestsFromName("test_reviewed_catalogues")',
    'assert suite.countTestCases() >= 6',
    'result = unittest.TextTestRunner(verbosity=2).run(suite)',
    'sys.exit(0 if result.wasSuccessful() else 1)',
  ].join('\n')],{
    cwd:fileURLToPath(new URL('../../scripts/shop-catalog/',import.meta.url)),
    encoding:'utf8',timeout:60_000,maxBuffer:1_000_000,stdio:['ignore','pipe','pipe'],
  });
});
