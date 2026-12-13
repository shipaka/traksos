import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {collectScaniaOpticruiseNavigation} from '../src/ops/prepareScaniaOpticruiseNavigation.ts';

test('groups every archived code exactly once without inventing model or vehicle year',async()=>{
  const result=await collectScaniaOpticruiseNavigation();
  const codes=result.nodes.flatMap(x=>x.codes);
  const original=JSON.parse(await readFile(new URL('../data/dtc-editorial/scania-opticruise-1995-cards.json',import.meta.url),'utf8')).cards;
  assert.equal(result.nodes.length,10);
  assert.equal(result.records,64);
  assert.deepEqual(codes.map(x=>x.code).sort(),original.map((x:{code:string})=>x.code).sort());
  assert.equal(new Set(codes.map(x=>x.canonicalId)).size,64);
  assert.equal(result.hierarchy.vehicleModel,null);
  assert.equal(result.hierarchy.vehicleYear,null);
  assert.equal(result.hierarchy.documentEditionYear,1995);
  assert.equal(result.publicationReady,false);
  assert.equal(result.rights,'manual-review-required');
  assert.equal(codes.some(x=>x.code==='E050'||x.code==='E051'),false);
  for(const row of codes)assert.ok(row.candidateId&&row.source.locator);
});

test('missing data remains explicit and the only linked asset is an editorial reference',async()=>{
  const result=await collectScaniaOpticruiseNavigation();
  const linked=result.nodes.flatMap(x=>x.codes).filter(x=>x.illustration!==null);
  const bytes=await readFile(new URL('../data/dtc-editorial/illustrations/'+result.illustration.file,import.meta.url));
  assert.deepEqual(result.counts,{linked:36,unillustrated:28,locationMissing:64,measurementsMissing:64,wiringMissing:64});
  assert.equal(result.illustration.sha256,createHash('sha256').update(bytes).digest('hex'));
  assert.ok(linked.every(x=>x.illustration?.file===result.illustration.file&&x.illustration.caption.ru&&x.illustration.caption.en));
  assert.equal(result.nodes.find(x=>x.id==='unexpected-output')?.codes[0].code,'E061');
  assert.equal(result.nodes.find(x=>x.id==='output-current')?.codes[0].code,'E065');
  assert.deepEqual(await collectScaniaOpticruiseNavigation(),result);
});
