import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {createFleetLeasePreferenceOwnerAuthority as create,
  type LeasePreferenceOwnerGrant} from '../src/services/fleetLeasePreferenceOwnerAuthority.ts';

const actorId='10000000-0000-4000-8000-000000000001';
const org='10000000-0000-4000-8000-000000000002';
const membership='10000000-0000-4000-8000-000000000003';
const a='10000000-0000-4000-8000-000000000004',b='10000000-0000-4000-8000-000000000005';
const caller={actorId,sessionHash:'a'.repeat(64)};
const scope={organizationId:org,authorityEpoch:'epoch-a',recipientId:actorId};
function fixture(){
  let preflight=true,orgAllowed=true,session=true,authorized=true,member=membership,owned=[a,b];
  const events:string[]=[];
  const raw:LeasePreferenceOwnerGrant={...scope,grantRevision:'grant-a',
    vehicles:[{vehicleId:b,vehicleEpoch:'v-b'},{vehicleId:a,vehicleEpoch:'v-a'}]};
  const q={query:async(sql:string,p:unknown[])=>{
    if(sql.includes('from vehicles')){
      events.push('vehicles');assert.deepEqual(p,[actorId,[a,b]]);
      assert.match(sql,/order by id for update/);return owned.map(vehicle_id=>({vehicle_id}));
    }
    if(sql.includes('from users')){events.push('account');assert.match(sql,/roles=array\['client'\]::text\[\] for update/);return [{actor_id:actorId}];}
    if(sql.includes('from sessions')){events.push('session');assert.deepEqual(p,[caller.sessionHash,actorId]);return session?[{actor_id:actorId}]:[];}
    throw Error('unexpected query');
  }} as unknown as Queryable;
  const authority=create({
    preflight:async()=>{events.push('preflight');return preflight;},
    lockOrganization:async(_q,o,c)=>{events.push('organization');assert.equal(o,org);assert.equal(c,actorId);return orgAllowed;},
    membership:async(_q,o,c,locked)=>{events.push('membership');assert.equal(o,org);assert.equal(c,actorId);assert.equal(locked,true);return member;}
  },{
    selectOrganization:async()=>{events.push('select');return org;},
    lockScope:async()=>{events.push('authority');return raw;},
    stillAuthorized:async(_q,c,g)=>{events.push('policy');assert.deepEqual(c,caller);assert.equal(Object.isFrozen(g),true);return authorized;}
  });
  return {q,authority,events,raw,lock:()=>authority.lock(q,caller),
    denyPreflight:()=>{preflight=false;},denyOrganization:()=>{orgAllowed=false;},
    expireSession:()=>{session=false;},revoke:()=>{authorized=false;},
    changeMembership:()=>{member='10000000-0000-4000-8000-000000000006';},
    loseVehicle:()=>{owned=[a];}};
}
test('canonical lock order, exact scope and independent final authorization',async()=>{
  const m=fixture();assert.deepEqual(await m.lock(),scope);
  assert.deepEqual(m.events,['preflight','select','organization','authority','vehicles','account','session','membership','vehicles','account','session','membership','policy']);
  assert.equal(await m.authority.stillCurrent(m.q,caller,scope),true);
});
test('preflight or organization denial prevents subsequent reads and locks',async()=>{
  const a=fixture();a.denyPreflight();assert.equal(await a.lock(),null);assert.deepEqual(a.events,['preflight']);
  const b=fixture();b.denyOrganization();assert.equal(await b.lock(),null);
  assert.deepEqual(b.events,['preflight','select','organization']);
});
test('invalid scope, grant revision and duplicate vehicles rejected before vehicle locks',async()=>{
  for(const change of [
    {recipientId:org},{organizationId:actorId},{authorityEpoch:''},{grantRevision:''},
    {vehicles:[{vehicleId:a,vehicleEpoch:'v-a'},{vehicleId:a,vehicleEpoch:'v-b'}]}
  ]){
    const m=fixture();Object.assign(m.raw,change);assert.equal(await m.lock(),null);
    assert.equal(m.events.includes('vehicles'),false);
  }
});
test('context is bound to the exact transaction, session and organization epoch',async()=>{
  const m=fixture();await m.lock();
  assert.equal(await m.authority.stillCurrent({...m.q},caller,scope),false);
  assert.equal(await m.authority.stillCurrent(m.q,{...caller,sessionHash:'b'.repeat(64)},scope),false);
  assert.equal(await m.authority.stillCurrent(m.q,caller,{...scope,authorityEpoch:'epoch-b'}),false);
});
test('vehicle loss, expired session, membership replacement and policy revocation deny final fence',async()=>{
  for(const fail of ['loseVehicle','expireSession','changeMembership','revoke'] as const){
    const m=fixture();assert.ok(await m.lock());m[fail]();
    assert.equal(await m.authority.stillCurrent(m.q,caller,scope),false);
  }
});
test('failed new lock discards earlier transaction context',async()=>{
  const m=fixture();assert.ok(await m.lock());m.denyPreflight();assert.equal(await m.lock(),null);
  assert.equal(await m.authority.stillCurrent(m.q,caller,scope),false);
});
test('grant data copied; policy provider cannot silently mutate retained vehicle selection',async()=>{
  const m=fixture();assert.ok(await m.lock());
  m.raw.vehicles=[];m.raw.authorityEpoch='epoch-b';
  assert.equal(await m.authority.stillCurrent(m.q,caller,scope),true);
});
