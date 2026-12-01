import test from 'node:test';
import assert from 'node:assert/strict';
import {Router} from '../src/http/router.ts';
import {config} from '../src/config.ts';
import {sha256} from '../src/util.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import {registerOwnerAttentionIncidentHintRoutes} from '../src/http/ownerAttentionIncidentHintRoutes.ts';

const path='/api/admin/owner-attention/incident-hint';
const owner='11111111-1111-1111-1111-111111111111';
const id='22222222-2222-2222-2222-222222222222';
const token='a'.repeat(43),sessionHash=sha256(token);
const actor={id:owner,status:'active',roles:['admin']};
const grant={actorId:owner,sessionHash,epoch:'epoch-1'};
const body={source:'manual_intervention',id,updatedAt:1000};
const context=()=>({user:actor,headers:{authorization:'Bearer '+token},query:new URLSearchParams(),body});
const policy={enabled:true,permanentOwnerId:owner,authenticateSession:async(_hash:string)=>actor,
  currentGrant:async(_identity:{actorId:string;sessionHash:string})=>grant,reserveRead:async(_identity:{actorId:string;sessionHash:string})=>true};
function fixture(){
  let reads=0;
  const q={one:async(sql:string)=>{
    reads++;
    return sql.includes('join sessions')?{id:owner}:{
      correlation_id:id,operation_kind:'financial',outcome:'unknown',disposition:'reconcile',
      updated_at:new Date(1000),retry_not_before:null,retries_completed:0,observed_at:new Date(1200)
    };
  }} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  return {db,reads:()=>reads};
}
function handler(db:Db,p=policy){
  const r=new Router();registerOwnerAttentionIncidentHintRoutes(r,db,p);
  return r.match('POST',path)!.route.handler;
}
test('disabled and non-PG routes are absent; enabled route is admin-only and read-only POST',()=>{
  const r=new Router();registerOwnerAttentionIncidentHintRoutes(r,fixture().db);
  assert.equal(r.match('POST',path),null);
  registerOwnerAttentionIncidentHintRoutes(r,{driver:'mini'} as Db,policy);
  assert.equal(r.match('POST',path),null);
  registerOwnerAttentionIncidentHintRoutes(r,fixture().db,policy);
  if(config.sandboxInstance){assert.equal(r.match('POST',path),null);return;}
  assert.deepEqual(r.match('POST',path)?.route.auth,['admin']);
  assert.equal(r.match('GET',path),null);
  assert.throws(()=>registerOwnerAttentionIncidentHintRoutes(r,fixture().db,policy),/duplicate_incident_hint_route/);
});
test('strict request and header-only session before database reads',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),h=handler(f.db);
  for(const payload of [{...body,actorId:owner},{...body,sessionHash},{...body,source:'disputes'},
    {...body,updatedAt:1.5},{...body,id:'invalid'}]){
    await assert.rejects(async()=>h({...context(),body:payload}),{status:400});
  }
  await assert.rejects(async()=>h({...context(),query:new URLSearchParams('token='+token)}),{status:400});
  await assert.rejects(async()=>h({...context(),headers:{}}),{status:403});
  await assert.rejects(async()=>h({...context(),user:{...actor,id}}),{status:403});
  assert.equal(f.reads(),0);
});
test('uses canonical session hash, live grant and budget; outputs only read guidance',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture(),seen:string[]=[];
  const h=handler(f.db,{...policy,authenticateSession:async(h:string)=>{seen.push(h);return actor;},
    reserveRead:async(i:{actorId:string;sessionHash:string})=>{assert.deepEqual(i,{actorId:owner,sessionHash});return true;}});
  const result=await h(context());
  assert.deepEqual(result,{status:'current',source:'manual_intervention',id,updatedAt:1000,
    nextStep:'reconcile',retriesCompleted:0,scheduledNotBefore:null});
  assert.equal(f.reads(),2);
  assert.ok(seen.length>=2&&seen.every(h=>h===sessionHash));
});
test('wrong grant and exhausted budget cannot reach incident read',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  const wrong=handler(f.db,{...policy,currentGrant:async()=>({...grant,sessionHash:'wrong'})});
  assert.deepEqual(await wrong(context()),{status:'unavailable'});
  const exhausted=handler(f.db,{...policy,reserveRead:async()=>false});
  assert.deepEqual(await exhausted(context()),{status:'unavailable'});
  assert.equal(f.reads(),0);
});
test('epoch change after reading discards incident hint',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();let calls=0;
  const h=handler(f.db,{...policy,currentGrant:async()=>({...grant,epoch:++calls===1?'epoch-1':'epoch-2'})});
  assert.deepEqual(await h(context()),{status:'unavailable'});
  assert.equal(f.reads(),2);assert.equal(calls,2);
});
test('failed authority or budget returns generic unavailable, not provider error',async()=>{
  if(config.sandboxInstance)return;
  const f=fixture();
  for(const p of [{...policy,currentGrant:async()=>{throw new Error('private policy');}},
    {...policy,reserveRead:async()=>{throw new Error('private budget');}}]){
    assert.deepEqual(await handler(f.db,p)(context()),{status:'unavailable'});
  }
  assert.equal(f.reads(),0);
});
