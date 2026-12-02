import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {readIncidentRetryReceipt} from '../src/services/incidentRetryReceipt.ts';
const [correlationId,failureEventId,scheduleEventId,attemptEventId,resultEventId]=Array.from({length:5},(_,i)=>
  String(i+1).repeat(8)+'-1111-1111-1111-111111111111') as [string,string,string,string,string];
const ref={correlationId,failureEventId,scheduleEventId,attemptEventId,resultEventId};
const row={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  started_at:new Date(1000),updated_at:new Date(4000),retry_not_before:null,outcome:'succeeded',disposition:'none',retries_completed:1,
  retry_ref_failure_id:failureEventId,retry_ref_schedule_id:scheduleEventId,retry_ref_attempt_id:attemptEventId,
  retry_ref_result_id:resultEventId,retry_ref_reserved_at:new Date(3000),retry_ref_consumed_at:new Date(3500)};
const event=(id:string,ms:number,kind:string,reason:string)=>({event_id:id,correlation_id:correlationId,
  occurred_at:new Date(ms),event_kind:kind,reason_code:reason});
const events=[
  event(failureEventId,1500,'confirmed_failure','confirmed_failure'),
  event(scheduleEventId,2000,'retry_scheduled','verified_safe_transient_failure'),
  event(attemptEventId,4000,'retry_attempted','verified_safe_transient_failure'),
  event(resultEventId,4000,'confirmed_success','confirmed_success'),
];
const policy={enabled:true,statementTimeoutMs:1000,authorizeLocked:async(_q:Queryable,_ref:unknown)=>true};
function fixture(opts:{primary?:boolean;lock?:boolean;operation?:unknown;events?:unknown[];extra?:unknown;fail?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q={
    one:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(opts.fail)throw Error('private database error');
      if(sql.includes('pg_is_in_recovery'))return {primary:opts.primary??true};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:opts.lock??true};
      if(sql.includes('for share of o'))return 'operation' in opts?opts.operation:row;
      if(sql.includes('event_id not in'))return opts.extra??null;
      throw Error('unexpected SQL');
    },
    query:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      return sql.includes('from incident_operation_events')?opts.events??events:[];
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,q,calls};
}
test('default-off, invalid IDs and non-PG never read',async()=>{
  const f=fixture();
  assert.deepEqual(await readIncidentRetryReceipt(f.db,undefined,ref),{status:'unavailable'});
  assert.deepEqual(await readIncidentRetryReceipt({...f.db,driver:'mini'},policy,ref),{status:'unavailable'});
  assert.deepEqual(await readIncidentRetryReceipt(f.db,policy,{...ref,resultEventId:attemptEventId}),{status:'unavailable'});
  assert.equal(f.calls.length,0);
});
test('exact committed receipt permits equal attempt/result times without ordering by UUID',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({events:[events[0],events[1],events[3],events[2]]});
  const result=await readIncidentRetryReceipt(f.db,{...policy,authorizeLocked:async(q,r)=>{
    assert.equal(q,f.q);assert.deepEqual(r,ref);return true;
  }},ref);
  assert.deepEqual(result,{status:'committed',correlationId,attemptEventId,resultEventId,completedAtMs:4000});
  assert.deepEqual(f.calls[2]!.params,[1414679379,13]);
  assert.match(f.calls[3]!.sql,/for share of o/);
  assert.ok(f.calls.every(c=>/^select/.test(c.sql)));
  assert.equal('retryAllowed' in result,false);
});
test('replica and competing cleanup are unavailable without receipt disclosure',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{primary:false},{lock:false}]){
    const f=fixture(opts);
    assert.deepEqual(await readIncidentRetryReceipt(f.db,policy,ref),{status:'unavailable'});
    assert.ok(f.calls.every(c=>!c.sql.includes('incident_operations')));
  }
});
test('denied exact read authority never exposes outcome',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await readIncidentRetryReceipt(f.db,{...policy,authorizeLocked:async()=>false},ref),{status:'unavailable'});
  assert.ok(f.calls.every(c=>!c.sql.includes('incident_operation_events')));
});
test('missing, unresolved, financial or inconsistent projection is never evidence of rollback',async()=>{
  if(config.sandboxInstance)return;
  for(const operation of [null,{...row,operation_kind:'financial'},{...row,source_key:null},
    {...row,outcome:'failed',disposition:'schedule_retry',retries_completed:0},
    {...row,outcome:'unknown'},{...row,retries_completed:0},{...row,retry_not_before:new Date(2000)}]){
    assert.deepEqual(await readIncidentRetryReceipt(fixture({operation}).db,policy,ref),{status:'unconfirmed'});
  }
});
test('missing, duplicated, foreign or extra events cannot prove the exact commit',async()=>{
  if(config.sandboxInstance)return;
  for(const rows of [events.slice(0,3),[...events,events[3]],[events[0],events[1],events[2],events[2]],
    [...events.slice(0,3),{...events[3],correlation_id:attemptEventId}],
    [...events.slice(0,3),{...events[3],event_id:correlationId}],
    [...events.slice(0,3),{...events[3],reason_code:'resolved'}],
    [...events.slice(0,3),{...events[3],occurred_at:new Date(3999)}]]){
    assert.deepEqual(await readIncidentRetryReceipt(fixture({events:rows}).db,policy,ref),{status:'unconfirmed'});
  }
  assert.deepEqual(await readIncidentRetryReceipt(fixture({extra:{event_id:correlationId}}).db,policy,ref),{status:'unconfirmed'});
});
test('database and authority errors are generic unavailable, no retry',async()=>{
  if(config.sandboxInstance)return;
  assert.deepEqual(await readIncidentRetryReceipt(fixture({fail:true}).db,policy,ref),{status:'unavailable'});
  assert.deepEqual(await readIncidentRetryReceipt(fixture().db,{...policy,authorizeLocked:async()=>{throw Error('secret');}},ref),{status:'unavailable'});
});

test('receipt requires the exact durable reference and consumed admission before execution',async()=>{
  if(config.sandboxInstance)return;
  for(const operation of [{...row,retry_ref_consumed_at:null},
    {...row,retry_ref_attempt_id:resultEventId},{...row,retry_ref_reserved_at:new Date(3501)},
    {...row,retry_ref_consumed_at:new Date(4001)},{...row,retry_ref_reserved_at:new Date(2000)}]){
    assert.deepEqual(await readIncidentRetryReceipt(fixture({operation}).db,policy,ref),{status:'unconfirmed'});
  }
});
