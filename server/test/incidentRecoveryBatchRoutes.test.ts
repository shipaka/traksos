import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import {sha256} from '../src/util.ts';
import {incidentBatchCapabilityBinding} from '../src/services/incidentBatchCapability.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {registerIncidentRecoveryBatchRoutes,type IncidentRecoveryBatchHttpPolicy} from '../src/http/incidentRecoveryBatchRoutes.ts';

const path='/api/admin/owner-attention/incident-recovery/batch',receipt=path+'/receipt';
const owner='11111111-1111-1111-1111-111111111111',id='22222222-2222-2222-2222-222222222222';
const token='a'.repeat(43),sessionHash=sha256(token);
const actor={id:owner,status:'active',roles:['admin'],owner_id:null};
const grant={actorId:owner,sessionHash,epoch:'epoch-1'};
const body={requestId:id,limit:5,cursor:null};
const ctx=(mode:'run'|'receipt'='run')=>({user:actor,headers:{authorization:'Bearer '+token,'x-traksos-incident-batch-binding':incidentBatchCapabilityBinding(grant,mode)!},query:new URLSearchParams(),body});
const page={status:'complete_page',observed:0,scanExhausted:true,next:null,
  counts:{notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0}};
const policy:IncidentRecoveryBatchHttpPolicy={enabled:true,permanentOwnerId:owner,
  authenticateSession:async()=>actor,currentGrant:async()=>grant,reserveBatch:async()=>true,reserveReceipt:async()=>true,reserveCapability:async()=>true,
  authorizeEpochLocked:async()=>true,authorizeJournalLocked:async()=>true,authorizeEvidenceLocked:async()=>true,
  batch:{enabled:true,authorizeDiscoveryLocked:async()=>true,
    notice:{enabled:true,criticalAfterMs:60000,authorizeNoticeLocked:async()=>true,
      triage:{enabled:true,reviewWithinMs:60000,permanentOwnerId:owner,allowedAssigneeIds:[],authorizeLocked:async()=>true}}}};
function fixture(){
  let tx=0,discovery=0;
  const rows:{id:string;actor_id:string;target:string;action:string;data:any}[]=[];
  const q={query:async(sql:string,p?:unknown[])=>{
    if(sql.includes('date_trunc')){discovery++;return [];}
    if(sql.includes('from incident_batch_control.batch_events'))return rows.filter(r=>r.action===p?.[0]&&r.target===p?.[1]).slice(0,sql.includes('limit 2')?2:4);
    return [];
  },one:async(sql:string,p?:unknown[])=>{
    if(sql.includes('pg_is_in_recovery'))return {primary:true};
    if(sql.includes('pg_try_advisory'))return {acquired:true};
    if(sql.includes('join sessions'))return {id:owner};
    if(sql.includes('incident_batch_control.append_batch_event(')){
      const r={id:String(rows.length+1),actor_id:String(p?.[0]),action:String(p?.[1]),target:String(p?.[2]),data:p?.[3]};
      rows.push(r);return r;
    }
    if(sql.includes('from incident_batch_control.batch_events'))return rows.filter(r=>r.action===p?.[0]).at(-1)??null;
    throw Error('unexpected SQL');
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{tx++;const n=rows.length;try{return await fn(q);}catch(e){rows.length=n;throw e;}}} as unknown as Db;
  return {db,rows,tx:()=>tx,discovery:()=>discovery};
}
function handler(db:Db,p=policy,route=path){
  const r=new Router();registerIncidentRecoveryBatchRoutes(r,db,p);
  return r.match('POST',route)!.route.handler;
}
test('both routes off by default, PG only, explicit complete authority',()=>{
  const r=new Router(),f=fixture();
  registerIncidentRecoveryBatchRoutes(r,f.db);
  registerIncidentRecoveryBatchRoutes(r,{driver:'mini'} as Db,policy);
  registerIncidentRecoveryBatchRoutes(r,f.db,{...policy,permanentOwnerId:id});
  registerIncidentRecoveryBatchRoutes(r,f.db,{...policy,reserveReceipt:undefined} as unknown as IncidentRecoveryBatchHttpPolicy);
  assert.equal(r.match('POST',path),null);assert.equal(r.match('POST',receipt),null);
  registerIncidentRecoveryBatchRoutes(r,f.db,policy);
  if(config.sandboxInstance){assert.equal(r.match('POST',path),null);return;}
  for(const p of [path,receipt]){assert.deepEqual(r.match('POST',p)?.route.auth,['admin']);assert.equal(r.match('GET',p),null);}
  assert.throws(()=>registerIncidentRecoveryBatchRoutes(r,f.db,policy),/duplicate_incident_recovery_batch_route/);
});
test('strict requestId, cursor, limit, header and sole owner checked for both routes',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  for(const route of [path,receipt]){
    const h=handler(f.db,policy,route),context=()=>ctx(route===receipt?'receipt':'run');
    for(const payload of [{...body,requestId:undefined},{...body,requestId:'invalid'},{...body,limit:26},{...body,limit:0},
      {...body,actorId:owner},{...body,page},{...body,cursor:{correlationId:id,consumedAtMs:-1}}])
      await assert.rejects(async()=>h({...context(),body:payload}),{status:400});
    await assert.rejects(async()=>h({...context(),query:new URLSearchParams('token=x')}),{status:400});
    await assert.rejects(async()=>h({...context(),headers:{}}),{status:403});
    await assert.rejects(async()=>h({...context(),user:{...actor,roles:['admin','master']}}),{status:403});
    await assert.rejects(async()=>h({...context(),user:{...actor,id}}),{status:403});
  }
  assert.equal(f.tx(),0);
});
test('actual Q/P/R path stores terminal evidence; exact duplicate cannot dispatch again',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let budget=0;
  const h=handler(f.db,{...policy,authenticateSession:async(hash)=>{assert.equal(hash,sessionHash);return actor;},
    reserveBatch:async(i,n)=>{assert.deepEqual(i,{actorId:owner,sessionHash});assert.equal(n,5);budget++;return true;},
    authorizeEpochLocked:async(_q,g,m)=>{assert.deepEqual(g,grant);assert.equal(m,'run');return true;}});
  assert.deepEqual(await h(ctx()),page);
  assert.deepEqual(f.rows.map(r=>r.data.phase??'evidence'),['reserved','dispatched','evidence','confirmed']);
  assert.deepEqual(await h(ctx()),{status:'unavailable'});
  assert.equal(budget,2);assert.equal(f.discovery(),1);assert.equal(f.rows.length,4);
});
test('receipt only reads exact confirmed page, with separate grant and read admission',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await handler(f.db)(ctx());let reads=0;
  const h=handler(f.db,{...policy,currentGrant:async(_i,m)=>m==='receipt'?grant:null,
    reserveBatch:async()=>{throw Error('must not dispatch');},reserveReceipt:async()=>{reads++;return true;},
    authorizeEpochLocked:async(_q,_g,m)=>m==='receipt'},receipt);
  assert.deepEqual(await h(ctx('receipt')),{status:'confirmed',requestId:id,page});
  assert.deepEqual(await h({...ctx('receipt'),body:{...body,limit:10}}),{status:'unavailable'});
  assert.equal(reads,2);assert.equal(f.rows.length,4);assert.equal(f.discovery(),1);
});
test('run grant, admission or locked journal denial cannot dispatch',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  for(const p of [{...policy,currentGrant:async()=>({...grant,actorId:id})},
    {...policy,reserveBatch:async()=>false},{...policy,authorizeJournalLocked:async()=>false}]){
    assert.deepEqual(await handler(f.db,p)(ctx()),{status:'unavailable'});
  }
  assert.equal(f.rows.length,0);assert.equal(f.discovery(),0);
});
test('failed terminal authority retains unresolved journal; receipt never retries',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const h=handler(f.db,{...policy,authorizeEvidenceLocked:async(_q,_g,m)=>m!=='write'});
  assert.deepEqual(await h(ctx()),{status:'uncertain'});
  assert.deepEqual(f.rows.map(r=>r.data.phase),['reserved','dispatched']);
  assert.deepEqual(await handler(f.db,policy,receipt)(ctx('receipt')),{status:'unconfirmed'});
  assert.equal(f.discovery(),1);assert.equal(f.rows.length,2);
});
test('revocation after discovery hides counts and blocks new request',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const p={...policy,currentGrant:async()=>({...grant,epoch:f.discovery()?'epoch-2':'epoch-1'})};
  assert.deepEqual(await handler(f.db,p)(ctx()),{status:'uncertain'});
  assert.equal(f.rows.length,2);
  assert.deepEqual(await handler(f.db)({...ctx(),body:{...body,requestId:owner}}),{status:'unavailable'});
  assert.equal(f.discovery(),1);
});
test('receipt denial and post-read epoch change hide result without mutations',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();await handler(f.db)(ctx());
  const before=f.tx();
  assert.deepEqual(await handler(f.db,{...policy,reserveReceipt:async()=>false},receipt)(ctx('receipt')),{status:'unavailable'});
  assert.equal(f.tx(),before);
  let calls=0;
  const p={...policy,currentGrant:async()=>({...grant,epoch:++calls<3?'epoch-1':'epoch-2'})};
  assert.deepEqual(await handler(f.db,p,receipt)(ctx('receipt')),{status:'unavailable'});
  assert.equal(f.rows.length,4);assert.equal(f.discovery(),1);
});

test('mode-specific binding required before journal or receipt work',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),h=handler(f.db);
  await assert.rejects(async()=>h({...ctx(),headers:{authorization:'Bearer '+token}}),{status:403});
  assert.deepEqual(await h(ctx('receipt')),{status:'unavailable'});
  assert.deepEqual(await handler(f.db,policy,receipt)(ctx()),{status:'unavailable'});
  assert.deepEqual(await handler(f.db,{...policy,currentGrant:async()=>({...grant,epoch:'epoch-2'})})(ctx()),{status:'unavailable'});
  assert.equal(f.tx(),0);assert.equal(f.rows.length,0);
});
test('dedicated capability has independent read admission and no batch writes',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),r=new Router();
  registerIncidentRecoveryBatchRoutes(r,f.db,{...policy,currentGrant:async(_i,m)=>m==='run'?null:grant});
  const h=r.match('GET',path+'/capability')!.route.handler;
  assert.deepEqual(await h(ctx()),{status:'available',actorId:owner,runBinding:null,receiptBinding:incidentBatchCapabilityBinding(grant,'receipt')});
  assert.equal(f.rows.length,0);assert.equal(f.discovery(),0);
});
