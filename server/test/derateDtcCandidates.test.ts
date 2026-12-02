import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { inspectIntake } from '../src/domain/sharedDtcIntake.ts';
import { inspectSpnReference,stageSpnReference } from '../src/domain/sharedSpnReferenceIntake.ts';
import type { Db,Queryable } from '../src/db/index.ts';
const raw=readFileSync(new URL('../data/dtc-candidates/derate-generic.json',import.meta.url),'utf8');
const reference=readFileSync(new URL('../data/dtc-reference-candidates/derate-spn.json',import.meta.url),'utf8');
test('DERATE pack separates 17 full identifiers from 40 parameter references',()=>{
  const d=inspectIntake(raw),s=inspectSpnReference(reference);
  assert.equal(d.received,17);assert.equal(d.uniqueIdentities,17);
  assert.equal(d.unique.filter(([,r])=>r.protocol==='J1939').length,9);
  assert.equal(d.unique.filter(([,r])=>r.protocol==='OBD2').length,8);
  assert.equal(s.uniqueSpn,40);
  assert.ok(d.unique.every(([,r])=>r.make==='GENERIC'&&r.evidence==='candidate'));
});
test('SPN intake refuses FMI and invented verified state',()=>{
  const a=JSON.parse(reference);a.records[0].fmi=0;
  assert.throws(()=>inspectSpnReference(JSON.stringify(a)),/no DTC/);
  const b=JSON.parse(reference);b.records[0].evidence='verified';
  assert.throws(()=>inspectSpnReference(JSON.stringify(b)),/no DTC/);
});
test('reference staging never writes canonical DTCs',async()=>{
  const writes:string[]=[];
  const q={query:async(sql:string)=>{writes.push(sql);return [];}} as unknown as Queryable;
  const db={tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const r=await stageSpnReference(db,reference);
  assert.equal(r.published,false);
  assert.ok(writes.every(sql=>sql.startsWith('insert into diagnostic_spn_reference_candidates')));
});
