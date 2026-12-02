import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router,type Ctx} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {AdminAuditAuthority,AuditWindow} from '../src/services/adminAuditSnapshot.ts';
import {registerAdminAuditSignalRoutes as register,ADMIN_AUDIT_SIGNAL_PATH as path,type AdminAuditSignalDeps} from '../src/http/adminAuditSignalRoutes.ts';
const ownerId='00000000-0000-4000-8000-000000000001',actor='00000000-0000-4000-8000-000000000002';
const sessionHash=createHash('sha256').update('synthetic-token').digest('hex');
const scope={ownerId,sessionHash,authorityEpoch:'epoch',policyRevision:'test',fromMs:100,toMs:200};
const window:AuditWindow={fromMs:100,toMs:200,policy:{revision:'test',windowMs:100,thresholds:{
  role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}};
const row={id:'1',actor_id:actor,action:'user.roles',section:'redacted',at_ms:'150'};
const authority:AdminAuditAuthority={authorize:async()=>true,selectClosedWindow:async()=>window,verifyEvidence:async()=> 'complete'};
function fixture(rows:unknown[]=[row]){
  let reads=0;
  const q:Queryable={async query<T>(sql:string):Promise<T[]>{if(sql.includes('from audit_log')){reads++;return rows as T[];}return [];},
    async one<T>():Promise<T|null>{return {now_ms:'200'} as T;}};
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  const deps:AdminAuditSignalDeps={db,resolve:async()=>({scope,authority}),consumeReadBudget:async()=>true,stillAuthorized:async()=>true};
  return {deps,reads:()=>reads};
}
const ctx=(overrides:Partial<Ctx>={}):Ctx=>({req:{} as Ctx['req'],params:{},query:new URLSearchParams(),body:undefined,
  user:{id:ownerId,phone:'',name:null,roles:['admin'],status:'active',owner_id:null},ip:'127.0.0.1',rawBody:'',
  headers:{authorization:'Bearer synthetic-token'},...overrides});
const hidden={status:'not_available'};
async function get(d:AdminAuditSignalDeps,c=ctx()){const router=new Router();register(router,d,true);return router.match('GET',path)!.route.handler(c);}
test('default off and missing provider leave route absent',()=>{
  const router=new Router();register(router,fixture().deps);register(router,null,true);assert.equal(router.match('GET',path),null);
});
test('owner summary only contains mapped category counts and scope',async()=>{
  const {deps}=fixture([row,{...row,id:'2'}]);
  const r=await get({...deps,resolve:async id=>{assert.deepEqual(id,{ownerId,sessionHash});return {scope,authority};}});
  assert.deepEqual(r,{status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,
    counts:{role_change:{warning:0,critical:1},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0});
  assert.equal(JSON.stringify(r).includes(actor),false);
});
test('no caller filters or body, no malformed bearer or other role',async()=>{
  const {deps}=fixture();let calls=0;const d={...deps,resolve:async()=>{calls++;return {scope,authority};}};
  for(const c of [ctx({query:new URLSearchParams('actor=other')}),ctx({rawBody:'{}'}),ctx({headers:{}}),
    ctx({headers:{authorization:'Bearer a, Bearer b'}}),ctx({user:{...ctx().user!,roles:['moderator']}}),ctx({user:null})])
    assert.deepEqual(await get(d,c),hidden);
  assert.equal(calls,0);
});
test('wrong identity, budget denial and revoked scope prevent audit read',async()=>{
  const f=fixture();
  assert.deepEqual(await get({...f.deps,resolve:async()=>({scope:{...scope,sessionHash:'wrong'},authority})}),hidden);
  assert.deepEqual(await get({...f.deps,consumeReadBudget:async()=>false}),hidden);
  assert.deepEqual(await get({...f.deps,stillAuthorized:async()=>false}),hidden);assert.equal(f.reads(),0);
});
test('a different closed window or policy is not substituted',async()=>{
  const f=fixture();
  for(const w of [{...window,fromMs:0,toMs:100},{...window,policy:{...window.policy,revision:'changed'}}]){
    assert.deepEqual(await get({...f.deps,resolve:async()=>({scope,authority:{...authority,selectClosedWindow:async()=>w}})}),hidden);
  }
  assert.equal(f.reads(),0);
});
test('partial evidence and final revocation suppress counts',async()=>{
  const {deps}=fixture();
  assert.deepEqual(await get({...deps,resolve:async()=>({scope,authority:{...authority,verifyEvidence:async()=> 'partial'}})}),hidden);
  let checks=0;assert.deepEqual(await get({...deps,stillAuthorized:async()=>++checks===1}),hidden);assert.equal(checks,2);
});
test('zero mapped signals is scoped, provider failure is generic',async()=>{
  const {deps}=fixture([]);const r=await get(deps);
  assert.deepEqual(r,{status:'available',coverage:'mapped_actions_only',fromMs:100,toMs:200,
    counts:{role_change:{warning:0,critical:0},financial_adjustment:{warning:0,critical:0},sensitive_settings:{warning:0,critical:0}},unattributedEvents:0});
  assert.deepEqual(await get({...deps,resolve:async()=>{throw new Error('private details');}}),hidden);
});
