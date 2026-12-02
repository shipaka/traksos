import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Db,Queryable} from '../src/db/index.ts';
import {OrderContactDriverView,type ContactDriverViewAuthority} from '../src/services/orderContactDriverView.ts';
import type {OrderContactEvent} from '../src/services/orderContactLifecycle.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const scope={orderId:id(1),clientId:id(2),vehicleId:id(3),scopeEpoch:'g1'};
const driverId=id(4),owner={userId:scope.clientId,sessionHash:'a'.repeat(64)},driver={userId:driverId,sessionHash:'b'.repeat(64)};
const p:OrderContactEvent={order_id:scope.orderId,client_id:scope.clientId,vehicle_id:scope.vehicleId,
 scope_epoch:scope.scopeEpoch,assignment_id:id(5),request_id:id(6),contact_id:driverId,actor_id:owner.userId,
 role:'driver',action:'propose',revision:1,expires_ms:'2000',at_ms:'800'};
const a:OrderContactEvent={...p,action:'accept',revision:2,actor_id:driverId,request_id:id(7),at_ms:'900'};
const r:OrderContactEvent={...a,action:'revoke',revision:3,request_id:id(8),at_ms:'950'};
function fixture(rows:OrderContactEvent[]=[],enabled=true){
  let reads=0,proofs=0,now=1000,denyAt=0,change=false,fail=false;
  const q={async query(sql:string,params:unknown[]){
    if(sql.includes('pg_advisory_xact_lock')){assert.deepEqual(params,['order-contact:'+scope.orderId]);return [];}
    reads++;assert.deepEqual(params,[scope.orderId,301]);if(fail)throw Error('db failure');return rows;
  },async one(){return {ms:String(now)};}} as unknown as Queryable;
  const db={driver:'pg',tx:async(fn:(q:Queryable)=>Promise<unknown>)=>fn(q)} as unknown as Db;
  const authority:ContactDriverViewAuthority={async authorize(_q,actor,orderId){
    proofs++;if(proofs===denyAt||orderId!==scope.orderId||
      ![owner.userId,driverId].includes(actor.userId))return null;
    return {actorId:actor.userId,scope:{...scope,scopeEpoch:change&&proofs===2?'g2':'g1'},
      driverId,viewer:actor.userId===owner.userId?'owner':'driver'};
  }};
  return {view:new OrderContactDriverView(db,authority,enabled),reads:()=>reads,
    deny:(n:number)=>{denyAt=n;},change:()=>{change=true;},expire:()=>{now=2000;},fail:()=>{fail=true;}};
}
test('owner can propose only when slot empty; driver cannot discover empty owner controls',async()=>{
  const f=fixture();const v=await f.view.read(owner,scope.orderId);
  assert.equal(v?.state,'empty');assert.equal(v?.canPropose,true);
  assert.equal(v?.contactId,driverId);assert.equal(v?.canAccept,false);
  assert.equal(await f.view.read(driver,scope.orderId),null);
});
test('pending invitation exposes correct owner/driver controls only',async()=>{
  const f=fixture([p]);const own=await f.view.read(owner,scope.orderId),d=await f.view.read(driver,scope.orderId);
  assert.equal(own?.state,'pending');assert.equal(own?.canAccept,false);assert.equal(own?.canRevoke,true);
  assert.equal(d?.canAccept,true);assert.equal(d?.canPropose,false);assert.equal(d?.revision,1);
  assert.deepEqual(Object.keys(d!).sort(),['assignmentId','canAccept','canPropose','canRevoke','contactId','expiresAt','orderId','revision','scopeEpoch','state','viewer'].sort());
});
test('accepted or expired invitations cannot be accepted again; withdrawal remains explicit',async()=>{
  const f=fixture([p,a]);assert.equal((await f.view.read(driver,scope.orderId))?.state,'accepted');
  f.expire();const v=await f.view.read(driver,scope.orderId);
  assert.equal(v?.state,'expired');assert.equal(v?.canAccept,false);assert.equal(v?.canRevoke,true);
});
test('revoked and old epochs do not revive the invitation',async()=>{
  for(const rows of [[p,a,r],[p,a].map(e=>({...e,scope_epoch:'old'}))]){
    const f=fixture(rows);assert.equal((await f.view.read(owner,scope.orderId))?.canPropose,true);
    assert.equal(await f.view.read(driver,scope.orderId),null);
  }
});
test('foreign current contact, corrupt history or overflow denies',async()=>{
  for(const rows of [[{...p,contact_id:id(99)}],[a],Array.from({length:301},()=>p)])
    assert.equal(await fixture(rows).view.read(owner,scope.orderId),null);
});
test('initial and final permission and epoch fences',async()=>{
  for(const n of [1,2]){const f=fixture([p]);f.deny(n);assert.equal(await f.view.read(owner,scope.orderId),null);assert.equal(f.reads(),n-1);}
  const f=fixture([p]);f.change();assert.equal(await f.view.read(driver,scope.orderId),null);
});
test('disabled, unrelated actor, invalid session and database error fail closed',async()=>{
  const f=fixture([p],false);assert.equal(await f.view.read(owner,scope.orderId),null);assert.equal(f.reads(),0);
  const g=fixture([p]);assert.equal(await g.view.read({...owner,userId:id(99)},scope.orderId),null);
  assert.equal(await g.view.read({...owner,sessionHash:'bad'},scope.orderId),null);assert.equal(g.reads(),0);
  g.fail();assert.equal(await g.view.read(owner,scope.orderId),null);
});
