import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import type {Db,Queryable} from '../src/db/index.ts';
import {Router,type Ctx} from '../src/http/router.ts';
import {createFleetLeaseCalendarCapability} from '../src/services/fleetLeaseCalendarCapability.ts';
import {registerFleetLeaseCalendarCapabilityRoutes} from '../src/http/fleetLeaseCalendarCapabilityRoutes.ts';
import {registerFleetLeaseCalendarRoutes} from '../src/http/fleetLeaseCalendarRoutes.ts';
import type {LeaseCalendarAuthority} from '../src/services/fleetLeaseCalendar.ts';

const actorId='10000000-0000-4000-8000-000000000001',vehicleId='10000000-0000-4000-8000-000000000002';
const caller={actorId,sessionHash:createHash('sha256').update('test-bearer').digest('hex')};
const scope={organizationId:'org-a',authorityEpoch:'epoch-a',snapshotRevision:'rev-a'};
const capPath='/api/fleet/lease-calendar-capability',readPath='/api/fleet/lease-calendar';
function fixture(){
  let allowed=true,live=true,approved=true,now=1000,revision=scope.snapshotRevision,coverage:'complete'|'partial'='complete',budget=true,reads=0,charges=0;
  let today='2026-12-01',dayShift=false;
  const q={query:async()=>[],one:async()=>({allowed:live,today})} as unknown as Queryable;
  const db={...q,driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:LeaseCalendarAuthority={
    read:async()=>{++reads;return {scope:{...scope,snapshotRevision:revision},coverage,
      revisions:[{organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,vehicleId,
        contractId:'private-contract',kind:'leasing',revision:1,state:'confirmed',endOn:'2026-12-02'}]};},
    stillCurrent:async(_q,_c,s)=>{if(dayShift)today='2026-12-02';return approved&&s.snapshotRevision===revision;}
  };
  const options={key:Buffer.alloc(32,6),deploymentId:'test',ttlMs:3000,now:()=>now,allow:()=>allowed};
  const capability=createFleetLeaseCalendarCapability(db,authority,options),router=new Router();
  const admission={consume:async()=>{++charges;return budget;}};
  registerFleetLeaseCalendarCapabilityRoutes(router,db,{capability,allow:options.allow,budget:admission});
  registerFleetLeaseCalendarRoutes(router,db,{enabled:true,allowProductionRead:options.allow,authority,budget:admission,capability});
  function ctx(path:string,binding?:string,token='test-bearer',roles=['client']){
    return {req:{headers:{authorization:'Bearer '+token,...(binding?{'x-traksos-lease-binding':binding}:{})}},
      user:{id:actorId,owner_id:null,status:'active',roles},rawBody:'',body:{},
      query:new URLSearchParams(path===readPath?'from=2026-12-01&to=2026-12-07':'')} as unknown as Ctx;
  }
  return {db,q,authority,capability,options,router,ctx,call:(path:string,c=ctx(path))=>router.match('GET',path)!.route.handler(c),
    reads:()=>reads,charges:()=>charges,deny:()=>{allowed=false;},revoke:()=>{approved=false;},logout:()=>{live=false;},
    partial:()=>{coverage='partial';},advance:(n:number)=>{now+=n;},changeRevision:()=>{revision='rev-b';},
    denyBudget:()=>{budget=false;},rollover:()=>{dayShift=true;}};
}
const binding=(c:{sessionEpoch:string;scopeEpoch:string})=>c.sessionEpoch+'.'+c.scopeEpoch;
test('calendar capability returns only opaque exact scope/session and Moscow date',async()=>{
  const f=fixture(),proof=await f.call(capPath);
  assert.deepEqual(Object.keys(proof).sort(),['capability','actorId','sessionEpoch','scopeEpoch','today','validForMs'].sort());
  assert.equal(proof.actorId,actorId);assert.equal(proof.today,'2026-12-01');assert.equal(proof.validForMs,3000);
  assert.match(proof.scopeEpoch,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(proof),/org-a|epoch-a|rev-a|private-contract/);
  const out=await f.call(readPath,f.ctx(readPath,binding(proof)));
  assert.equal(out.status,'complete');assert.equal(out.items[0].vehicle_id,vehicleId);
  assert.equal(f.charges(),2);
});
test('missing binding and different bearer fail before reading contracts or consuming budget',async()=>{
  const f=fixture(),proof=await f.call(capPath);
  const before=f.reads(),charged=f.charges();
  await assert.rejects(f.call(readPath),{status:403});
  await assert.rejects(f.call(readPath,f.ctx(readPath,binding(proof),'other-bearer')),{status:403});
  assert.equal(f.reads(),before);assert.equal(f.charges(),charged);
});
test('changed publication cannot disclose rows under old capability',async()=>{
  const f=fixture(),proof=await f.call(capPath);f.changeRevision();
  assert.deepEqual(await f.call(readPath,f.ctx(readPath,binding(proof))),{status:'unavailable',items:[],unknown:null,truncated:false});
  const fresh=await f.call(capPath);assert.notEqual(fresh.scopeEpoch,proof.scopeEpoch);
  assert.equal((await f.call(readPath,f.ctx(readPath,binding(fresh)))).status,'complete');
});
test('driver, denied budget, incomplete evidence, revocation and day rollover deny proof',async()=>{
  const f=fixture();
  await assert.rejects(f.call(capPath,f.ctx(capPath,undefined,'test-bearer',['driver'])),{status:403});
  assert.equal(f.charges(),0);
  f.denyBudget();await assert.rejects(f.call(capPath),{status:429});assert.equal(f.reads(),0);
  for(const action of ['deny','revoke','logout','partial','rollover'] as const){
    const g=fixture();g[action]();assert.equal(await g.capability.read(caller),null);
  }
});
test('calendar binding cannot be swapped into a different session or key domain',async()=>{
  const f=fixture(),proof=(await f.capability.read(caller))!;
  const other=createFleetLeaseCalendarCapability(f.db,f.authority,{...f.options,key:Buffer.alloc(32,7)});
  assert.equal(other.bind(caller,binding(proof)),null);
  assert.equal(f.capability.bind({...caller,actorId:vehicleId},binding(proof)),null);
  const bound=f.capability.bind(caller,binding(proof))!;
  assert.equal(await bound.stillCurrent(f.q,caller,scope),true);f.revoke();
  assert.equal(await bound.stillCurrent(f.q,caller,scope),false);
});
