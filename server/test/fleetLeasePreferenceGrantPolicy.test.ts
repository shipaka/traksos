import {test} from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {createFleetLeasePreferenceGrantPolicy} from '../src/services/fleetLeasePreferenceGrantPolicy.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actorId=id(1),org=id(2),membership=id(3),a=id(4),b=id(5);
const caller={actorId,sessionHash:'a'.repeat(64)};
function fixture(){
  const row={organization_id:org,recipient_id:actorId,authority_epoch:id(6),grant_revision:id(7),
    membership_id:membership,approval_evidence_id:'approved-evidence-1',
    vehicle_manifest:[{vehicleId:b,vehicleEpoch:'v-b'},{vehicleId:a,vehicleEpoch:'v-a'}]};
  let live=true,allowed=true,authorized=true,member=membership,duplicates=false,revokeDuringVerify=false;
  const events:string[]=[];
  const q={query:async(sql:string,p:unknown[])=>{
    if(sql.startsWith('select organization_id::text from')){
      events.push('select');assert.deepEqual(p,[actorId]);assert.match(sql,/revoked_at is null/);
      return live?(duplicates?[{organization_id:org},{organization_id:id(8)}]:[{organization_id:org}]):[];
    }
    assert.match(sql,/fleet_lease_preference_grants/);assert.match(sql,/revoked_at is null/);
    assert.deepEqual(p,[actorId,org]);events.push(sql.endsWith('for update')?'lock':'read');
    return live?(duplicates?[row,row]:[row]):[];
  }} as unknown as Queryable;
  const policy=createFleetLeasePreferenceGrantPolicy({
    membership:async(_q,o,c,locked)=>{events.push('membership');assert.equal(o,org);assert.equal(c,actorId);assert.equal(locked,true);return member;}
  },{
    current:async(_q,c,approval)=>{
      events.push('verify');assert.deepEqual(c,caller);assert.equal(approval.membershipId,membership);
      assert.equal(approval.approvalEvidenceId,'approved-evidence-1');
      assert.equal(Object.isFrozen(approval),true);assert.equal(Object.isFrozen(approval.vehicles),true);
      if(revokeDuringVerify)live=false;
      return authorized;
    }
  },()=>allowed);
  return {row,q,events,policy,select:()=>policy.selectOrganization(q,caller),
    lock:()=>policy.lockScope(q,caller,org),revoke:()=>{live=false;},deny:()=>{allowed=false;},
    denyEvidence:()=>{authorized=false;},replaceMembership:()=>{member=id(9);},
    ambiguous:()=>{duplicates=true;},revokeOnVerify:()=>{revokeDuringVerify=true;}};
}
test('explicit approval selects and locks exact scope, canonicalizes complete manifest, verifies current evidence',async()=>{
  const m=fixture();assert.equal(await m.select(),org);
  const grant=await m.lock();assert.ok(grant);
  assert.deepEqual(grant.vehicles,[{vehicleId:a,vehicleEpoch:'v-a'},{vehicleId:b,vehicleEpoch:'v-b'}]);
  assert.equal(await m.policy.stillAuthorized(m.q,caller,grant),true);
  assert.deepEqual(m.events,['select','lock','read','membership','verify','read']);
});
test('absent grant, ambiguous selection or closed gate never chooses a default organization',async()=>{
  for(const action of ['revoke','ambiguous','deny'] as const){
    const m=fixture();m[action]();assert.equal(await m.select(),null);assert.equal(await m.lock(),null);
  }
});
test('duplicate/malformed vehicles and invalid grant identifiers fail closed',async()=>{
  const changes=[
    {vehicle_manifest:[{vehicleId:a,vehicleEpoch:'v1'},{vehicleId:a,vehicleEpoch:'v2'}]},
    {vehicle_manifest:[{vehicleId:a,vehicleEpoch:'v1',extra:true}]},
    {vehicle_manifest:{vehicleId:a,vehicleEpoch:'v1'}},{authority_epoch:'old'},
    {recipient_id:id(9)},{membership_id:''},{approval_evidence_id:'invalid value'}
  ];
  for(const change of changes){
    const m=fixture();Object.assign(m.row,change);assert.equal(await m.lock(),null);
  }
});
test('only exact transaction, authenticated session, grant and vehicle manifest can use the locked approval',async()=>{
  const m=fixture(),g=await m.lock();assert.ok(g);
  assert.equal(await m.policy.stillAuthorized({...m.q},caller,g),false);
  assert.equal(await m.policy.stillAuthorized(m.q,{...caller,sessionHash:'b'.repeat(64)},g),false);
  assert.equal(await m.policy.stillAuthorized(m.q,caller,{...g,vehicles:[]}),false);
  assert.equal(await m.policy.stillAuthorized(m.q,caller,{...g,grantRevision:id(8)}),false);
  assert.equal(m.events.includes('verify'),false);
});
test('revocation, replacement membership, evidence denial or gate change blocks subsequent use',async()=>{
  for(const action of ['revoke','replaceMembership','denyEvidence','deny','revokeOnVerify'] as const){
    const m=fixture(),g=await m.lock();assert.ok(g);m[action]();
    assert.equal(await m.policy.stillAuthorized(m.q,caller,g),false);
  }
});
test('changed stored vehicle epoch or approval reference cannot reuse a retained scope',async()=>{
  for(const change of [{vehicle_manifest:[{vehicleId:a,vehicleEpoch:'v-new'}]},
    {approval_evidence_id:'different-evidence'},{authority_epoch:id(10)}]){
    const m=fixture(),g=await m.lock();assert.ok(g);Object.assign(m.row,change);
    assert.equal(await m.policy.stillAuthorized(m.q,caller,g),false);
  }
});
test('a failed replacement lock clears earlier transaction binding',async()=>{
  const m=fixture(),g=await m.lock();assert.ok(g);
  m.ambiguous();assert.equal(await m.lock(),null);
  assert.equal(await m.policy.stillAuthorized(m.q,caller,g),false);
});
