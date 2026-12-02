import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {reserveIncidentRetryReference,readIncidentRetryReference} from '../src/services/incidentRetryReferenceStore.ts';
const [correlationId,failureEventId,scheduleEventId,attemptEventId,resultEventId]=Array.from({length:5},(_,i)=>
  String(i+1).repeat(8)+'-1111-1111-1111-111111111111') as [string,string,string,string,string];
const ref={correlationId,failureEventId,scheduleEventId};
const row={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  outcome:'failed',disposition:'schedule_retry',updated_at:new Date(2000),retry_not_before:new Date(3000),
  retries_completed:0,retry_ref_failure_id:null,retry_ref_schedule_id:null,retry_ref_attempt_id:null,
  retry_ref_result_id:null,retry_ref_reserved_at:null};
const recorded={...row,retry_ref_failure_id:failureEventId,retry_ref_schedule_id:scheduleEventId,
  retry_ref_attempt_id:attemptEventId,retry_ref_result_id:resultEventId,retry_ref_reserved_at:new Date(4000)};
const events=[
  {event_id:scheduleEventId,event_kind:'retry_scheduled',reason_code:'verified_safe_transient_failure',occurred_at:new Date(2000)},
  {event_id:failureEventId,event_kind:'confirmed_failure',reason_code:'confirmed_failure',occurred_at:new Date(1000)},
];
const policy={enabled:true,statementTimeoutMs:1000,authorizeLocked:async(_q:Queryable,_mode:'reserve'|'read',_ref:unknown)=>true};
function fixture(opts:{primary?:boolean;lock?:boolean;operation?:unknown;events?:unknown[];prior?:unknown;clock?:number;failWrite?:boolean;loseCommit?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  let current='operation' in opts?opts.operation:row;
  const q={
    one:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.includes('pg_is_in_recovery'))return {primary:opts.primary??true};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:opts.lock??true};
      if(sql.includes('from incident_operations'))return current;
      if(sql.includes("event_kind='retry_attempted'"))return opts.prior??null;
      if(sql.includes('clock_timestamp()'))return {at:new Date(opts.clock??4000)};
      if(sql.startsWith('update incident_operations')){
        if(opts.failWrite)return null;
        current={...row,retry_ref_failure_id:params?.[1],retry_ref_schedule_id:params?.[2],
          retry_ref_attempt_id:params?.[3],retry_ref_result_id:params?.[4],retry_ref_reserved_at:params?.[5]};
        return current;
      }
      throw Error('unexpected query');
    },
    query:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});return sql.includes('from incident_operation_events')?opts.events??events:[];
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const value=await fn(q);
    if(opts.loseCommit)throw Error('ack lost');
    return value;
  }} as unknown as Db;
  return {db,q,calls,writes:()=>calls.filter(c=>c.sql.startsWith('update'))};
}
test('default-off, invalid or non-PG never read',async()=>{
  const f=fixture();
  assert.deepEqual(await reserveIncidentRetryReference(f.db,undefined,ref),{status:'unavailable'});
  assert.deepEqual(await readIncidentRetryReference({...f.db,driver:'mini'},policy,ref),{status:'unavailable'});
  assert.deepEqual(await reserveIncidentRetryReference(f.db,policy,{...ref,scheduleEventId:failureEventId}),{status:'unavailable'});
  assert.equal(f.calls.length,0);
});
test('new server UUIDs persisted once, rediscovery reads exact same reference without a new launch',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),modes:string[]=[];
  const p={...policy,authorizeLocked:async(q:Queryable,mode:'reserve'|'read',r:unknown)=>{
    assert.equal(q,f.q);assert.deepEqual(r,ref);modes.push(mode);return true;
  }};
  const reserved=await reserveIncidentRetryReference(f.db,p,ref);
  assert.equal(reserved.status,'reserved');
  if(reserved.status!=='reserved')throw Error('expected reserved');
  assert.equal(new Set(Object.values(reserved.ref)).size,5);
  assert.equal(reserved.reservedAtMs,4000);
  assert.deepEqual(f.calls[2]!.params,[1414679379,13]);
  assert.match(f.calls[3]!.sql,/for update/);
  assert.deepEqual(await reserveIncidentRetryReference(f.db,p,ref),{status:'already_reserved'});
  assert.deepEqual(await readIncidentRetryReference(f.db,p,ref),{...reserved,status:'recorded'});
  assert.deepEqual(modes,['reserve','reserve','read']);
  assert.equal(f.writes().length,1);
});
test('completed incident retains exact reference, different schedule does not disclose it',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({operation:{...recorded,outcome:'succeeded',disposition:'none',retries_completed:1}});
  assert.deepEqual(await readIncidentRetryReference(f.db,policy,ref),
    {status:'recorded',ref:{...ref,attemptEventId,resultEventId},reservedAtMs:4000});
  assert.deepEqual(await reserveIncidentRetryReference(f.db,policy,ref),{status:'already_reserved'});
  assert.deepEqual(await readIncidentRetryReference(f.db,policy,{...ref,scheduleEventId:resultEventId}),{status:'unconfirmed'});
  assert.equal(f.writes().length,0);
});
test('unsupported, early, financial, prior attempt or ambiguous event is blocked',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{operation:null},{operation:{...row,operation_kind:'financial'}},
    {operation:{...row,outcome:'unknown'}},{operation:{...row,retry_ref_failure_id:failureEventId}},
    {clock:2999},{events:[events[0]]},{events:[...events,events[1]]},{prior:{event_id:attemptEventId}}]){
    const f=fixture(opts);
    assert.deepEqual(await reserveIncidentRetryReference(f.db,policy,ref),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('replica, busy lock and denied authority cannot reserve or reveal reference',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{primary:false},{lock:false}]){
    const f=fixture(opts);
    assert.deepEqual(await reserveIncidentRetryReference(f.db,policy,ref),{status:'unavailable'});
    assert.equal(f.writes().length,0);
  }
  const f=fixture({operation:recorded}),denied={...policy,authorizeLocked:async()=>false};
  assert.deepEqual(await readIncidentRetryReference(f.db,denied,ref),{status:'unavailable'});
  assert.deepEqual(await reserveIncidentRetryReference(f.db,denied,ref),{status:'unavailable'});
  assert.equal(f.writes().length,0);
});
test('missing reference never confirms rollback',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await readIncidentRetryReference(f.db,policy,ref),{status:'unconfirmed'});
  assert.equal(f.writes().length,0);
});
test('CAS conflict or lost acknowledgement is uncertain without another write',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{failWrite:true},{loseCommit:true}]){
    const f=fixture(opts);
    assert.deepEqual(await reserveIncidentRetryReference(f.db,policy,ref),{status:'uncertain'});
    assert.equal(f.writes().length,1);
  }
});
