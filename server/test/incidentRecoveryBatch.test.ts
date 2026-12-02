import test from 'node:test';
import assert from 'node:assert/strict';
import {config} from '../src/config.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {processIncidentRecoveryBatch,readPrioritizedIncidentAttention} from '../src/services/incidentRecoveryBatch.ts';
import {readOwnerAttentionExtraSources} from '../src/services/ownerAttentionExtraSources.ts';
const id=(n:number)=>String(n).repeat(8)+'-1111-1111-1111-111111111111';
const actorId=id(1),identity={actorId,sessionHash:'a'.repeat(64)};
const priority={reviewWithinMs:60000,criticalAfterMs:60000};
const policy={enabled:true,authorizeDiscoveryLocked:async()=>true,notice:{
  enabled:true,criticalAfterMs:60000,authorizeNoticeLocked:async()=>true,
  triage:{enabled:true,reviewWithinMs:60000,permanentOwnerId:actorId,allowedAssigneeIds:[],
    authorizeLocked:async()=>true}}};
const candidates=[2,3,4].map(n=>({correlation_id:id(n),attempt_id:id(n+4),consumed_at:new Date(1000)}));
function fixture(opts:{primary?:boolean;live?:boolean;rows?:typeof candidates;failItem?:string}={}){
  const calls:{sql:string;params?:unknown[]}[]=[],markers=new Set<string>(),notices:string[]=[];
  let transactions=0,current='';
  const q={
    query:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.includes('date_trunc'))return (opts.rows??candidates).filter(c=>!params?.[1]||c.correlation_id>String(params[1])).slice(0,Number(params?.[2]));
      return [];
    },
    one:async(sql:string,params?:unknown[])=>{
      calls.push({sql,params});
      if(sql.includes('pg_is_in_recovery'))return {primary:opts.primary??true};
      if(sql.includes('join sessions'))return opts.live===false?null:{id:actorId};
      if(sql.includes('pg_try_advisory_xact_lock'))return {acquired:true};
      if(sql.includes('from incident_operations')){
        current=String(params?.[0]);const row=candidates.find(c=>c.correlation_id===current);
        if(!row||current===opts.failItem)return null;
        return {correlation_id:current,component:'worker',operation_kind:'other',source_key:'diagnostics_cleanup',
          outcome:'failed',disposition:'schedule_retry',retries_completed:0,retry_ref_attempt_id:row.attempt_id,
          retry_ref_consumed_at:row.consumed_at,retry_ref_reserved_at:new Date(900)};
      }
      if(sql.includes('from users'))return {id:actorId};
      if(sql.includes('clock_timestamp()'))return {at:new Date(62000)};
      if(sql.includes("data->>'level'"))return markers.has(current)?{id:'1'}:null;
      if(sql.includes('from audit_log'))return null;
      if(sql.startsWith('insert into notifications')){notices.push(current);return {id:'1'};}
      if(sql.startsWith('insert into audit_log')){markers.add(current);return {id:'1'};}
      throw Error('unexpected SQL');
    }
  } as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{transactions++;return fn(q);}} as unknown as Db;
  return {db,calls,notices,markers,transactions:()=>transactions};
}
test('batch scans bounded keyset pages and reuses one existing notice per incident',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const first=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  assert.equal(first.status,'partial');
  if(first.status==='unavailable')throw Error('expected page');
  assert.equal(first.counts.notified,2);assert.equal(first.observed,2);
  assert.deepEqual(first.next,{correlationId:id(3),consumedAtMs:1000});
  assert.equal(f.transactions(),3);
  const next=await processIncidentRecoveryBatch(f.db,policy,identity,2,first.next);
  assert.equal(next.status,'complete_page');
  if(next.status==='unavailable')throw Error('expected page');
  assert.equal(next.counts.notified,1);assert.equal(next.next,null);
  const again=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  assert.equal(again.status,'partial');
  if(again.status==='unavailable')throw Error('expected page');
  assert.equal(again.counts.alreadyNotified,2);assert.deepEqual(again.next,first.next);
  assert.deepEqual(f.notices,[id(2),id(3),id(4)]);
});
test('stale candidate does not obstruct progression to later candidates',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({failItem:id(2)});
  const v=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  if(v.status==='unavailable')throw Error('expected page');
  assert.equal(v.counts.stale,1);assert.equal(v.counts.notified,1);
  assert.deepEqual(v.next,{correlationId:id(3),consumedAtMs:1000});
});
test('disabled, invalid cursor, oversized page and wrong owner cannot discover',async()=>{
  const f=fixture();
  for(const v of [await processIncidentRecoveryBatch(f.db,undefined,identity,2),
    await processIncidentRecoveryBatch(f.db,policy,identity,26),
    await processIncidentRecoveryBatch(f.db,policy,identity,2,{correlationId:'bad',consumedAtMs:1}),
    await processIncidentRecoveryBatch(f.db,policy,{...identity,actorId:id(2)},2)])assert.deepEqual(v,{status:'unavailable'});
  assert.equal(f.transactions(),0);
});
test('replica, absent live session and denied discovery fail closed',async()=>{
  if(config.sandboxInstance)return;
  for(const opts of [{primary:false},{live:false}]){
    const f=fixture(opts);
    assert.deepEqual(await processIncidentRecoveryBatch(f.db,policy,identity,2),{status:'unavailable'});
    assert.equal(f.notices.length,0);
  }
  const f=fixture();
  assert.deepEqual(await processIncidentRecoveryBatch(f.db,{...policy,authorizeDiscoveryLocked:async()=>false},identity,2),{status:'unavailable'});
  assert.equal(f.notices.length,0);
});
test('priority query ranks before limit, keeps canonical IDs and malformed deadline visible',async()=>{
  const calls:string[]=[];
  const q={query:async(sql:string)=>{calls.push(sql);return [
    {id:id(2),appeared_at:new Date(100),updated_at:new Date(900),due_ms:'61000',priority:'critical'},
    {id:id(3),appeared_at:new Date(100),updated_at:new Date(900),due_ms:'120000',priority:'high'},
    {id:id(4),appeared_at:new Date(100),updated_at:new Date(900),due_ms:'bad',priority:'normal'}
  ];}} as unknown as Queryable;
  const v=await readPrioritizedIncidentAttention(q,121000,priority);
  assert.equal(v.source,'manual_intervention');assert.equal(v.coverage,'partial');
  assert.deepEqual(v.records.map(r=>[r.id,r.priority,r.dueAt]),[[id(2),'critical',61000],[id(3),'high',120000],[id(4),'normal',null]]);
  assert.match(calls[0]!,/order by rank,due nulls last,updated_at,id limit 201/);
  assert.equal((await readPrioritizedIncidentAttention(q,121000,{...priority,criticalAfterMs:0})).coverage,'unavailable');
  assert.equal(calls.length,1);
});
test('existing extra source chooses exactly one prioritized snapshot, or schema-compatible legacy snapshot',async()=>{
  for(const ready of [true,false]){
    const calls:string[]=[];
    const q={one:async(sql:string)=>{calls.push(sql);return sql.includes('information_schema')?{ready}:{present:true};},
      query:async(sql:string)=>{calls.push(sql);return [{id:id(2),appeared_at:new Date(100),updated_at:new Date(900),due_ms:'61000',priority:'normal'}];}
    } as unknown as Queryable;
    const out=await readOwnerAttentionExtraSources(q,121000,{includeIncidentReview:true,incidentRecoveryPriority:priority});
    assert.equal(out.length,1);assert.equal(out[0]!.source,'manual_intervention');
    assert.equal(out[0]!.records[0]!.priority,ready?'critical':'normal');
    assert.equal(calls.filter(s=>s.includes('with base as')).length,ready?1:0);
  }
});

test('invalid lookahead or duplicate key rejects discovery before any notice writes',async()=>{
  if(config.sandboxInstance)return;
  for(const rows of [
    [candidates[0]!,candidates[1]!,{...candidates[2]!,consumed_at:new Date(NaN)}],
    [candidates[0]!,candidates[1]!,candidates[1]!],
    [candidates[1]!,candidates[0]!,candidates[2]!]
  ]){
    const f=fixture({rows});
    assert.deepEqual(await processIncidentRecoveryBatch(f.db,policy,identity,2),{status:'unavailable'});
    assert.equal(f.transactions(),1);
    assert.deepEqual(f.notices,[]);
  }
});
test('invalid attempt is counted but a valid scan key still advances',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({rows:[{...candidates[0]!,attempt_id:'bad'},candidates[1]!,candidates[2]!]});
  const v=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  if(v.status==='unavailable')throw Error('expected page');
  assert.equal(v.status,'partial');assert.equal(v.scanExhausted,false);
  assert.equal(v.counts.unavailable,1);assert.equal(v.counts.notified,1);
  assert.deepEqual(v.next,{correlationId:id(3),consumedAtMs:1000});
});
test('exhausted discovery is not a successful pass if an item became stale',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({rows:[candidates[0]!],failItem:id(2)});
  const v=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  if(v.status==='unavailable')throw Error('expected page');
  assert.equal(v.status,'partial');assert.equal(v.scanExhausted,true);
  assert.equal(v.counts.stale,1);assert.equal(v.next,null);
  assert.equal(f.notices.length,0);
});
test('empty authorized discovery explicitly reports exhaustion without side effects',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture({rows:[]});
  const v=await processIncidentRecoveryBatch(f.db,policy,identity,2);
  if(v.status==='unavailable')throw Error('expected page');
  assert.equal(v.status,'complete_page');assert.equal(v.scanExhausted,true);
  assert.equal(v.observed,0);assert.equal(v.next,null);assert.equal(f.transactions(),1);
});
