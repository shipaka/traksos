import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { inspectAliasIntake } from '../src/domain/sharedDtcAliasIntake.ts';
const raw=readFileSync(new URL('../data/dtc-candidates/engine-emissions-bulletins.json',import.meta.url),'utf8');
test('engine emissions package preserves source scoped identities and identifiers',()=>{
  const r=inspectIntake(raw);
  assert.equal(r.received,19);assert.equal(r.uniqueIdentities,19);
  const rows=r.unique.map(([,row])=>row);
  assert.equal(rows.filter(row=>row.protocol==='J1939').length,17);
  assert.equal(rows.filter(row=>row.protocol==='OEM').length,2);
  assert.equal(rows.filter(row=>row.code==='4364:18').length,2);
  assert.ok(rows.every(row=>row.evidence==='candidate'));
});
test('Volvo/Mack aliases are scoped independently without inventing SPN for P04D9',()=>{
  const r=inspectAliasIntake(raw);
  assert.equal(r.aliases.length,10);
  assert.equal(r.aliasConflicts.length,0);
  assert.equal(r.aliases.filter(([,a])=>a.code==='P0401').length,2);
  assert.ok(r.aliases.every(([,a])=>a.code!=='P04D9'));
});
