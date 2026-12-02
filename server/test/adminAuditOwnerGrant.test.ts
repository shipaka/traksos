import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {Router,type Ctx} from '../src/http/router.ts';
import type {Db,Queryable} from '../src/db/index.ts';
import type {OwnerScope} from '../src/http/adminAuditSignalRoutes.ts';
import {issueAdminAuditOwnerGrant as issue,verifyAdminAuditOwnerGrant as verify,ADMIN_AUDIT_GRANT_TTL_MS as ttl} from '../src/services/adminAuditOwnerGrant.ts';
import {registerAdminAuditOwnerGrantRoutes as register,AUDIT_OWNER_GRANT_PATH as grantPath,AUDIT_OWNER_BOUND_READ_PATH as readPath,type AdminAuditOwnerGrantDeps} from '../src/http/adminAuditOwnerGrantRoutes.ts';
const key=Buffer.alloc(32,7),ownerId='00000000-0000-4000-8000-000000000001';
const scope:OwnerScope={ownerId,sessionHash:createHash('sha256').update('synthetic-token').digest('hex'),authorityEpoch:'epoch',policyRevision:'test',fromMs:100,toMs:200};
const hidden={status:'not_available'};
test('proof is opaque, scoped and exact expiry is rejected',()=>{
  const p=issue(key,scope,200)!;assert.ok(p);assert.ok(!p.includes(scope.sessionHash));
  assert.equal(verify(key,scope,p,200),true);assert.equal(verify(key,scope,p,200+ttl-1),true);
  assert.equal(verify(key,scope,p,200+ttl),false);assert.equal(verify(key,scope,p,199),false);
  assert.equal(issue(key,scope,199),null);
  for(const s of [{...scope,ownerId:'another'},{...scope,sessionHash:'different'},{...scope,authorityEpoch:'new'},{...scope,policyRevision:'new'},{...scope,fromMs:0,toMs:100}])
    assert.equal(verify(key,s,p,200),false);
  assert.equal(verify(Buffer.alloc(32,8),scope,p,200),false);
  assert.equal(verify(key,scope,p.slice(0,-1),200),false);
  assert.equal(verify(key,scope,p+'x',200),false);
});
const ctx=(overrides:Partial<Ctx>={}):Ctx=>({req:{} as Ctx['req'],params:{},query:new URLSearchParams(),body:undefined,
  user:{id:ownerId,phone:'',name:null,roles:['admin'],status:'active',owner_id:null},ip:'127.0.0.1',rawBody:'',
  headers:{authorization:'Bearer synthetic-token'},...overrides});
function fixture(){
  let now=200,readCalls=0,issueBudget=0,readBudget=0;
  let liveScope={...scope};
  const q:Queryable={async query<T>(sql:string):Promise<T[]>{if(sql.includes('from audit_log'))readCalls++;return [];},
    async one<T>():Promise<T|null>{return {now_ms:'200'} as T;}};
  const db:Db={...q,driver:'pg',tx:async fn=>fn(q),exec:async()=>{},close:async()=>{}};
  const deps:AdminAuditOwnerGrantDeps={db,grantKey:key,nowMs:()=>now,consumeGrantBudget:async()=>{issueBudget++;return true;},
    consumeReadBudget:async()=>{readBudget++;return true;},stillAuthorized:async()=>true,resolve:async()=>({scope:liveScope,authority:{
      authorize:async()=>true,selectClosedWindow:async()=>({fromMs:100,toMs:200,policy:{revision:'test',windowMs:100,thresholds:{
        role_change:{warning:1,critical:2},financial_adjustment:{warning:1,critical:2},sensitive_settings:{warning:1,critical:2}}}}),
      verifyEvidence:async()=> 'complete'}})};
  const router=new Router();register(router,deps,true);
  const grant=(c=ctx())=>router.match('GET',grantPath)!.route.handler(c);
  const read=(proof:unknown,c:Partial<Ctx>={})=>router.match('POST',readPath)!.route.handler(ctx({body:{proof},rawBody:JSON.stringify({proof}),...c}));
  const availableGrant=async()=>{const value=await grant();
    assert.ok(value&&typeof value==='object'&&'status' in value&&value.status==='available'&&
      'ttlMs' in value&&typeof value.ttlMs==='number'&&'proof' in value&&typeof value.proof==='string');
    // Return the narrowed primitives explicitly; route handlers intentionally return unknown.
    const proof=value.proof,ttlMs=value.ttlMs;
    if(typeof proof!=='string'||typeof ttlMs!=='number')throw Error('invalid grant reply');
    return {status:value.status,proof,ttlMs};
  };
  return {deps,grant,availableGrant,read,setNow:(n:number)=>{now=n;},setScope:(s:OwnerScope)=>{liveScope=s;},counts:()=>[issueBudget,readBudget,readCalls]};
}
test('pair disabled by default and invalid key never registers',()=>{
  const f=fixture(),r=new Router();register(r,f.deps);register(r,{...f.deps,grantKey:Buffer.alloc(1)},true);
  assert.equal(r.match('GET',grantPath),null);assert.equal(r.match('POST',readPath),null);
});
test('successful grant reads exact mapped summary with separate budgets',async()=>{
  const f=fixture(),g=await f.availableGrant();assert.equal(g.status,'available');assert.equal(g.ttlMs,ttl);
  assert.deepEqual(f.counts(),[1,0,0]);const a=await f.read(g.proof);
  assert.ok(a&&typeof a==='object'&&'status' in a);assert.equal(a.status,'available');assert.deepEqual(f.counts(),[1,1,1]);
  assert.equal(JSON.stringify(a).includes(g.proof),false);
});
test('invalid proof or changed authority does not consume read budget or query audit',async()=>{
  const f=fixture(),g=await f.availableGrant();assert.deepEqual(await f.read('wrong'),hidden);
  f.setScope({...scope,authorityEpoch:'new'});assert.deepEqual(await f.read(g.proof),hidden);
  assert.deepEqual(f.counts(),[1,0,0]);
});
test('expired proof and extra caller filters are denied',async()=>{
  const f=fixture(),g=await f.availableGrant();
  assert.deepEqual(await f.read(g.proof,{body:{proof:g.proof,actor:'any'}}),hidden);
  assert.deepEqual(await f.read(g.proof,{query:new URLSearchParams('actor=any')}),hidden);
  f.setNow(200+ttl);assert.deepEqual(await f.read(g.proof),hidden);
  assert.deepEqual(f.counts(),[1,0,0]);
});
test('unverified owner and issue budget denial expose no grant',async()=>{
  const f=fixture();f.deps.stillAuthorized=async()=>false;assert.deepEqual(await f.grant(),hidden);
  f.deps.stillAuthorized=async()=>true;f.deps.consumeGrantBudget=async()=>false;assert.deepEqual(await f.grant(),hidden);
  assert.deepEqual(await f.grant(ctx({headers:{}})),hidden);
});
test('expiry after audit read suppresses result',async()=>{
  const f=fixture(),g=await f.availableGrant();let checks=0;
  f.deps.stillAuthorized=async()=>{if(++checks===2)f.setNow(200+ttl);return true;};
  assert.deepEqual(await f.read(g.proof),hidden);assert.deepEqual(f.counts(),[1,1,1]);
});
