import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {inspectDefectDeadlineRelations,inspectFleetDefectDeadlineReadiness} from '../src/ops/fleetDefectDeadlineReadiness.ts';
const q=(rows:unknown[])=>({async query(sql:string,params?:unknown[]){
  assert.ok(sql.includes('pg_attribute'));assert.ok(sql.includes('has_table_privilege'));
  assert.ok(Array.isArray(params?.[0]));return rows;
},async one(){return null;}} as Queryable);
test('missing metadata is explicit; never claims release readiness',async()=>{
  const a=await inspectDefectDeadlineRelations(q([]));
  assert.equal(a.metadataReady,false);assert.equal(a.releaseReady,false);
  assert.ok(a.missing.includes('fleet_defect_events.payload'));
  const complete=a.missing.map(s=>{const [relation,column_name]=s.split('.');return {relation,column_name};});
  const b=await inspectDefectDeadlineRelations(q(complete));assert.equal(b.metadataReady,true);
  assert.equal(b.releaseReady,false);assert.deepEqual(b.missing,[]);
});
test('wrong DB and failure return bounded reason without leaking database errors',async()=>{
  assert.equal((await inspectFleetDefectDeadlineReadiness({driver:'mini'} as Db)).reason,'not_pg');
  const db={driver:'pg',async tx(){throw Error('private database details');}} as Db;
  const r=await inspectFleetDefectDeadlineReadiness(db);
  assert.equal(r.reason,'metadata_unavailable');assert.equal(r.metadataReady,false);
  assert.equal(JSON.stringify(r).includes('private database details'),false);
});
