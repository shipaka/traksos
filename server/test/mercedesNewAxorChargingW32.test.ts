import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
test('New Axor RUN charging candidates keep ECU and source scope',()=>{
  const report=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-new-axor-charging-w32.json',import.meta.url),'utf8'));
  assert.equal(report.received,8);
  assert.equal(report.uniqueIdentities,8);
  assert.equal(report.duplicateRows,0);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r);
  assert.deepEqual(rows.map(r=>r.ecu+':'+r.code),['CPC:1120','CPC:1125','CPC:3031','CPC:3032','MR:7542','MR:7543','INS:1941','INS:1942']);
  for(const r of rows){
    assert.equal(r.evidence,'candidate');
    assert.equal(r.variant,'NEW_AXOR_RUN_TRAINING_'+r.ecu);
  }
  assert.match(rows[1].description,/противоречив/);
});
