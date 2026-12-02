import { test } from 'node:test';
import assert from 'node:assert/strict';
import type { Queryable } from '../src/db/index.ts';
import { lockedConsultQuotePolicy, type ApprovedConsultTariff } from '../src/services/consultSpecialtyQuotePolicy.ts';

const owner='00000000-0000-4000-8000-000000000001';
const driver='00000000-0000-4000-8000-000000000002';
const vehicle='00000000-0000-4000-8000-000000000003';
const scope={clientId:owner,actorId:driver,vehicleId:vehicle};
const hash='a'.repeat(64);
function fixture() {
  const calls:{sql:string;p:unknown[]}[]=[];
  let users:any[]=[{id:owner,roles:['client'],owner_id:null,fleet:{},phone:'+70000000001'},{id:driver,roles:['driver'],owner_id:owner,fleet:null,phone:'+70000000002'}];
  let car:any={id:vehicle,owner_id:owner,driver_id:driver};
  let sessions=0, expireOn=Infinity, stored:unknown={consult:{price:70_000}};
  let approved=true, price=95_000, approvalReads=0;
  const q={
    async query(sql:string,p:unknown[]=[]){
      calls.push({sql,p});
      if(sql.includes('from users'))return users.filter(u=>(p[0] as string[]).includes(u.id));
      if(sql.includes('pg_advisory_xact_lock'))return [];
      throw new Error('unexpected query');
    },
    async one(sql:string,p:unknown[]=[]){
      calls.push({sql,p});
      if(sql.includes('from sessions'))return ++sessions>=expireOn?null:{ok:1};
      if(sql.includes('from vehicles'))return car;
      if(sql.includes('from settings'))return {value:stored};
      throw new Error('unexpected query');
    }
  } as unknown as Queryable;
  const resolver:ApprovedConsultTariff=async(tx,raw,specialty)=>{
    assert.equal(tx,q);assert.equal(specialty,'electric');approvalReads++;
    assert.deepEqual(raw,stored);
    return approved?{enabled:true,revision:'approved-r1',specialties:{electric:price}}:null;
  };
  return {q,calls,resolver,run:()=>lockedConsultQuotePolicy(hash,resolver)(q,scope,'electric'),
    get approvalReads(){return approvalReads;},get users(){return users;},
    removeDriver:()=>{users=users.filter(u=>u.id!==driver);},
    changeCar:(v:any)=>{car=v;},expire:(n:number)=>{expireOn=n;},
    revoke:()=>{approved=false;},changePrice:(n:number)=>{price=n;},setStored:(v:unknown)=>{stored=v;}};
}
test('exact driver scope locks identities, session, vehicle and canonical pricing before independent approval',async()=>{
  const f=fixture(), result=await f.run();
  assert.equal(result?.tariff.specialties.electric,95_000);
  assert.equal(result?.pricing.consult.price,70_000);
  assert.equal(f.approvalReads,1);
  assert.deepEqual(f.calls[0].p,[[owner,driver]]);
  assert.ok(f.calls[0].sql.includes('admin_preview_until is null'));
  assert.ok(f.calls[0].sql.includes('delete_requested_at is null'));
  assert.ok(f.calls[0].sql.includes('for share'));
  assert.deepEqual(f.calls.find(c=>c.sql.includes('pg_advisory_xact_lock'))?.p,['traksos-settings:pricing']);
  assert.ok(f.calls.filter(c=>c.sql.includes('from sessions')).every(c=>c.p[0]===hash&&c.p[1]===driver));
});
test('malformed hash rejected before querying database',async()=>{
  const f=fixture();
  assert.equal(await lockedConsultQuotePolicy('not-a-hash',f.resolver)(f.q,scope,'electric'),null);
  assert.equal(f.calls.length,0);
});
test('removed driver, changed employer or mixed staff roles fail closed',async()=>{
  for(const kind of ['removed','employer','role']){
    const f=fixture();
    if(kind==='removed')f.removeDriver();
    else if(kind==='employer')f.users[1].owner_id=null;
    else f.users[1].roles=['driver','admin'];
    assert.equal(await f.run(),null);assert.equal(f.approvalReads,0);
  }
});
test('driver requires exact assigned vehicle and owner permits consultations',async()=>{
  const f=fixture();f.changeCar({id:vehicle,owner_id:owner,driver_id:null});
  assert.equal(await f.run(),null);
  const g=fixture();g.users[0].fleet={allow:{consult:false}};
  assert.equal(await g.run(),null);
  const h=fixture();assert.equal(await lockedConsultQuotePolicy(hash,h.resolver)(h.q,{...scope,vehicleId:null},'electric'),null);
});
test('owner can request quote without vehicle under own exact scope',async()=>{
  const f=fixture();
  const result=await lockedConsultQuotePolicy(hash,f.resolver)(f.q,{clientId:owner,actorId:owner,vehicleId:null},'electric');
  assert.equal(result?.tariff.revision,'approved-r1');
  assert.equal(f.calls.some(c=>c.sql.includes('from vehicles')),false);
});
test('expired session before or during approval fails closed',async()=>{
  for(const n of [1,2]){
    const f=fixture();f.expire(n);
    assert.equal(await f.run(),null);assert.equal(f.approvalReads,n-1);
  }
});
test('missing approval, malformed pricing and out-of-range amount cannot produce a policy',async()=>{
  const f=fixture();f.revoke();assert.equal(await f.run(),null);
  const g=fixture();g.setStored({consult:null});assert.equal(await g.run(),null);
  const h=fixture();h.changePrice(2_147_483_648);assert.equal(await h.run(),null);
});
