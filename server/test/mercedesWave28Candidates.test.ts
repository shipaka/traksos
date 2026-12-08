import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const packs=[['cab',478],['aux',331],['safety',174],['remaining',55],['eapu',164],['mcm',357]] as const;
test('Mercedes wave 28 keeps literal scoped identifiers in candidate intake',()=>{
  const keys=new Set<string>(),variants=new Set<string>();
  for(const [name,count] of packs){
    const raw=readFileSync(new URL('../data/dtc-candidates/mercedes-wave28-'+name+'.json',import.meta.url),'utf8');
    const report=inspectIntake(raw);
    assert.equal(report.received,count);
    assert.equal(report.uniqueIdentities,count);
    assert.equal(report.duplicateRows,0);
    assert.deepEqual(report.conflictingIdentities,[]);
    for(const [,r] of report.unique){
      assert.equal(r.protocol,'OEM');
      assert.equal(r.evidence,'candidate');
      assert.equal(r.make,'MERCEDES-BENZ');
      assert.match(r.code,/^[0-9A-F]{6}$/);
      assert.match(r.variant,/^MB_(WIS|MP4)_/);
      const key=JSON.stringify([r.variant,r.code]);
      assert.ok(!keys.has(key),key);
      keys.add(key);variants.add(r.variant);
    }
  }
  assert.equal(keys.size,1559);
  assert.equal(variants.size,25);
  assert.ok(variants.has('MB_WIS_EAPU_HALDEX_2020'));
  assert.ok(variants.has('MB_WIS_EAPU_KNORR_2020'));
});
