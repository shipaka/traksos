import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {reserveIncidentBatch,grantIncidentBatchDispatch,settleIncidentBatch,type BatchJournalPolicy} from '../src/services/incidentRecoveryBatchJournal.ts';
import {incidentBatchTerminalEvidence} from '../src/services/incidentRecoveryBatchRun.ts';
import {persistIncidentBatchEvidence,verifyIncidentBatchEvidenceLocked,readConfirmedIncidentBatchPage,type BatchEvidencePolicy} from '../src/services/incidentRecoveryBatchEvidence.ts';
const actorId='11111111-1111-1111-1111-111111111111',requestId='22222222-2222-2222-2222-222222222222';
const identity={actorId,sessionHash:'a'.repeat(64),epoch:'e1'},input={requestId,limit:5,cursor:null};
const page={status:'complete_page',observed:0,counts:{notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0},next:null,scanExhausted:true};
const e=incidentBatchTerminalEvidence(input,page)!;
const policy:BatchEvidencePolicy={enabled:true,permanentOwnerId:actorId,authorizeLocked:async()=>true};
function fixture(){
  const rows:{id:string;actor_id:string;target:string;action:string;data:any}[]=[];
  const q={query:async(sql:string,p?:unknown[])=>sql.includes('from incident_batch_control.batch_events')?rows.filter(r=>r.action===p?.[0]&&r.target===p?.[1]).slice(0,sql.includes('limit 2')?2:4):[],
    one:async(sql:string,p?:unknown[])=>{
      if(sql.includes('pg_is_in_recovery'))return {primary:true};
      if(sql.includes('pg_try_advisory'))return {acquired:true};
      if(sql.includes('join sessions'))return {id:actorId};
      if(sql.includes('incident_batch_control.append_batch_event(')){
        const r={id:String(rows.length+1),actor_id:String(p?.[0]),action:String(p?.[1]),target:String(p?.[2]),data:p?.[3]};
        rows.push(r);return r;
      }
      if(sql.includes('from incident_batch_control.batch_events'))return rows.filter(r=>r.action===p?.[0]).at(-1)??null;
      throw Error('unexpected SQL');
    }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{const n=rows.length;try{return await fn(q);}catch(err){rows.length=n;throw err;}}} as unknown as Db;
  const journal:BatchJournalPolicy={enabled:true,permanentOwnerId:actorId,authorizeLocked:async()=>true,
    verifyTerminalLocked:(q,i,r,d,h)=>verifyIncidentBatchEvidenceLocked(q,policy,i,r,d,h)};
  return {db,q,rows,journal,async dispatch(){await reserveIncidentBatch(db,journal,identity,input);await grantIncidentBatchDispatch(db,journal,identity,input);}};
}
test('exact original dispatch required; evidence cannot create a dispatch',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,e),false);
  await reserveIncidentBatch(f.db,f.journal,identity,input);
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,e),false);
  await grantIncidentBatchDispatch(f.db,f.journal,identity,input);
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,{...identity,epoch:'e2'},input,e),false);
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,{...e,resultDigest:'b'.repeat(64)}),false);
  assert.equal(f.rows.length,2);
});
test('immutable write, independent P verification, confirmed page recovery',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await f.dispatch();
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,e),true);
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,e),true);
  assert.equal(f.rows.length,3);
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,input),{status:'unconfirmed'});
  assert.deepEqual(await settleIncidentBatch(f.db,f.journal,identity,input,{kind:'confirmed',resultDigest:e.resultDigest}),{status:'confirmed',resultDigest:e.resultDigest});
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,input),{status:'confirmed',page,resultDigest:e.resultDigest});
  assert.equal(f.rows.length,4);
});
test('conflicting evidence is rejected, cannot overwrite original page',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await f.dispatch();await persistIncidentBatchEvidence(f.db,policy,identity,input,e);
  const conflict=incidentBatchTerminalEvidence(input,{...page,observed:1,counts:{...page.counts,notDue:1}})!;
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,conflict),false);
  assert.equal(await verifyIncidentBatchEvidenceLocked(f.q,policy,identity,requestId,e.requestDigest,conflict.resultDigest),false);
  assert.equal(f.rows.length,3);
});
test('duplicate or tampered evidence blocks independent settlement',async()=>{
  if(config.sandboxInstance)return;
  for(const duplicate of [true,false]){
    const f=fixture();await f.dispatch();await persistIncidentBatchEvidence(f.db,policy,identity,input,e);
    if(duplicate)f.rows.push({...f.rows[2]!,id:'4'});
    else f.rows[2]!.data={...f.rows[2]!.data,page:{...page,observed:1}};
    assert.deepEqual(await settleIncidentBatch(f.db,f.journal,identity,input,{kind:'confirmed',resultDigest:e.resultDigest}),{status:'blocked'});
    assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,input),{status:'unconfirmed'});
  }
});
test('separate read authority and exact request, no receipt from evidence alone',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await f.dispatch();await persistIncidentBatchEvidence(f.db,policy,identity,input,e);
  await settleIncidentBatch(f.db,f.journal,identity,input,{kind:'confirmed',resultDigest:e.resultDigest});
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,{...policy,authorizeLocked:async()=>false},identity,input),{status:'unavailable'});
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,{...input,limit:10}),{status:'unavailable'});
  f.rows.splice(2,1);
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,input),{status:'unavailable'});
});
test('no terminal page for known predispatch cancellation',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await reserveIncidentBatch(f.db,f.journal,identity,input);
  await settleIncidentBatch(f.db,f.journal,identity,input,{kind:'not_dispatched'});
  assert.deepEqual(await readConfirmedIncidentBatchPage(f.db,policy,identity,input),{status:'not_dispatched'});
  assert.equal(await persistIncidentBatchEvidence(f.db,policy,identity,input,e),false);
});
