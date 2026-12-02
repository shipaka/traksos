import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { createOrderContactDriverAuthority, type ContactEpochAuthority } from '../src/services/orderContactDriverAuthority.ts';
import type { OrderContactCommand } from '../src/services/orderContactLifecycle.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),clientId=id(2),vehicleId=id(3),driverId=id(4);
const owner={userId:clientId,sessionHash:'a'.repeat(64)};
const driver={userId:driverId,sessionHash:'b'.repeat(64)};
const base={orderId,scopeEpoch:'g1',assignmentId:id(5),contactId:driverId,role:'driver' as const};
const propose={...base,action:'propose' as const,expectedRevision:0 as const,requestId:id(6),expiresAt:2000};
const accept={...base,action:'accept' as const,expectedRevision:1 as const,requestId:id(7)};
const revoke={...base,action:'revoke' as const,expectedRevision:2 as const,requestId:id(8)};
function fixture(){
  const o={order_id:orderId,client_id:clientId,vehicle_id:vehicleId,driver_id:driverId as string|null,status:'accepted',service:'diag',owner_roles:['client'],owner_parent:null};
  let generation='g1',epochAvailable=true,wrongEpochScope=false,driverParent:string|null=clientId,sessionValid=true,dropFinal=false,sessions=0,driverActive=true;
  const q={async one(sql:string,p:unknown[]){
    assert.match(sql,/for share/);
    if(sql.includes('from orders o'))return p[0]===orderId?o:null;
    if(sql.includes('join sessions')){
      sessions++;
      assert.match(sql,/expires_at>clock_timestamp/);
      if(!sessionValid||(dropFinal&&sessions===2))return null;
      if(p[0]===clientId&&p[1]===owner.sessionHash)return {roles:['client'],owner_id:null};
      if(p[0]===driverId&&p[1]===driver.sessionHash)return {roles:['driver'],owner_id:driverParent};
      return null;
    }
    if(sql.includes('from users'))return driverActive&&p[0]===driverId?{roles:['driver'],owner_id:driverParent}:null;
    throw Error('unexpected query '+sql);
  }} as unknown as Queryable;
  const epochs:ContactEpochAuthority={async current(_q,locked){
    return epochAvailable?{...locked,vehicleId:wrongEpochScope?id(99):locked.vehicleId,scopeEpoch:generation}:null;
  }};
  return {q,o,...createOrderContactDriverAuthority(epochs),setGeneration:(v:string)=>{generation=v;},
    disableEpoch:()=>{epochAvailable=false;},wrongEpoch:()=>{wrongEpochScope=true;},
    dropDriver:()=>{driverParent=null;},disableDriver:()=>{driverActive=false;},
    disableSession:()=>{sessionValid=false;},dropFinal:()=>{dropFinal=true;}};
}
test('owner proposes for currently assigned driver and driver explicitly accepts',async()=>{
  const f=fixture();
  assert.equal((await f.lifecycle.authorize(f.q,owner,propose))?.allowed,true);
  assert.equal((await f.lifecycle.authorize(f.q,driver,accept))?.allowed,true);
  assert.equal(await f.lifecycle.authorize(f.q,driver,propose),null);
  assert.equal(await f.lifecycle.authorize(f.q,owner,accept),null);
});
test('only exact current assigned driver may be proposed',async()=>{
  const f=fixture();
  assert.equal(await f.lifecycle.authorize(f.q,owner,{...propose,contactId:id(99)}),null);
  f.dropDriver();
  assert.equal(await f.lifecycle.authorize(f.q,driver,accept),null);
  assert.equal(await f.lifecycle.authorize(f.q,owner,propose),null);
});
test('either may withdraw in same epoch even when driver eligibility is lost',async()=>{
  const f=fixture();f.dropDriver();f.o.status='completed';
  assert.equal((await f.lifecycle.authorize(f.q,driver,revoke))?.allowed,true);
  assert.equal((await f.lifecycle.authorize(f.q,owner,revoke))?.allowed,true);
  f.setGeneration('g2');
  assert.equal(await f.lifecycle.authorize(f.q,driver,revoke),null);
});
test('only owner can resolve arrival for active roadside order',async()=>{
  const f=fixture();
  const proof=await f.read.authorize(f.q,owner,orderId,'arrival',1000);
  assert.deepEqual(proof?.authority.eligible,[{contactId:driverId,role:'driver'}]);
  assert.equal(proof?.authority.checkedAt,1000);
  assert.equal(await f.read.authorize(f.q,driver,orderId,'arrival',1000),null);
  assert.equal(await f.read.authorize(f.q,owner,orderId,'technical',1000),null);
  f.o.status='arrived';
  assert.equal(await f.read.authorize(f.q,owner,orderId,'arrival',1000),null);
});
test('unsupported purpose/role, staff and consultation fail closed',async()=>{
  const f=fixture();
  for(const role of ['mechanic','payer'] as const)
    assert.equal(await f.lifecycle.authorize(f.q,owner,{...propose,role} as OrderContactCommand),null);
  f.o.owner_roles=['client','admin'];
  assert.equal(await f.lifecycle.authorize(f.q,owner,propose),null);
  f.o.owner_roles=['client'];f.o.service='consult';
  assert.equal(await f.lifecycle.authorize(f.q,owner,propose),null);
});
test('missing, foreign, or changed canonical epoch cannot authorize',async()=>{
  for(const change of ['disableEpoch','wrongEpoch'] as const){
    const f=fixture();f[change]();
    assert.equal(await f.read.authorize(f.q,owner,orderId,'arrival',1000),null);
  }
  const f=fixture();f.setGeneration('g2');
  assert.equal(await f.lifecycle.authorize(f.q,owner,propose),null);
});
test('revoked or expiring session, inactive driver and invalid actor deny',async()=>{
  const f=fixture();f.dropFinal();
  assert.equal(await f.read.authorize(f.q,owner,orderId,'arrival',1000),null);
  const g=fixture();g.disableSession();
  assert.equal(await g.lifecycle.authorize(g.q,owner,propose),null);
  const h=fixture();h.disableDriver();
  assert.equal(await h.read.authorize(h.q,owner,orderId,'arrival',1000),null);
  assert.equal(await h.lifecycle.authorize(h.q,{...owner,sessionHash:'bad'},propose),null);
});

test('view authority admits exact current owner and driver independently of write or delivery authority',async()=>{
  const f=fixture();
  assert.equal((await f.view.authorize(f.q,owner,orderId))?.viewer,'owner');
  assert.equal((await f.view.authorize(f.q,driver,orderId))?.viewer,'driver');
  assert.equal(await f.view.authorize(f.q,{...driver,userId:id(99)},orderId),null);
  assert.equal(await f.view.authorize(f.q,driver,id(99)),null);
});
test('view authority denies reassigned driver, inactive arrival, unavailable epoch and final session expiry',async()=>{
  const f=fixture();f.o.driver_id=id(99);
  assert.equal(await f.view.authorize(f.q,driver,orderId),null);
  const g=fixture();g.o.status='completed';
  assert.equal(await g.view.authorize(g.q,owner,orderId),null);
  const h=fixture();h.disableEpoch();
  assert.equal(await h.view.authorize(h.q,owner,orderId),null);
  const j=fixture();j.dropFinal();
  assert.equal(await j.view.authorize(j.q,driver,orderId),null);
  const k=fixture();k.dropDriver();
  assert.equal(await k.view.authorize(k.q,driver,orderId),null);
});
