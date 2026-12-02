import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {executeFirstIncidentRetry} from '../src/services/incidentRetryExecutor.ts';

const ids=Array.from({length:5},(_,i)=>String(i+1).repeat(8)+'-1111-1111-1111-111111111111');
const [correlationId,failureEventId,scheduleEventId,attemptEventId,resultEventId]=ids as [string,string,string,string,string];
const request={correlationId,failureEventId,scheduleEventId,attemptEventId,resultEventId};
const startedAtMs=40*86400000,failureAtMs=startedAtMs+100,scheduledAtMs=failureAtMs+100,notBeforeMs=scheduledAtMs+100;
const nowMs=notBeforeMs+100,cutoffMs=startedAtMs-30*86400000;
const ref={correlationId,failureEventId,scheduleEventId,failureAtMs,scheduledAtMs,notBeforeMs,startedAtMs};
const evidence={...ref,sourceKey:'diagnostics_cleanup' as const,confirmedFailure:true as const,
  explicitApproval:true as const,verifiedIdempotent:true as const,originalCutoffVerified:true as const,
  sharedSourceLockEnforced:true as const,cutoffMs,validUntilMs:nowMs+1000};
const operation={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  outcome:'failed',disposition:'schedule_retry',started_at:new Date(startedAtMs),
  updated_at:new Date(scheduledAtMs),retry_not_before:new Date(notBeforeMs),retries_completed:0,
  retry_ref_failure_id:failureEventId,retry_ref_schedule_id:scheduleEventId,retry_ref_attempt_id:attemptEventId,
  retry_ref_result_id:resultEventId,retry_ref_reserved_at:new Date(notBeforeMs),retry_ref_consumed_at:null as Date|null};
const schedule={event_id:scheduleEventId,occurred_at:new Date(scheduledAtMs),event_kind:'retry_scheduled',reason_code:'verified_safe_transient_failure'};
const failure={event_id:failureEventId,occurred_at:new Date(failureAtMs),event_kind:'confirmed_failure',reason_code:'confirmed_failure'};
const policy={enabled:true,statementTimeoutMs:1000,verifyLocked:async(_q:Queryable,_ref:unknown)=>evidence,
  authorizeLaunchLocked:async(_q:Queryable,_request:unknown)=>true};
function fixture(opts:{lock?:boolean;row?:unknown;events?:unknown[];prior?:unknown;clock?:number;end?:number;failDelete?:boolean;failInsert?:boolean;failUpdate?:boolean;loseAdmissionAck?:boolean;primary?:boolean;failAdmission?:boolean}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  let clocks=0,transactions=0,consumed:Date|null=null;
  const initial='row' in opts?opts.row:operation;
  const q={
    one:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.includes('pg_is_in_recovery'))return {primary:opts.primary??true};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:opts.lock??true};
      if(sql.includes('for update of o'))return consumed&&initial&&typeof initial==='object'?
        {...initial,retry_ref_consumed_at:consumed}:initial;
      if(sql.includes("event_kind='retry_attempted'"))return opts.prior??null;
      if(sql.includes('clock_timestamp()'))return {at:new Date(++clocks<=2?opts.clock??nowMs:opts.end??nowMs+1)};
      if(sql.includes('insert into'))return opts.failInsert?null:{event_id:params?.[0]};
      if(sql.includes('set retry_ref_consumed_at')){
        if(opts.failAdmission)return null;
        consumed=params?.[5] as Date;return {retry_ref_consumed_at:consumed};
      }
      if(sql.includes('update incident_operations'))return opts.failUpdate?null:{correlation_id:correlationId};
      throw new Error('unexpected one');
    },
    query:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.startsWith('delete')&&opts.failDelete)throw Error('SQL failed');
      return sql.includes('from incident_operation_events')?opts.events??[schedule,failure]:[];
    },
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{transactions++;const value=await fn(q);
    if(opts.loseAdmissionAck&&transactions===1)throw Error('ack lost');return value;}} as unknown as Db;
  return {db,q,calls,transactions:()=>transactions,writes:()=>calls.filter(c=>/^(insert|update|delete)/.test(c.sql))};
}
test('default-off, invalid settings and non-PG never open a transaction',async()=>{
  const f=fixture();
  assert.deepEqual(await executeFirstIncidentRetry(f.db,undefined,request),{status:'unavailable'});
  assert.deepEqual(await executeFirstIncidentRetry({...f.db,driver:'mini'},policy,request),{status:'unavailable'});
  assert.deepEqual(await executeFirstIncidentRetry(f.db,{...policy,statementTimeoutMs:1},request),{status:'unavailable'});
  assert.equal(f.transactions(),0);
});
test('uses shared cleanup lock, original cutoff, and two events and outcome in one transaction',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await executeFirstIncidentRetry(f.db,{...policy,verifyLocked:async(q,r)=>{
    assert.equal(q,f.q);assert.deepEqual(r,ref);return evidence;
  }},request),{status:'completed'});
  assert.equal(f.transactions(),2);
  assert.deepEqual(f.calls[2]!.params,[1414679379,13]);
  assert.match(f.calls[3]!.sql,/for update of o/);
  const writes=f.writes();
  assert.equal(writes.length,5);
  assert.match(writes[0]!.sql,/set retry_ref_consumed_at/);
  assert.deepEqual(writes[1]!.params,[attemptEventId,correlationId,new Date(nowMs),'retry_attempted','verified_safe_transient_failure']);
  assert.deepEqual(writes[2],{sql:'delete from diagnostic_events where occurred_at < $1',params:[new Date(cutoffMs)]});
  assert.deepEqual(writes[3]!.params,[resultEventId,correlationId,new Date(nowMs+1),'confirmed_success','confirmed_success']);
  assert.match(writes[4]!.sql,/retries_completed=1/);
});
test('shared lock conflict, financial, unknown or previously completed operation cannot delete',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{lock:false},{row:null},{row:{...operation,operation_kind:'financial'}},
    {row:{...operation,outcome:'unknown'}},{row:{...operation,source_key:null}},
    {row:{...operation,retries_completed:1}},{row:{...operation,outcome:'succeeded',disposition:'none'}}]){
    const f=fixture(opts);
    assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('exact due schedule and failure evidence required, prior attempt blocks',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{clock:notBeforeMs-1},{events:[schedule]},{events:[schedule,{...failure,event_id:attemptEventId}]},
    {events:[schedule,failure,{...failure,event_id:resultEventId}]},{prior:{event_id:attemptEventId}}]){
    const f=fixture(opts);
    assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('missing or expired approval, unsafe cutoff and unverified lock block all writes',async()=>{
  if(config.sandboxInstance)return;
  for(const e of [null,{...evidence,cutoffMs:cutoffMs+1},{...evidence,validUntilMs:nowMs},
    {...evidence,scheduleEventId:resultEventId},{...evidence,sharedSourceLockEnforced:false}]){
    const f=fixture();
    assert.deepEqual(await executeFirstIncidentRetry(f.db,{...policy,verifyLocked:async()=>e} as unknown as typeof policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('failed SQL, event conflict, lost approval or projection conflict never report success',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{failDelete:true},{failInsert:true},{failUpdate:true},{end:evidence.validUntilMs}]){
    const f=fixture(opts);
    assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'uncertain'});
    assert.equal(f.transactions(),2);
  }
});
test('lost transaction acknowledgement returns uncertain with no second invocation',async()=>{
  if(config.sandboxInstance)return;
  let calls=0;
  const db={driver:'pg',tx:async()=>{calls++;throw Error('connection lost');}} as unknown as Db;
  assert.deepEqual(await executeFirstIncidentRetry(db,policy,request),{status:'uncertain'});
  assert.equal(calls,1);
});

test('unreserved, mismatched and already consumed references cannot execute',async()=>{
  if(config.sandboxInstance)return;
  for(const row of [{...operation,retry_ref_attempt_id:null},
    {...operation,retry_ref_attempt_id:resultEventId},{...operation,retry_ref_consumed_at:new Date(nowMs)}]){
    const f=fixture({row});
    assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
  const f=fixture({primary:false});
  assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'unavailable'});
  assert.equal(f.writes().length,0);
});
test('admission denial, CAS conflict and lost admission acknowledgement never reach delete',async()=>{
  if(config.sandboxInstance)return;
  const denied=fixture();
  assert.deepEqual(await executeFirstIncidentRetry(denied.db,{...policy,authorizeLaunchLocked:async()=>false},request),{status:'blocked'});
  assert.equal(denied.writes().length,0);
  for(const opts of [{failAdmission:true},{loseAdmissionAck:true}]){
    const f=fixture(opts);
    assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'uncertain'});
    assert.equal(f.transactions(),1);
    assert.equal(f.writes().filter(w=>w.sql.startsWith('delete')).length,0);
  }
});
test('authority revoked between acknowledged admission and execution consumes the attempt without delete',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let checks=0;
  assert.deepEqual(await executeFirstIncidentRetry(f.db,{...policy,authorizeLaunchLocked:async()=>++checks===1},request),{status:'uncertain'});
  assert.equal(f.transactions(),2);
  assert.equal(f.writes().length,1);
  assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
  assert.equal(f.writes().length,1);
});
test('failed execution never reopens consumed admission',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({failDelete:true});
  assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'uncertain'});
  assert.deepEqual(await executeFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
  assert.equal(f.writes().filter(w=>w.sql.startsWith('delete')).length,1);
});
