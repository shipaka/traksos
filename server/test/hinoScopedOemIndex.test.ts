import test from 'node:test';
import assert from 'node:assert/strict';
import {collectHinoScopedOemIndex,lookupHinoScopedOem} from '../src/ops/prepareHinoScopedOemIndex.ts';

test('keeps 120 canonical cards and all eight context collisions without publishing',async()=>{
  const index=await collectHinoScopedOemIndex();
  const rows=index.paths.flatMap(x=>x.rows);
  assert.equal(index.records,120);
  assert.equal(new Set(rows.map(x=>x.canonicalId)).size,120);
  assert.deepEqual(index.paths.map(x=>x.rows.length),[60,12,37,11]);
  assert.equal(index.uniqueSpellings,112);
  assert.deepEqual(index.ambiguous,['P0500','P0501','U0073','U0101','U0104','U0121','U0132','U0155']);
  assert.deepEqual(index.paths.map(x=>[x.modelFitment,x.vehicleYear]),Array.from({length:4},()=>[null,null]));
  assert.equal(index.publicationReady,false);
  assert.equal(index.rights,'manual-review-required');
  assert.equal(index.illustration.linkedRecords,120);
  assert.ok(rows.every(x=>x.source.locator&&x.candidateId));
});

test('an ambiguous code requires the reader to choose the ECU; an unrelated scope never falls back',async()=>{
  const index=await collectHinoScopedOemIndex();
  for(const code of index.ambiguous){
    const result=lookupHinoScopedOem(index,code);
    assert.equal(result.outcome,'choose-controller');
    assert.equal(result.rows.length,2);
    for(const r of result.rows){
      const scoped=lookupHinoScopedOem(index,code,r.scopeId);
      assert.deepEqual(scoped.rows,[r]);
      assert.equal(scoped.outcome,'editorial-candidate');
    }
  }
  assert.equal(lookupHinoScopedOem(index,' p0500 ','hydraulic-abs').outcome,'not-in-packet');
  for(const other of ['31','110:0','SPN 110 FMI 0','P-0500','C1401/C1405']){
    assert.equal(lookupHinoScopedOem(index,other).outcome,'unsupported-format');
  }
  assert.deepEqual(await collectHinoScopedOemIndex(),index);
});
