import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
test('Voith and WSK remain separate source-scoped candidate records',()=>{
 for(const [name,count,ecu,variant] of [['voith-r115h',31,'RS','VOITH_R115H_ACTROS_53.2693.10_00-07'],['wsk-ad9031ga',39,'WSK','AD00.19-N-9031GA_BM930_932_933_934']] as const){
  const report=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-'+name+'-w36.json',import.meta.url),'utf8'));
  assert.equal(report.received,count);
  assert.equal(report.uniqueIdentities,count);
  assert.equal(report.duplicateRows,0);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r);
  for(const r of rows){
   assert.equal(r.ecu,ecu);
   assert.equal(r.variant,variant);
   assert.equal(r.evidence,'candidate');
   assert.match(r.code,ecu==='RS'?/^[01] [0-9]{2} [0-9]{2}$/:/^[0-9]{4}$/);
  }
  if(ecu==='RS'){
   assert.equal(rows.filter(r=>r.code==='0 02 11'||r.code==='1 02 11').length,2);
  }
 }
});
