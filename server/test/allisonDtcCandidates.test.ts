import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
const read=(name:string)=>readFileSync(new URL('../data/dtc-candidates/'+name,import.meta.url),'utf8');
test('Allison Gen5/6 central candidates match existing Mini scope exactly',()=>{
  const report=inspectIntake(read('allison-3000-4000-gen5-6.json'));
  assert.equal(report.received,153);
  assert.equal(report.uniqueIdentities,153);
  assert.equal(report.duplicateRows,0);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r);
  const android=readFileSync(new URL('../../mini-diagnostic/app/src/main/java/ru/traksos/minidiagnostic/CumminsAllisonReference.kt',import.meta.url),'utf8');
  const expected=[...android.matchAll(/TruckBulletinCode\(BulletinFamily\.ALLISON_3000_4000_GEN5_6,\s*"([^"]+)",\s*"([^"]+)"/g)].map(m=>[m[1],m[2]]);
  assert.deepEqual(rows.map(r=>[r.code,r.description]),expected);
  assert.ok(rows.every(r=>r.make==='ALLISON'&&r.ecu==='TRANSMISSION TCM'&&r.variant==='3000/4000 GEN 5/6'&&r.protocol==='OEM'&&r.evidence==='candidate'));
});
test('Gen4 measurements never merge into Gen5/6 identity',()=>{
  const a=JSON.parse(read('allison-3000-4000-gen5-6.json'));
  const b=JSON.parse(read('allison-3000-4000-gen4.json'));
  const report=inspectIntake(JSON.stringify({...a,records:[...a.records,...b.records]}));
  assert.equal(report.uniqueIdentities,157);
  assert.deepEqual(report.conflictingIdentities,[]);
  const rows=report.unique.map(([,r])=>r).filter(r=>r.variant==='3000/4000 GEN 4');
  assert.deepEqual(rows.map(r=>r.code),['P0711','P0712','P0713','P0716']);
  assert.ok(rows.every(r=>r.evidence==='candidate'));
  assert.match(rows[0].description,/3511–3653/);
  assert.match(rows[3].description,/340 Ом/);
});
