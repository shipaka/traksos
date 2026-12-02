import test from 'node:test';
import assert from 'node:assert/strict';
import type {Db, Queryable} from '../src/db/index.ts';
import {readOwnerAttentionIncidentHint} from '../src/services/ownerAttentionIncidentHint.ts';

const actorId='11111111-1111-1111-1111-111111111111';
const id='22222222-2222-2222-2222-222222222222';
const sessionHash='a'.repeat(64);
const identity={actorId,sessionHash};
const ref={source:'manual_intervention' as const,id,updatedAt:1000};
const active={id:actorId,status:'active',roles:['admin']};
const policy={enabled:true,permanentOwnerId:actorId,authenticateSession:async()=>active};
const row={correlation_id:id,operation_kind:'other',outcome:'failed',disposition:'schedule_retry',
  updated_at:new Date(1000),retry_not_before:new Date(2000),retries_completed:1,observed_at:new Date(1500)};
function fixture(record:unknown=row,live:unknown={id:actorId}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q={one:async(sql:string,params?:unknown[])=>{
    calls.push({sql,params});return calls.length===1?live:record;
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,calls};
}
test('uses canonical queue source and exact row timestamp, without granting retry',async()=>{
  const {db,calls}=fixture();
  const result=await readOwnerAttentionIncidentHint(db,policy,identity,ref);
  assert.deepEqual(result,{status:'current',source:'manual_intervention',id,updatedAt:1000,
    nextStep:'review_scheduled_retry',retriesCompleted:1,scheduledNotBefore:2000});
  assert.equal(calls.length,2);
  assert.match(calls[0]!.sql,/sessions/);
  assert.match(calls[0]!.sql,/admin_preview_until is null/);
  assert.deepEqual(calls[0]!.params,[actorId,sessionHash]);
  assert.match(calls[1]!.sql,/incident_operations/);
  assert.deepEqual(calls[1]!.params,[id]);
  assert.equal('retryAllowed' in result,false);
  assert.equal('sessionHash' in result,false);
});
test('financial and unknown outcomes demand reconciliation rather than retry',async()=>{
  for(const record of [
    {...row,operation_kind:'financial',outcome:'failed',disposition:'manual_review',retry_not_before:null},
    {...row,outcome:'unknown',disposition:'manual_review',retry_not_before:null},
  ]){
    const result=await readOwnerAttentionIncidentHint(fixture(record).db,policy,identity,ref);
    assert.equal(result.status,'current');
    if(result.status==='current')assert.equal(result.nextStep,'reconcile');
  }
});
test('a changed, absent, malformed or impossible retry record is stale',async()=>{
  for(const record of [null,{...row,updated_at:new Date(1001)},{...row,operation_kind:'financial'},
    {...row,outcome:'unknown'},{...row,retry_not_before:null},{...row,observed_at:new Date(999)}]){
    assert.deepEqual(await readOwnerAttentionIncidentHint(fixture(record).db,policy,identity,ref),{status:'stale'});
  }
});
test('disabled, unrelated source, non-owner and invalid session do not query database',async()=>{
  const {db,calls}=fixture();
  assert.deepEqual(await readOwnerAttentionIncidentHint(db,undefined,identity,ref),{status:'unavailable'});
  assert.deepEqual(await readOwnerAttentionIncidentHint(db,policy,identity,{...ref,source:'disputes'}),{status:'unavailable'});
  assert.deepEqual(await readOwnerAttentionIncidentHint(db,policy,{...identity,actorId:id},ref),{status:'unavailable'});
  assert.deepEqual(await readOwnerAttentionIncidentHint(db,policy,{...identity,sessionHash:'bad'},ref),{status:'unavailable'});
  assert.equal(calls.length,0);
});
test('missing live session or revoked canonical authority discards data',async()=>{
  const missing=fixture(row,null);
  assert.deepEqual(await readOwnerAttentionIncidentHint(missing.db,policy,identity,ref),{status:'unavailable'});
  assert.equal(missing.calls.length,1);
  let count=0;
  const revoked={...policy,authenticateSession:async()=>++count===1?active:null};
  assert.deepEqual(await readOwnerAttentionIncidentHint(fixture().db,revoked,identity,ref),{status:'unavailable'});
  assert.equal(count,2);
});
test('source failure and auth failure return generic unavailable',async()=>{
  const broken={driver:'pg',tx:async()=>{throw new Error('private data');}} as unknown as Db;
  assert.deepEqual(await readOwnerAttentionIncidentHint(broken,policy,identity,ref),{status:'unavailable'});
  assert.deepEqual(await readOwnerAttentionIncidentHint(fixture().db,{...policy,authenticateSession:async()=>{throw new Error('private');}},identity,ref),{status:'unavailable'});
});

test('consumed scheduled retry requires manual reconciliation, not another scheduled retry',async()=>{
  const record={...row,observed_at:new Date(4000),retry_consumed_at:new Date(3000)};
  assert.deepEqual(await readOwnerAttentionIncidentHint(fixture(record).db,policy,identity,ref),
    {status:'current',source:'manual_intervention',id,updatedAt:1000,nextStep:'reconcile_consumed_retry',retriesCompleted:1,scheduledNotBefore:null});
});
