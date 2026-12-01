import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {scheduleFirstIncidentRetry} from '../src/services/incidentRetrySchedule.ts';
const correlationId='11111111-1111-1111-1111-111111111111';
const failureEventId='22222222-2222-2222-2222-222222222222';
const scheduleEventId='33333333-3333-3333-3333-333333333333';
const request={correlationId,failureEventId,scheduleEventId};
const row={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  outcome:'failed',disposition:'manual_review',updated_at:new Date(1000),deadline_at:new Date(900),
  retries_completed:0,retry_not_before:null};
const event={event_id:failureEventId,occurred_at:new Date(1000),event_kind:'confirmed_failure',reason_code:'confirmed_failure'};
const evidence={correlationId,failureEventId,sourceKey:'diagnostics_cleanup' as const,failureAtMs:1000,
  confirmedFailure:true as const,explicitApproval:true as const,verifiedIdempotent:true as const,
  failure:'transient' as const,validUntilMs:5000};
const policy={enabled:true,initialDelayMs:100,maxDelayMs:1000,
  verifyLocked:async(_q:Queryable,_ref:unknown)=>evidence};
function fixture(opts:{operation?:unknown;events?:unknown[];previous?:unknown;clock?:number;insert?:unknown;update?:unknown}={}){
  const calls:{sql:string;params?:unknown[]}[]=[];
  const q={
    one:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.includes('for update of o'))return 'operation' in opts?opts.operation:row;
      if(sql.includes("event_kind in ('retry_scheduled'"))return opts.previous??null;
      if(sql.includes('clock_timestamp()'))return {at:new Date(opts.clock??2000)};
      if(sql.includes('insert into'))return 'insert' in opts?opts.insert:{event_id:scheduleEventId};
      if(sql.includes('update incident_operations'))return 'update' in opts?opts.update:{correlation_id:correlationId};
      throw new Error('unexpected SQL');
    },
    query:async(sql:string,params?:unknown[])=>{calls.push({sql,params});return opts.events??[event];}
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,q,calls,writes:()=>calls.filter(c=>/^(insert|update)/.test(c.sql))};
}
test('disabled and non-PG candidates never read or write',async()=>{
  const f=fixture();
  assert.deepEqual(await scheduleFirstIncidentRetry(f.db,undefined,request),{status:'unavailable'});
  assert.deepEqual(await scheduleFirstIncidentRetry({...f.db,driver:'mini'},policy,request),{status:'unavailable'});
  assert.equal(f.calls.length,0);
});
test('uses canonical row lock, exact failure, fresh approval and atomic journal schedule',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const result=await scheduleFirstIncidentRetry(f.db,{...policy,verifyLocked:async(q,ref)=>{
    assert.equal(q,f.q);
    assert.deepEqual(ref,{correlationId,failureEventId,sourceKey:'diagnostics_cleanup',failureAtMs:1000});
    return evidence;
  }},request);
  assert.deepEqual(result,{status:'scheduled',notBeforeMs:2100});
  assert.match(f.calls[0]!.sql,/for update of o/);
  const writes=f.writes();
  assert.equal(writes.length,2);
  assert.deepEqual(writes[0]!.params,[scheduleEventId,correlationId,new Date(2000)]);
  assert.deepEqual(writes[1]!.params,[correlationId,new Date(2000),new Date(2100)]);
});
test('financial, ambiguous, unsupported and already scheduled operations are blocked',async()=>{
  if(config.sandboxInstance)return;
  for(const operation of [null,{...row,operation_kind:'financial'},{...row,source_key:null},
    {...row,component:'payments'},{...row,outcome:'unknown'},{...row,disposition:'schedule_retry'},
    {...row,retries_completed:1}]){
    const f=fixture({operation});
    assert.deepEqual(await scheduleFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('missing, different, ambiguous and historically retried failure events block scheduling',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{events:[]},{events:[{...event,event_id:scheduleEventId}]},
    {events:[{...event,event_kind:'outcome_unknown'}]},{events:[event,{...event,event_id:scheduleEventId}]},
    {previous:{event_id:scheduleEventId}}]){
    const f=fixture(opts);
    assert.deepEqual(await scheduleFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
});
test('expired, unmatched or insufficient evidence and clock rollback cannot schedule',async()=>{
  if(config.sandboxInstance)return;
  for(const e of [null,{...evidence,validUntilMs:2000},{...evidence,validUntilMs:2100},
    {...evidence,failureEventId:scheduleEventId}]){
    const f=fixture();
    assert.deepEqual(await scheduleFirstIncidentRetry(f.db,{...policy,verifyLocked:async()=>e} as unknown as typeof policy,request),{status:'blocked'});
    assert.equal(f.writes().length,0);
  }
  const f=fixture({clock:999});
  assert.deepEqual(await scheduleFirstIncidentRetry(f.db,policy,request),{status:'blocked'});
  assert.equal(f.writes().length,0);
});
test('conflicting event or failed compare-and-set returns unavailable, never execution permission',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{insert:null},{update:null}]){
    const f=fixture(opts);
    assert.deepEqual(await scheduleFirstIncidentRetry(f.db,policy,request),{status:'unavailable'});
  }
});
test('lost transaction acknowledgement returns unavailable and does not retry',async()=>{
  if(config.sandboxInstance)return;
  let calls=0;
  const db={driver:'pg',tx:async()=>{calls++;throw new Error('connection lost');}} as unknown as Db;
  assert.deepEqual(await scheduleFirstIncidentRetry(db,policy,request),{status:'unavailable'});
  assert.equal(calls,1);
});
