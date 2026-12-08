import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
test('GS II AD00.19-N-9012GA preserves 122 exact source identifiers',()=>{
  const report=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-gsii-ad9012ga-w33.json',import.meta.url),'utf8'));
  assert.equal(report.received,122);
  assert.equal(report.uniqueIdentities,122);
  assert.equal(report.duplicateRows,0);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r);
  for(const [page,count] of [[43,34],[44,38],[45,39],[46,11]])assert.equal(rows.filter(r=>r.source.endsWith('#page='+page)).length,count);
  for(const r of rows){
    assert.equal(r.evidence,'candidate');
    assert.equal(r.ecu,'GS');
    assert.equal(r.variant,'GSII_AD00.19-N-9012GA_BM930_932_933_934');
    assert.match(r.code,/^[0-9]{4}$/);
  }
  assert.match(rows.find(r=>r.code==='4443')!.description,/B2/);
  assert.match(rows.find(r=>r.code==='5240')!.description,/P3/);
});
