import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const packs=[['legacy',468],['wis2012',395],['acm-ebs',880],['chassis',251],['network',108],['older',394]] as const;
test('Mercedes wave 27 candidate packages keep exact namespaces and literal identifiers',()=>{
  const keys=new Set<string>();
  const variants=new Set<string>();
  for(const [name,count] of packs){
    const raw=readFileSync(new URL('../data/dtc-candidates/mercedes-wave27-'+name+'.json',import.meta.url),'utf8');
    const report=inspectIntake(raw);
    assert.equal(report.received,count);
    assert.equal(report.uniqueIdentities,count);
    assert.equal(report.duplicateRows,0);
    assert.deepEqual(report.conflictingIdentities,[]);
    for(const [,r] of report.unique){
      assert.equal(r.protocol,'OEM');
      assert.equal(r.evidence,'candidate');
      assert.equal(r.make,'MERCEDES-BENZ');
      assert.match(r.code,/^(?:[0-9]{3,4}|[0-9A-F]{6})$/);
      assert.match(r.variant,/^MB_(LEGACY|WIS)_/);
      const key=JSON.stringify([r.variant,r.code]);
      assert.ok(!keys.has(key),key);
      keys.add(key);variants.add(r.variant);
    }
  }
  assert.equal(keys.size,2496);
  assert.equal(variants.size,21);
  assert.ok(keys.has(JSON.stringify(['MB_LEGACY_BS','0260'])));
  assert.ok(keys.has(JSON.stringify(['MB_LEGACY_PSM','0370'])));
  assert.ok(keys.has(JSON.stringify(['MB_WIS_EBS_WABCO_BM963_964','D30413'])));
  assert.ok(keys.has(JSON.stringify(['MB_WIS_EBS_KNORR_BM963_964','D30413'])));
});
