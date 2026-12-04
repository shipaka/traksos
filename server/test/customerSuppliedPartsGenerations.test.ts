import assert from 'node:assert/strict';
import test from 'node:test';
import type {Queryable} from '../src/db/index.ts';
import {PgCustomerPartsGenerations,customerPartsEpoch} from '../src/services/customerSuppliedPartsGenerations.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const binding={orderId:id(1),clientId:id(2),vehicleId:id(3)},masterId=id(4),driverId=id(5);
function fixture(){
  const o={id:binding.orderId,client_id:binding.clientId,created_by:driverId,vehicle_id:binding.vehicleId,
    performer_id:masterId,service:'diag',status:'working',garage_trailer_id:null as string|null,
    trailer_snapshot:null as unknown,scope_nonce:id(10),assignment_nonce:id(11)};
  const owner={id:binding.clientId,roles:['client'],owner_id:null as string|null,nonce:id(12)};
  const driver={id:driverId,roles:['driver'],owner_id:binding.clientId as string|null,nonce:id(13)};
  const master={id:masterId,roles:['master'],owner_id:null as string|null,nonce:id(14)};
  const vehicle={id:binding.vehicleId,owner_id:binding.clientId,driver_id:driverId as string|null,trailer_plate:null as string|null,nonce:id(15)};
  const profile={user_id:masterId,kind:'master',verification:'approved',nonce:id(16)};
  const denied=new Set<string>(),calls:string[]=[];
  const q={async one(sql:string,params:unknown[]){
    assert.match(sql,/for share/i);calls.push(sql);
    const key=params[0] as string;
    if(sql.includes('from orders'))return o;
    if(sql.includes('from vehicles'))return vehicle;
    if(sql.includes('from performer_profiles'))return profile;
    if(sql.includes('from users'))return denied.has(key)?null:[owner,driver,master].find(u=>u.id===key)??null;
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const g=new PgCustomerPartsGenerations();
  return {o,owner,driver,master,vehicle,profile,denied,calls,read:()=>g.current(q,binding,masterId),
    readUnassigned:()=>g.current(q,binding,null)};
}
test('domain-separated deterministic UUID fences from durable nonces',()=>{
  const vals=[id(1),id(2),null];
  const a=customerPartsEpoch('scope',vals);
  assert.match(a,/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  assert.equal(a,customerPartsEpoch('scope',vals));
  assert.notEqual(a,customerPartsEpoch('assignment',vals));
  assert.notEqual(a,customerPartsEpoch('scope',[id(1),id(3),null]));
  assert.throws(()=>customerPartsEpoch('scope',['invalid']));
});
test('assignment-only rotation retains client list scope but invalidates master decisions',async()=>{
  const f=fixture(),a=(await f.read())!;
  assert.ok(a.assignment);
  f.o.assignment_nonce=id(20);
  const b=(await f.read())!;
  assert.equal(a.scopeEpoch,b.scopeEpoch);
  assert.notEqual(a.assignment?.epoch,b.assignment?.epoch);
  f.o.assignment_nonce=id(21);
  const c=(await f.read())!;
  assert.notEqual(a.assignment?.epoch,c.assignment?.epoch);
  assert.equal(a.scopeEpoch,c.scopeEpoch);
});
test('scope, owner, creator or vehicle generation changes invalidate both fences',async()=>{
  const f=fixture();
  const a=(await f.read())!;
  for(const [row,key,n] of [[f.o,'scope_nonce',21],[f.owner,'nonce',22],[f.driver,'nonce',23],[f.vehicle,'nonce',24]] as const){
    const previous=(await f.read())!;
    (row as unknown as Record<string,unknown>)[key]=id(n);
    const next=(await f.read())!;
    assert.notEqual(previous.scopeEpoch,next.scopeEpoch);
    assert.notEqual(previous.assignment?.epoch,next.assignment?.epoch);
  }
  assert.notEqual(a.scopeEpoch,(await f.read())!.scopeEpoch);
});
test('performer account or profile rotation invalidates review without changing list scope',async()=>{
  const f=fixture(),a=(await f.read())!;
  f.master.nonce=id(20);const b=(await f.read())!;
  f.profile.nonce=id(21);const c=(await f.read())!;
  assert.equal(a.scopeEpoch,c.scopeEpoch);
  assert.notEqual(a.assignment?.epoch,b.assignment?.epoch);
  assert.notEqual(b.assignment?.epoch,c.assignment?.epoch);
});
test('former driver, blocked account, unverified performer and foreign vehicle fail closed',async()=>{
  const f=fixture();
  f.vehicle.driver_id=null;assert.equal(await f.read(),null);
  f.vehicle.driver_id=driverId;f.denied.add(driverId);assert.equal(await f.read(),null);
  f.denied.clear();f.profile.verification='pending';assert.equal(await f.read(),null);
  f.profile.verification='approved';f.vehicle.owner_id=id(99);assert.equal(await f.read(),null);
});
test('closed, trailer, legacy trailer plate, inconsistent and unsupported orders denied',async()=>{
  const f=fixture();
  f.o.status='completed';assert.equal(await f.read(),null);
  f.o.status='working';f.o.garage_trailer_id=id(99);assert.equal(await f.read(),null);
  f.o.garage_trailer_id=null;f.o.trailer_snapshot={};assert.equal(await f.read(),null);
  f.o.trailer_snapshot=null;f.vehicle.trailer_plate='ABC';assert.equal(await f.read(),null);
  f.vehicle.trailer_plate=null;f.o.service='tow';assert.equal(await f.read(),null);
  f.o.service='diag';f.o.performer_id=id(99);assert.equal(await f.read(),null);
});
test('searching order with no performer has scope but no review assignment',async()=>{
  const f=fixture(),a=(await f.read())!;
  f.o.performer_id=null as unknown as string;f.o.status='searching';f.o.assignment_nonce=id(30);
  const b=await f.readUnassigned();
  assert.equal(b?.scopeEpoch,a.scopeEpoch);
  assert.equal(b?.assignment,null);
  assert.equal(await f.read(),null);
});
test('malformed missing nonce and wrong master role are denied',async()=>{
  const f=fixture();
  f.master.roles=['master','service'];assert.equal(await f.read(),null);
  f.master.roles=['master'];f.profile.nonce='bad';assert.equal(await f.read(),null);
  f.profile.nonce=id(16);f.o.scope_nonce='bad';assert.equal(await f.read(),null);
});
