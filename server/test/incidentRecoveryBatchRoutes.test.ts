import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import {sha256} from '../src/util.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {registerIncidentRecoveryBatchRoutes,type IncidentRecoveryBatchHttpPolicy} from '../src/http/incidentRecoveryBatchRoutes.ts';

const path='/api/admin/owner-attention/incident-recovery/batch';
const owner='11111111-1111-1111-1111-111111111111';
const id='22222222-2222-2222-2222-222222222222';
const token='a'.repeat(43),sessionHash=sha256(token);
const actor={id:owner,status:'active',roles:['admin'],owner_id:null};
const grant={actorId:owner,sessionHash,epoch:'epoch-1'};
const body={limit:5,cursor:null};
const ctx=()=>({user:actor,headers:{authorization:'Bearer '+token},query:new URLSearchParams(),body});
const policy:IncidentRecoveryBatchHttpPolicy={enabled:true,permanentOwnerId:owner,
  authenticateSession:async()=>actor,currentGrant:async()=>grant,reserveBatch:async()=>true,
  authorizeEpochLocked:async()=>true,batch:{enabled:true,authorizeDiscoveryLocked:async()=>true,
    notice:{enabled:true,criticalAfterMs:60000,authorizeNoticeLocked:async()=>true,
      triage:{enabled:true,reviewWithinMs:60000,permanentOwnerId:owner,allowedAssigneeIds:[],authorizeLocked:async()=>true}}}};
function fixture(){
  let tx=0,discovery=0;
  const q={query:async(sql:string)=>{if(sql.includes('date_trunc'))discovery++;return [];},
    one:async(sql:string)=>sql.includes('pg_is_in_recovery')?{primary:true}:{id:owner}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>{tx++;return fn(q);}} as unknown as Db;
  return {db,tx:()=>tx,discovery:()=>discovery};
}
function handler(db:Db,p=policy){
  const r=new Router();registerIncidentRecoveryBatchRoutes(r,db,p);
  return r.match('POST',path)!.route.handler;
}
test('registration is off by default, excludes mini and mismatched owner',()=>{
  const r=new Router(),f=fixture();
  registerIncidentRecoveryBatchRoutes(r,f.db);
  registerIncidentRecoveryBatchRoutes(r,{driver:'mini'} as Db,policy);
  registerIncidentRecoveryBatchRoutes(r,f.db,{...policy,permanentOwnerId:id});
  assert.equal(r.match('POST',path),null);
  registerIncidentRecoveryBatchRoutes(r,f.db,policy);
  if(config.sandboxInstance){assert.equal(r.match('POST',path),null);return;}
  assert.deepEqual(r.match('POST',path)?.route.auth,['admin']);
  assert.equal(r.match('GET',path),null);
  assert.throws(()=>registerIncidentRecoveryBatchRoutes(r,f.db,policy),/duplicate_incident_recovery_batch_route/);
});
test('strict cursor, limit, header and sole owner checked before admission',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let budget=0;
  const h=handler(f.db,{...policy,reserveBatch:async()=>{budget++;return true;}});
  for(const payload of [{...body,limit:26},{...body,limit:0},{...body,actorId:owner},
    {...body,cursor:{correlationId:id,consumedAtMs:-1}},{...body,cursor:{correlationId:id,consumedAtMs:1,extra:true}}])
    await assert.rejects(async()=>h({...ctx(),body:payload}),{status:400});
  await assert.rejects(async()=>h({...ctx(),query:new URLSearchParams('token=x')}),{status:400});
  await assert.rejects(async()=>h({...ctx(),headers:{}}),{status:403});
  await assert.rejects(async()=>h({...ctx(),user:{...actor,roles:['admin','master']}}),{status:403});
  await assert.rejects(async()=>h({...ctx(),user:{...actor,id}}),{status:403});
  assert.equal(budget,0);assert.equal(f.tx(),0);
});
test('empty authorized page binds exact hash, epoch and weighted admission',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let fenced=0,budget=0;
  const h=handler(f.db,{...policy,authenticateSession:async(hash)=>{assert.equal(hash,sessionHash);return actor;},
    reserveBatch:async(i,n)=>{assert.deepEqual(i,{actorId:owner,sessionHash});assert.equal(n,5);budget++;return true;},
    authorizeEpochLocked:async(_q,g)=>{assert.deepEqual(g,grant);fenced++;return true;}});
  assert.deepEqual(await h(ctx()),{status:'complete_page',observed:0,scanExhausted:true,next:null,
    counts:{notified:0,alreadyNotified:0,notDue:0,stale:0,unavailable:0,uncertain:0}});
  assert.equal(fenced,1);assert.equal(budget,1);assert.equal(f.discovery(),1);
});
test('denied grant, budget or changed epoch before dispatch cannot query DB',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  for(const p of [{...policy,currentGrant:async()=>({...grant,actorId:id})},
    {...policy,reserveBatch:async()=>false},
    {...policy,currentGrant:async()=>({...grant,epoch:++calls===1?'epoch-1':'epoch-2'})}]){
    assert.deepEqual(await handler(f.db,p)(ctx()),{status:'unavailable'});
  }
  assert.equal(f.tx(),0);
});
test('locked epoch denial prevents discovery even after valid admission',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  assert.deepEqual(await handler(f.db,{...policy,authorizeEpochLocked:async()=>false})(ctx()),{status:'unavailable'});
  assert.equal(f.tx(),1);assert.equal(f.discovery(),0);
});
test('post-dispatch grant loss hides counts and cannot imply rollback',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  const h=handler(f.db,{...policy,currentGrant:async()=>({...grant,epoch:++calls<3?'epoch-1':'epoch-2'})});
  assert.deepEqual(await h(ctx()),{status:'uncertain'});
  assert.equal(f.discovery(),1);
});
test('provider exception before dispatch is unavailable; after dispatch is uncertain',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  assert.deepEqual(await handler(f.db,{...policy,reserveBatch:async()=>{throw Error('private');}})(ctx()),{status:'unavailable'});
  assert.equal(f.tx(),0);
  const h=handler(f.db,{...policy,currentGrant:async()=>{if(++calls===3)throw Error('private');return grant;}});
  assert.deepEqual(await h(ctx()),{status:'uncertain'});assert.equal(f.tx(),1);
});
