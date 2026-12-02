import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {createFleetLeasePreferenceCapability as create} from '../src/services/fleetLeasePreferenceCapability.ts';
import {registerFleetLeasePreferenceCapabilityRoutes as register} from '../src/http/fleetLeasePreferenceCapabilityRoutes.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const caller={actorId,sessionHash:createHash('sha256').update('test-bearer').digest('hex')};
const scope={organizationId:'org-a',authorityEpoch:'epoch-a',recipientId:actorId};
const path='/api/fleet/lease-reminder-capability';
function fixture(){
  let now=1000,allowed=true,current={...scope},live=true,authorized=true,budget=true,delay=0;
  let locks=0,reservations=0;
  const one=async()=>({allowed:live,today:'2026-12-02'});
  const db={driver:'pg',one,tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn({
    query:async(sql:string)=>{assert.match(sql,/set local/);return [];}
  } as unknown as Queryable)} as unknown as Db;
  const authority={lock:async()=>{++locks;return {...current};},
    stillCurrent:async()=>{now+=delay;return authorized;}};
  const options={key:Buffer.alloc(32,7),deploymentId:'test',ttlMs:3000,now:()=>now,allow:()=>allowed};
  const capability=create(db,authority,options),router=new Router();
  const routeOptions={enabled:true,allowProduction:()=>allowed,capability,budget:{consume:async(id:string,op:string)=>{
    assert.equal(id,actorId);assert.equal(op,'lease-preference-read');++reservations;return budget;
  }}};
  const ctx=()=>({req:{headers:{authorization:'Bearer test-bearer'}},
    user:{id:actorId,status:'active',owner_id:null,roles:['client']},
    query:new URLSearchParams(),rawBody:'',body:{}} as unknown as Ctx);
  return {db,authority,options,capability,router,ctx,mount:()=>register(router,db,routeOptions),
    get:(c=ctx())=>router.match('GET',path)!.route.handler(c),
    counts:()=>[locks,reservations],disable:()=>{allowed=false;},expire:()=>{live=false;},
    revoke:()=>{authorized=false;},limit:()=>{budget=false;},delay:(n:number)=>{delay=n;},
    changeScope:()=>{current={...current,authorityEpoch:'epoch-b'};}};
}
test('exact canonical authority yields minimal scoped presentation capability',async()=>{
  const m=fixture(),v=await m.capability.read(caller);assert.ok(v);
  assert.deepEqual(Object.keys(v).sort(),['actorId','canEdit','capability','scopeEpoch','sessionEpoch','validForMs']);
  assert.equal(v.validForMs,3000);assert.equal(v.canEdit,true);
  assert.match(v.sessionEpoch,/^[a-f0-9]{64}$/);assert.match(v.scopeEpoch,/^[a-f0-9]{64}$/);
  assert.doesNotMatch(JSON.stringify(v),/org-a|epoch-a|test-bearer/);
  assert.ok(!JSON.stringify(v).includes(caller.sessionHash));
  assert.equal(m.capability.matches(caller,scope,v),true);
});
test('session, scope and deployment pseudonyms cannot be substituted',async()=>{
  const m=fixture(),v=await m.capability.read(caller);assert.ok(v);
  assert.equal(m.capability.matches({...caller,sessionHash:'b'.repeat(64)},scope,v),false);
  assert.equal(m.capability.matches(caller,{...scope,authorityEpoch:'epoch-b'},v),false);
  assert.equal(m.capability.matches(caller,{...scope,organizationId:'org-b'},v),false);
  assert.equal(create(m.db,m.authority,{...m.options,deploymentId:'other'}).matches(caller,scope,v),false);
  m.changeScope();const next=await m.capability.read(caller);assert.ok(next);
  assert.equal(next.sessionEpoch,v.sessionEpoch);assert.notEqual(next.scopeEpoch,v.scopeEpoch);
});
test('freshness budget includes canonical transaction duration and fails on clock rollback',async()=>{
  const m=fixture();m.delay(1200);assert.equal((await m.capability.read(caller))?.validForMs,1800);
  m.delay(3000);assert.equal(await m.capability.read(caller),null);
  m.delay(-1);assert.equal(await m.capability.read(caller),null);
});
test('gate, authority revocation and expired live session deny capability',async()=>{
  for(const deny of ['disable','expire','revoke'] as const){
    const m=fixture();m[deny]();assert.equal(await m.capability.read(caller),null);
  }
});
test('route is default off and authenticates before quota or authority',async()=>{
  const m=fixture();register(m.router,m.db);assert.equal(m.router.match('GET',path),null);
  m.mount();const wrong=m.ctx();wrong.user!.roles=['client','admin'];
  await assert.rejects(m.get(wrong),{status:403});
  const injected=m.ctx();injected.query.set('organizationId','org-b');
  await assert.rejects(m.get(injected),{status:400});assert.deepEqual(m.counts(),[0,0]);
  assert.equal((await m.get()).actorId,actorId);assert.deepEqual(m.counts(),[1,1]);
});
test('budget denial does not reach canonical authority',async()=>{
  const m=fixture();m.mount();m.limit();
  await assert.rejects(m.get(),{status:429});assert.deepEqual(m.counts(),[0,1]);
});
test('invalid configuration and earlier route collisions fail closed',()=>{
  const m=fixture();assert.throws(()=>create(m.db,m.authority,{...m.options,key:Buffer.alloc(8)}));
  assert.throws(()=>create(m.db,m.authority,{...m.options,ttlMs:30_001}));
  m.router.get('/api/fleet/:resource',true,()=>null);
  assert.throws(m.mount,/collision/);
});
