import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
test('Atego AGS secondary display codes stay in separate candidate scope',()=>{
 const report=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-ags-ge1-w34.json',import.meta.url),'utf8'));
 assert.equal(report.received,101);
 assert.equal(report.uniqueIdentities,101);
 assert.equal(report.duplicateRows,0);
 assert.deepEqual(report.conflictingIdentities,[]);
 const rows=report.unique.map(([,r])=>r);
 for(const r of rows){
   assert.equal(r.ecu,'AGS');
   assert.equal(r.variant,'ATEGO_2_AGS_SECONDARY_UNKNOWN_REVISION');
   assert.equal(r.evidence,'candidate');
   assert.match(r.code,/^[0-9]{4}$/);
 }
 assert.match(rows.find(r=>r.code==='8095')!.description,/давления/);
 assert.equal(rows.some(r=>r.code==='AGS 24'),false);
});
