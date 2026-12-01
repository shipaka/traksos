import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {LeaseContractEvidence} from '../src/domain/fleetLeaseContractEvidence.ts';
import {createFleetLeaseOwnerReadAuthority,type LeaseOwnerReadPolicy} from '../src/services/fleetLeaseOwnerReadAuthority.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const vehicleId='00000000-0000-4000-8000-000000000002';
const caller={actorId,sessionHash:'a'.repeat(64)};
const scope={organizationId:'00000000-0000-4000-8000-000000000004',authorityEpoch:'e1',snapshotRevision:'s1'};
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const row:LeaseContractEvidence={organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,
  contractId:'contract',vehicleId,vehicleEpoch:'v1',kind:'leasing',revision:1,state:'confirmed',
  startOn:'2026-01-01',endOn:'2027-01-01',assetOwnerPartyId:'lessor',fleetPartyId:'fleet',
  documentRevisionId:'doc',maintenance:'fleet',repair:'shared'};
function fixture(){
  const state={membership:true,live:true,owned:true,coverage:'complete' as 'complete'|'partial',ownerId:actorId,
    vehicles:[...vehicles],rows:[row],publishedDigest:leaseContractManifestDigest(scope,vehicles,[row]),
    publishedRevision:'s1',allowed:true,proof:true};
  const calls:string[]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      assert.match(sql,/delete_requested_at is null/);assert.match(sql,/s.expires_at>clock_timestamp/);
      assert.deepEqual(params,[caller.sessionHash,actorId]);calls.push('live');
      return {allowed:state.live} as T;
    },
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      if(sql.includes('from fleet_organization_memberships')){calls.push('membership');return (state.membership?[{membership_id:'00000000-0000-4000-8000-000000000005'}]:[]) as unknown as T[];}
      if(sql.includes('from vehicles')){
        calls.push('vehicles');assert.equal(params?.[0],actorId);
        return (state.owned?state.vehicles.map(v=>({vehicle_id:v.vehicleId})):[]) as unknown as T[];
      }
      if(sql.includes('from fleet_lease_contract_publications')){
        calls.push('publication');assert.deepEqual(params,[scope.organizationId,scope.authorityEpoch]);
        return [{snapshot_revision:state.publishedRevision,generation:1,
          manifest_digest:state.publishedDigest,approval_id:'approval'}] as unknown as T[];
      }
      if(sql.includes('from fleet_lease_contract_revisions')){
        calls.push('rows');return state.rows as unknown as T[];
      }
      throw new Error('unexpected query');
    }
  };
  const policy:LeaseOwnerReadPolicy={
    async selectOwner(){calls.push('grant');return {ownerId:state.ownerId,scope,
      vehicles:state.vehicles,coverage:state.coverage};},
    async allowPublication(){calls.push('allow');return state.allowed;},
    async verifiedDocuments(_q,_caller,_scope,rows){calls.push('proof');
      return state.proof?rows.map(leaseContractRevisionDigest):[];}
  };
  return {state,calls,q,policy,authority:createFleetLeaseOwnerReadAuthority(policy)};
}
test('exact live owner, vehicle, publication and documents yield redacted calendar evidence',async()=>{
  const f=fixture();const result=await f.authority.read(f.q,caller);
  assert.deepEqual(result,{scope,coverage:'complete',revisions:[{
    organizationId:scope.organizationId,authorityEpoch:scope.authorityEpoch,contractId:'contract',
    vehicleId,kind:'leasing',revision:1,state:'confirmed',endOn:'2027-01-01'}]});
  assert.equal(f.calls.includes('proof'),true);
  assert.equal(await f.authority.stillCurrent(f.q,caller,scope),true);
});
test('inactive session denied before organization or data query',async()=>{
  const f=fixture();f.state.live=false;
  assert.equal(await f.authority.read(f.q,caller),null);assert.deepEqual(f.calls,['live']);
});
test('wrong owner or incomplete independent grant never reads contract rows',async()=>{
  for(const change of [{ownerId:vehicleId},{coverage:'partial' as const},{membership:false}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.authority.read(f.q,caller),null);assert.equal(f.calls.includes('rows'),false);
  }
});
test('foreign vehicle and duplicate vehicle epoch grant denied',async()=>{
  for(const change of [{owned:false},{vehicles:[...vehicles,...vehicles]}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.authority.read(f.q,caller),null);assert.equal(f.calls.includes('rows'),false);
  }
});
test('publication approval, matching version and independent document proof mandatory',async()=>{
  for(const change of [{allowed:false},{publishedRevision:'s2'},{proof:false}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.authority.read(f.q,caller),null);
  }
});
test('fresh scope fence rejects membership/epoch or row change even with reused version',async()=>{
  for(const change of [{membership:false},{vehicles:[{vehicleId,vehicleEpoch:'v2'}]},{rows:[{...row,endOn:'2028-01-01'}]},{allowed:false},{live:false}]){
    const f=fixture();assert.equal(await f.authority.stillCurrent(f.q,caller,scope),true);
    Object.assign(f.state,change);
    assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
  }
});
test('empty authorized manifest not confused with a missing organization',async()=>{
  const f=fixture();f.state.vehicles=[];f.state.rows=[];
  f.state.publishedDigest=leaseContractManifestDigest(scope,[],[]);
  assert.deepEqual(await f.authority.read(f.q,caller),{scope,coverage:'complete',revisions:[]});
  f.state.allowed=false;assert.equal(await f.authority.read(f.q,caller),null);
});
test('policy or database error denies and final scope cannot be caller selected',async()=>{
  const f=fixture();
  assert.equal(await f.authority.stillCurrent(f.q,caller,{...scope,organizationId:'foreign'}),false);
  const a=createFleetLeaseOwnerReadAuthority({...f.policy,async selectOwner(){throw new Error('unavailable');}});
  assert.equal(await a.read(f.q,caller),null);
  assert.equal(await a.stillCurrent(f.q,caller,scope),false);
});
