import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';

const packs = [
  [27,[['legacy',468],['wis2012',395],['acm-ebs',880],['chassis',251],['network',108],['older',394]]],
  [29,[['mcm',405],['cab',485],['aux',331],['safety',174],['remaining',55],['eapu',164],['acm-delta',2]]],
  [30,[['legacy-delta',390],['gs',108],['pld',115],['psm',261],['mp4-secondary',77]]],
] as const;

test('Mercedes candidate waves retain 5063 exact DTC keys without folding module namespaces', () => {
  const keys = new Set<string>();
  const variants = new Set<string>();
  const counts = new Map<string,number>();
  for (const [wave,group] of packs) {
    for (const [name,count] of group) {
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
        assert.notEqual(r.variant,'MB_GSII_TEACH_930_934');
        assert.match(r.code,r.variant==='MB_PLD_SKN_1996'?/^[012] [0-9]{2} [0-9]{2}$/:/^(?:[0-9]{3,4}|[0-9A-F]{6})$/);
        const key = JSON.stringify([r.variant,r.code]);
        assert.ok(!keys.has(key),key);
        keys.add(key);
        variants.add(r.variant);
        counts.set(r.variant,(counts.get(r.variant)??0)+1);
      }
    }
  }
  assert.equal(keys.size,5063);
  assert.equal(variants.size,55);
  assert.equal(counts.get('MB_PLD_SKN_1996'),115);
  assert.equal(counts.get('MB_LEGACY_GS'),108);
  assert.equal(counts.get('MB_WIS_PSM_BM963_964'),144);
  assert.equal(counts.get('MB_BS_ATEGO2_REFERENCE'),134);
});
