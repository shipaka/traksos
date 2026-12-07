import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
test('Supplier heater codes retain manufacturer, format and revision gates',()=>{
 for(const [name,count,make,ecu] of [['webasto-stc',15,'WEBASTO','AIR_TOP_2000_STC_D'],['airtronic',51,'EBERSPACHER','AIRTRONIC']] as const){
  const report=inspectIntake(readFileSync(new URL('../data/dtc-candidates/mercedes-'+name+'-w37.json',import.meta.url),'utf8'));
  assert.equal(report.received,count);
  assert.equal(report.uniqueIdentities,count);
  assert.equal(report.duplicateRows,0);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r);
  for(const r of rows){
   assert.equal(r.make,make);
   assert.equal(r.ecu,ecu);
   assert.equal(r.evidence,'candidate');
   assert.match(r.code,make==='WEBASTO'?/^F[0-9]{2}$/:/^[0-9]{3}$/);
  }
  if(make==='EBERSPACHER'){
   assert.match(rows.find(r=>r.code==='022')!.variant,/_NEW$/);
   assert.match(rows.find(r=>r.code==='018')!.variant,/_HKIT$/);
   assert.equal(rows.some(r=>r.code==='000'),false);
  }
 }
});
