import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';

const earlier = [['legacy',468],['wis2012',395],['acm-ebs',880],['chassis',251],['network',108],['older',394]] as const;
const added = [['mcm',405],['cab',485],['aux',331],['safety',174],['remaining',55],['eapu',164],['acm-delta',2]] as const;

test('Mercedes wave 29 intake preserves existing Mini codes and exact ECU scopes', () => {
  const keys = new Set<string>();
  const variants = new Set<string>();
  const counts = new Map<string,number>();
  for (const [wave,packs] of [[27,earlier],[29,added]] as const) {
    for (const [name,count] of packs) {
      const raw = readFileSync(new URL('../data/dtc-candidates/mercedes-wave'+wave+'-'+name+'.json',import.meta.url),'utf8');
      const report = inspectIntake(raw);
      assert.equal(report.received,count);
      assert.equal(report.uniqueIdentities,count);
      assert.equal(report.duplicateRows,0);
      assert.deepEqual(report.conflictingIdentities,[]);
      for (const [,r] of report.unique) {
        assert.equal(r.protocol,'OEM');
        assert.equal(r.evidence,'candidate');
        assert.equal(r.make,'MERCEDES-BENZ');
        assert.match(r.code,wave===29?/^[0-9A-F]{6}$/:/^(?:[0-9]{3,4}|[0-9A-F]{6})$/);
        const key = JSON.stringify([r.variant,r.code]);
        assert.ok(!keys.has(key),key);
        keys.add(key);
        variants.add(r.variant);
        counts.set(r.variant,(counts.get(r.variant)??0)+1);
        assert.ok(r.locator.includes(r.code));
      }
    }
  }
  assert.equal(keys.size,4112);
  assert.equal(variants.size,46);
  assert.equal(counts.get('MB_MP4_MCM'),405);
  assert.equal(counts.get('MB_WIS_DCMD_BM963_964'),42);
  assert.equal(counts.get('MB_WIS_ACM_BM963_964'),194);
  for (const code of ['70F0E5','71F0E2','72F0E2','73F0E2','74F0E2','75F0E2','78F0E2']) {
    assert.ok(keys.has(JSON.stringify(['MB_WIS_DCMD_BM963_964',code])));
  }
  assert.ok(keys.has(JSON.stringify(['MB_WIS_EBS_WABCO_BM963_964','D30413'])));
  assert.ok(keys.has(JSON.stringify(['MB_WIS_EBS_KNORR_BM963_964','D30413'])));
});
