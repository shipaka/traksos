import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {batchJournalDigest,reserveIncidentBatch,grantIncidentBatchDispatch,settleIncidentBatch,readIncidentBatchReceipt,type BatchJournalPolicy} from '../src/services/incidentRecoveryBatchJournal.ts';
const id=(n:number)=>String(n).repeat(8)+'-1111-1111-1111-111111111111';
const actorId=id(1),identity={actorId,sessionHash:'a'.repeat(64),epoch:'e1'};
const input={requestId:id(2),limit:5,cursor:null},other={...input,requestId:id(3)},resultDigest='b'.repeat(64);
const policy:BatchJournalPolicy={enabled:true,permanentOwnerId:actorId,authorizeLocked:async()=>true,verifyTerminalLocked:async()=>true};
function fixture(opts:{primary?:boolean;lock?:boolean;failAck?:boolean}={}){
  const rows:{id:string;actor_id:string;target:string;data:unknown}[]=[];
  let tx=0;
  const q={query:async(sql:string,params?:unknown[])=>sql.includes('from incident_batch_control.batch_events')?rows.filter(r=>r.target===params?.[1]).slice(0,4):[],
    one:async(sql:string,params?:unknown[])=>{
      if(sql.includes('pg_is_in_recovery'))return {primary:opts.primary??true};
      if(sql.includes('pg_try_advisory'))return {acquired:opts.lock??true};
      if(sql.includes('join sessions'))return {id:actorId};
      if(sql.includes('incident_batch_control.append_batch_event(')){
        const row={id:String(rows.length+1),actor_id:String(params?.[0]),target:String(params?.[2]),data:params?.[3]};
        rows.push(row);return opts.failAck?null:row;
      }
      if(sql.includes('from incident_batch_control.batch_events'))return rows[rows.length-1]??null;
      throw Error('unexpected SQL');
    }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{tx++;const len=rows.length;try{return await fn(q);}catch(e){rows.length=len;throw e;}}} as unknown as Db;
  return {db,rows,tx:()=>tx};
}
test('exact canonical digest binds request, cursor and size',()=>{
  assert.equal(batchJournalDigest({...input}),batchJournalDigest(input));
  assert.notEqual(batchJournalDigest(input),batchJournalDigest(other));
  assert.notEqual(batchJournalDigest(input),batchJournalDigest({...input,limit:10}));
  assert.notEqual(batchJournalDigest(input),batchJournalDigest({...input,cursor:{correlationId:id(4),consumedAtMs:1000}}));
  assert.equal(batchJournalDigest({...input,limit:26}),null);
});
test('single durable lane, one dispatch grant, no release without positive evidence',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),d=f.db;
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,input),{status:'reserved'});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,input),{status:'blocked'});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,other),{status:'blocked'});
  assert.deepEqual(await grantIncidentBatchDispatch(d,policy,identity,input),{status:'dispatch_granted'});
  assert.deepEqual(await grantIncidentBatchDispatch(d,policy,identity,input),{status:'blocked'});
  assert.deepEqual(await settleIncidentBatch(d,policy,identity,input,{kind:'not_dispatched'}),{status:'blocked'});
  assert.deepEqual(await settleIncidentBatch(d,{...policy,verifyTerminalLocked:async()=>false},identity,input,{kind:'confirmed',resultDigest}),{status:'blocked'});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,other),{status:'blocked'});
  assert.deepEqual(await settleIncidentBatch(d,policy,identity,input,{kind:'confirmed',resultDigest}),{status:'confirmed',resultDigest});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,other),{status:'reserved'});
  assert.equal(f.rows.length,4);
});
test('known predispatch cancellation is terminal; request cannot be reused',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),d=f.db;
  await reserveIncidentBatch(d,policy,identity,input);
  assert.deepEqual(await settleIncidentBatch(d,policy,identity,input,{kind:'not_dispatched'}),{status:'not_dispatched'});
  assert.deepEqual(await grantIncidentBatchDispatch(d,policy,identity,input),{status:'blocked'});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,input),{status:'blocked'});
  assert.deepEqual(await readIncidentBatchReceipt(d,policy,identity,input),{status:'not_dispatched'});
  assert.deepEqual(await reserveIncidentBatch(d,policy,identity,other),{status:'reserved'});
});
test('receipt is positive only, exact original digest and independent read authority',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),d=f.db;
  assert.deepEqual(await readIncidentBatchReceipt(d,policy,identity,input),{status:'unconfirmed'});
  await reserveIncidentBatch(d,policy,identity,input);await grantIncidentBatchDispatch(d,policy,identity,input);
  assert.deepEqual(await readIncidentBatchReceipt(d,policy,identity,input),{status:'unconfirmed'});
  await settleIncidentBatch(d,policy,identity,input,{kind:'confirmed',resultDigest});
  assert.deepEqual(await readIncidentBatchReceipt(d,policy,identity,input),{status:'confirmed',resultDigest});
  assert.deepEqual(await readIncidentBatchReceipt(d,policy,identity,{...input,limit:10}),{status:'blocked'});
  assert.deepEqual(await readIncidentBatchReceipt(d,{...policy,authorizeLocked:async()=>false},identity,input),{status:'unavailable'});
  assert.equal(f.rows.length,3);
});
test('disabled, wrong owner, replica, lock contention and denied permission cannot append',async()=>{
  const f=fixture();
  assert.deepEqual(await reserveIncidentBatch(f.db,undefined,identity,input),{status:'unavailable'});
  assert.deepEqual(await reserveIncidentBatch(f.db,policy,{...identity,actorId:id(9)},input),{status:'unavailable'});
  assert.equal(f.tx(),0);
  if(config.sandboxInstance)return;
  for(const opts of [{primary:false},{lock:false}]){
    const g=fixture(opts);assert.deepEqual(await reserveIncidentBatch(g.db,policy,identity,input),{status:'unavailable'});assert.equal(g.rows.length,0);
  }
  assert.deepEqual(await reserveIncidentBatch(f.db,{...policy,authorizeLocked:async()=>false},identity,input),{status:'unavailable'});
  assert.equal(f.rows.length,0);
});
test('bad append acknowledgement is uncertain; no successful reservation invented',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({failAck:true});
  assert.deepEqual(await reserveIncidentBatch(f.db,policy,identity,input),{status:'uncertain'});
  assert.equal(f.rows.length,0);
});
test('corrupt chain cannot authorize dispatch or positive receipt',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await reserveIncidentBatch(f.db,policy,identity,input);
  f.rows.push({...f.rows[0]!,id:'2'});
  assert.deepEqual(await grantIncidentBatchDispatch(f.db,policy,identity,input),{status:'blocked'});
  assert.deepEqual(await readIncidentBatchReceipt(f.db,policy,identity,input),{status:'blocked'});
});

test('new session or generation cannot consume or cancel an old reservation',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await reserveIncidentBatch(f.db,policy,identity,input);
  for(const otherIdentity of [{...identity,epoch:'e2'},{...identity,sessionHash:'c'.repeat(64)}]){
    assert.deepEqual(await grantIncidentBatchDispatch(f.db,policy,otherIdentity,input),{status:'blocked'});
    assert.deepEqual(await settleIncidentBatch(f.db,policy,otherIdentity,input,{kind:'not_dispatched'}),{status:'blocked'});
  }
  assert.deepEqual(await grantIncidentBatchDispatch(f.db,policy,identity,input),{status:'dispatch_granted'});
  assert.equal(f.rows.length,2);
});

test('protected writer receives the exact pinned session and epoch, no general audit insert',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),original=f.db.tx.bind(f.db);let called=0;
  const db={...f.db,tx:<T>(fn:(q:Queryable)=>Promise<T>)=>original(q=>fn({...q,one:async <R=Record<string,any>>(sql:string,params?:unknown[]):Promise<R|null>=>{
    assert.equal(sql.includes('insert into audit_log'),false);
    if(sql.includes('append_batch_event(')){
      called++;assert.deepEqual(params?.slice(4),[identity.sessionHash,identity.epoch]);
    }
    return q.one<R>(sql,params);
  }}))};
  assert.deepEqual(await reserveIncidentBatch(db,policy,identity,input),{status:'reserved'});assert.equal(called,1);
});
