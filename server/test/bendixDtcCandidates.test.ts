import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const raw=readFileSync(new URL('../data/dtc-candidates/bendix-tabs6-advanced-mc.json',import.meta.url),'utf8');
test('Bendix internal HEX identities remain distinct despite overlapping blink and SID/FMI',()=>{
  const result=inspectIntake(raw);
  assert.equal(result.received,14);
  assert.equal(result.uniqueIdentities,14);
  const rows=result.unique.map(([,r])=>r);
  assert.equal(rows.filter(r=>r.locator.includes('SID 57 FMI 7;')).length,3);
  assert.equal(rows.filter(r=>r.locator.includes('blink 6-3;')).length,2);
  assert.ok(rows.every(r=>r.protocol==='OEM'&&r.locator.includes('MID not specified')&&r.evidence==='candidate'));
});
