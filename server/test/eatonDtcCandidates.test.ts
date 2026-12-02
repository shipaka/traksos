import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { inspectAliasIntake } from '../src/domain/sharedDtcAliasIntake.ts';
const raw=readFileSync(new URL('../data/dtc-candidates/eaton-transmissions-bulletins.json',import.meta.url),'utf8');
test('Eaton source pack contains 14 J1939 pairs and one OEM-only candidate',()=>{
  const r=inspectIntake(raw);
  assert.equal(r.received,15);assert.equal(r.uniqueIdentities,15);
  const rows=r.unique.map(([,row])=>row);
  assert.equal(rows.filter(row=>row.protocol==='J1939').length,14);
  assert.deepEqual(rows.filter(row=>row.protocol==='OEM').map(row=>row.code),['96']);
  assert.ok(rows.every(row=>row.evidence==='candidate'));
});
test('OEM family numbers spanning several FMIs stay ambiguous',()=>{
  const r=inspectAliasIntake(raw);
  assert.equal(r.aliases.length,14);
  assert.equal(r.aliasConflicts.length,3);
  assert.deepEqual(r.aliasConflicts.map(k=>JSON.parse(k).at(-1)).sort(),['215','64','66']);
});
