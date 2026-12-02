import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AttentionRecord} from '../src/domain/ownerAttention.ts';
import {enrichConsumedIncidentPriority,notifyIncidentRecoveryEscalation} from '../src/services/incidentRecoveryEscalation.ts';
import type {IncidentRecoveryTriageView} from '../src/services/incidentRecoveryTriage.ts';
const [actorId,correlationId,attemptEventId,assigneeId,requestId]=Array.from({length:5},(_,i)=>
  String(i+1).repeat(8)+'-1111-1111-1111-111111111111') as [string,string,string,string,string];
const identity={actorId,sessionHash:'a'.repeat(64)};
const ref={correlationId,attemptEventId,consumedAtMs:1000};
const triage={enabled:true,reviewWithinMs:60000,permanentOwnerId:actorId,allowedAssigneeIds:[assigneeId],
  authorizeLocked:async(_q:Queryable,_i:unknown,_r:unknown,_m:'read'|'assign')=>true};
const policy={enabled:true,criticalAfterMs:60000,triage,
  authorizeNoticeLocked:async(_q:Queryable,_i:unknown,_r:unknown,_l:'overdue'|'critical',_recipient:string)=>true};
const record:AttentionRecord={id:correlationId,state:'open',priority:'normal',appearedAt:100,updatedAt:900,dueAt:null};
const view:IncidentRecoveryTriageView={status:'current',...ref,assignmentId:'1',recordedAssigneeId:assigneeId,
  effectiveAssigneeId:assigneeId,dueAtMs:61000,overdue:false,routing:'assigned',nextStep:'reconcile_only'};
const operation={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  outcome:'failed',disposition:'schedule_retry',retries_completed:0,retry_ref_attempt_id:attemptEventId,
  retry_ref_reserved_at:new Date(900),retry_ref_consumed_at:new Date(1000)};
type Marker={attemptEventId:string;level:string;recipientId:string};
function fixture(opts:{now?:number;assigned?:boolean;busy?:boolean;operation?:unknown;failNotice?:boolean;failMarker?:boolean;loseAck?:boolean}={}){
  const markers:Marker[]=[],notices:unknown[][]=[],calls:string[]=[];
  let now=opts.now??62000;
  const q={
    query:async(sql:string)=>{calls.push(sql);return [];},
    one:async(sql:string,params?:unknown[])=>{
      calls.push(sql);
      if(sql.includes('pg_is_in_recovery'))return {primary:true};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:!opts.busy};
      if(sql.includes('from incident_operations'))return 'operation' in opts?opts.operation:operation;
      if(sql.includes('from users'))return {id:params?.[0]};
      if(sql.includes("data->>'level'"))return markers.some(m=>m.attemptEventId===params?.[2]&&
        m.level===params?.[3]&&m.recipientId===params?.[4])?{id:'2'}:null;
      if(sql.includes('from audit_log'))return opts.assigned===false?null:{id:'1',actor_id:actorId,data:{
        requestId,expectedAssignmentId:null,assigneeId,attemptEventId,consumedAtMs:1000,dueAtMs:61000}};
      if(sql.includes('clock_timestamp()'))return {at:new Date(now)};
      if(sql.startsWith('insert into notifications')){
        if(opts.failNotice)return null;
        notices.push(params??[]);return {id:'notice-'+notices.length};
      }
      if(sql.startsWith('insert into audit_log')){
        if(opts.failMarker)return null;
        markers.push(params?.[3] as Marker);return {id:String(markers.length+1)};
      }
      throw Error('unexpected SQL');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const n=notices.length,m=markers.length;let result:unknown;
    try{result=await fn(q);}catch(e){notices.length=n;markers.length=m;throw e;}
    if(opts.loseAck)throw Error('ack lost');
    return result;
  }} as unknown as Db;
  return {db,markers,notices,calls,setNow:(v:number)=>{now=v;}};
}
test('same canonical queue item receives deadline and high/critical priority without changing source ID or revision',()=>{
  assert.deepEqual(enrichConsumedIncidentPriority(record,view,policy,61000),{...record,dueAt:61000});
  assert.deepEqual(enrichConsumedIncidentPriority(record,view,policy,61001),{...record,dueAt:61000,priority:'high'});
  assert.deepEqual(enrichConsumedIncidentPriority(record,view,policy,121000),{...record,dueAt:61000,priority:'critical'});
  assert.deepEqual(enrichConsumedIncidentPriority({...record,priority:'critical',dueAt:2000},view,policy,2000),
    {...record,priority:'critical',dueAt:2000});
});
test('unrelated, resolved or future observation and invalid escalation policy leave record unchanged',()=>{
  for(const r of [{...record,id:actorId},{...record,state:'resolved' as const},{...record,updatedAt:1001}]){
    assert.equal(enrichConsumedIncidentPriority(r,view,policy,62000),r);
  }
  assert.equal(enrichConsumedIncidentPriority(record,view,policy,999),record);
  assert.equal(enrichConsumedIncidentPriority(record,view,{criticalAfterMs:0},62000),record);
});
test('overdue notice to effective assignee, then critical escalation to owner, once per level and recipient',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'notified',level:'overdue'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'already_notified'});
  assert.equal(f.notices[0]![0],assigneeId);
  assert.ok(!JSON.stringify(f.notices[0]!.slice(1)).includes(correlationId));
  f.setNow(121000);
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'notified',level:'critical'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'already_notified'});
  assert.equal(f.notices[1]![0],actorId);
  assert.equal(f.markers.length,2);
  assert.ok(f.calls.some(s=>s.includes('for update')));
});
test('unassigned incident routes overdue notice to owner; not due produces no notice',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({assigned:false,now:61000});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'not_due'});
  f.setNow(61001);
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'notified',level:'overdue'});
  assert.equal(f.notices[0]![0],actorId);
});
test('disabled, stale, busy or denied notice cannot write',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,undefined,identity,ref),{status:'unavailable'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,{...policy,authorizeNoticeLocked:async()=>false},identity,ref),{status:'unavailable'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(fixture({busy:true}).db,policy,identity,ref),{status:'unavailable'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(fixture({operation:{...operation,outcome:'succeeded'}}).db,policy,identity,ref),{status:'stale'});
  assert.equal(f.notices.length,0);
});
test('notice and marker must commit together, missing insert rolls back mock transaction',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{failNotice:true},{failMarker:true}]){
    const f=fixture(opts);
    assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'uncertain'});
    assert.equal(f.notices.length,0);assert.equal(f.markers.length,0);
  }
});
test('lost acknowledgement leaves committed marker and no duplicate on next explicit check',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({loseAck:true});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'uncertain'});
  assert.deepEqual(await notifyIncidentRecoveryEscalation(f.db,policy,identity,ref),{status:'uncertain'});
  assert.equal(f.notices.length,1);assert.equal(f.markers.length,1);
});
