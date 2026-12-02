import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {readIncidentRecoveryTriage,assignIncidentRecoveryTriage} from '../src/services/incidentRecoveryTriage.ts';
const [actorId,correlationId,attemptEventId,assigneeId,requestId,request2]=Array.from({length:6},(_,i)=>
  String(i+1).repeat(8)+'-1111-1111-1111-111111111111') as [string,string,string,string,string,string];
const identity={actorId,sessionHash:'a'.repeat(64)};
const ref={correlationId,attemptEventId,consumedAtMs:1000};
const input={requestId,expectedAssignmentId:null,assigneeId};
const policy={enabled:true,reviewWithinMs:60000,permanentOwnerId:actorId,allowedAssigneeIds:[assigneeId],
  authorizeLocked:async(_q:Queryable,_i:unknown,_r:unknown,_mode:'read'|'assign')=>true};
const operation={correlation_id:correlationId,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
  outcome:'failed',disposition:'schedule_retry',retries_completed:0,retry_ref_attempt_id:attemptEventId,
  retry_ref_reserved_at:new Date(900),retry_ref_consumed_at:new Date(1000)};
type Audit={id:string;actor_id:string;data:Record<string,unknown>};
function fixture(opts:{row?:unknown;now?:number;busy?:boolean;deniedAssignee?:boolean;loseAck?:boolean}={}){
  const audit:Audit[]=[],calls:string[]=[];
  const q={
    query:async(sql:string)=>{calls.push(sql);return [];},
    one:async(sql:string,params?:unknown[])=>{
      calls.push(sql);
      if(sql.includes('pg_is_in_recovery'))return {primary:true};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:!opts.busy};
      if(sql.includes('from incident_operations'))return 'row' in opts?opts.row:operation;
      if(sql.includes('from users'))return opts.deniedAssignee&&params?.[0]===assigneeId?null:{id:params?.[0]};
      if(sql.includes("data->>'requestId'"))return audit.find(a=>a.data.requestId===params?.[2])??null;
      if(sql.includes('from audit_log'))return audit.at(-1)??null;
      if(sql.includes('clock_timestamp()'))return {at:new Date(opts.now??2000)};
      if(sql.startsWith('insert into audit_log')){
        const a={id:String(audit.length+1),actor_id:String(params?.[0]),data:params?.[3] as Record<string,unknown>};
        audit.push(a);return a;
      }
      throw Error('unexpected SQL');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{
    const v=await fn(q);if(opts.loseAck)throw Error('ack lost');return v;
  }} as unknown as Db;
  return {db,audit,calls};
}
test('consumed unfinished incident stays in admin queue with explicit deadline and reconciliation only',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({now:62000});
  assert.deepEqual(await readIncidentRecoveryTriage(f.db,policy,identity,ref),
    {status:'current',...ref,assignmentId:null,recordedAssigneeId:null,effectiveAssigneeId:null,
      dueAtMs:61000,overdue:true,routing:'admin_queue',nextStep:'reconcile_only'});
  assert.equal(f.audit.length,0);
});
test('assignment is audited once and deadline survives reassignment and changed policy',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const first=await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input);
  assert.equal(first.status,'current');
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input),first);
  assert.equal(f.audit.length,1);
  assert.equal('sessionHash' in f.audit[0]!.data,false);
  const next=await assignIncidentRecoveryTriage(f.db,{...policy,reviewWithinMs:120000},identity,ref,
    {requestId:request2,expectedAssignmentId:'1',assigneeId:null});
  assert.equal(next.status,'current');
  if(next.status==='current'){assert.equal(next.dueAtMs,61000);assert.equal(next.routing,'admin_queue');}
  assert.equal(f.audit.length,2);
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input),next);
});
test('outdated assignment CAS and conflicting request key cannot mutate history',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input);
  for(const p of [{...input,assigneeId:null},{...input,requestId:request2,assigneeId:null}]){
    assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,p),{status:'conflict'});
  }
  assert.equal(f.audit.length,1);
});
test('ineligible or unapproved assignee is blocked; revoked roster returns to admin queue',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({deniedAssignee:true});
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input),{status:'conflict'});
  const g=fixture();await assignIncidentRecoveryTriage(g.db,policy,identity,ref,input);
  const v=await readIncidentRecoveryTriage(g.db,{...policy,allowedAssigneeIds:[]},identity,ref);
  assert.equal(v.status,'current');
  if(v.status==='current'){assert.equal(v.recordedAssigneeId,assigneeId);assert.equal(v.effectiveAssigneeId,null);}
});
test('disabled authority, wrong owner and busy source do not assign',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,undefined,identity,ref,input),{status:'unavailable'});
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,{...identity,actorId:assigneeId},ref,input),{status:'unavailable'});
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,{...policy,authorizeLocked:async()=>false},identity,ref,input),{status:'unavailable'});
  assert.deepEqual(await assignIncidentRecoveryTriage(fixture({busy:true}).db,policy,identity,ref,input),{status:'unavailable'});
  assert.equal(f.audit.length,0);
});
test('changed, completed, financial or missing source cannot be assigned',async()=>{
  if(config.sandboxInstance)return;
  for(const row of [null,{...operation,outcome:'succeeded'},{...operation,operation_kind:'financial'},
    {...operation,retry_ref_consumed_at:new Date(1001)},{...operation,retries_completed:1}]){
    const f=fixture({row});
    assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input),{status:'stale'});
    assert.equal(f.audit.length,0);
  }
});
test('lost commit acknowledgement is uncertain without automatic resend',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({loseAck:true});
  assert.deepEqual(await assignIncidentRecoveryTriage(f.db,policy,identity,ref,input),{status:'uncertain'});
  assert.equal(f.audit.length,1);
});
