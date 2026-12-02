import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import {fleetLeaseRootOwnerPreflight,lockFleetLeaseOrganization,fleetLeaseOwnerMembership} from '../src/services/fleetLeaseOrganizationBoundary.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const organizationId='00000000-0000-4000-8000-000000000002';
const membershipId='00000000-0000-4000-8000-000000000003';
const caller={actorId,sessionHash:'a'.repeat(64)};
function fixture(){
  const state={allowed:true,organizations:[{organization_id:organizationId}],members:[{membership_id:membershipId}]};
  const calls:string[]=[];
  const q:Queryable={
    async one<T>(sql:string,params?:unknown[]):Promise<T|null>{
      calls.push(sql);assert.deepEqual(params,[caller.sessionHash,actorId]);return {allowed:state.allowed} as T;
    },
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      calls.push(sql);assert.deepEqual(params,[organizationId,actorId]);
      return (sql.includes('from fleet_organization_memberships')?state.members:state.organizations) as unknown as T[];
    }
  };return {state,calls,q};
}
test('preflight checks strict root role, deletion and expiry without acquiring locks',async()=>{
  const f=fixture();assert.equal(await fleetLeaseRootOwnerPreflight(f.q,caller),true);
  assert.match(f.calls[0]!,/u.roles=array\['client'\]/);
  assert.match(f.calls[0]!,/delete_requested_at is null/);assert.match(f.calls[0]!,/expires_at>clock_timestamp/);
  assert.doesNotMatch(f.calls[0]!,/for update|for share/);
  f.state.allowed=false;assert.equal(await fleetLeaseRootOwnerPreflight(f.q,caller),false);
});
test('malformed caller or organization cannot reach database',async()=>{
  const f=fixture();assert.equal(await fleetLeaseRootOwnerPreflight(f.q,{...caller,sessionHash:'bad'}),false);
  assert.equal(await lockFleetLeaseOrganization(f.q,'legacy',actorId),false);
  assert.equal(await fleetLeaseOwnerMembership(f.q,'legacy',actorId,false),null);
  assert.deepEqual(f.calls,[]);
});
test('organization lock requires exact creator and exact returned organization',async()=>{
  const f=fixture();assert.equal(await lockFleetLeaseOrganization(f.q,organizationId,actorId),true);
  assert.match(f.calls[0]!,/created_by=\$2::uuid for update/);
  f.state.organizations=[];assert.equal(await lockFleetLeaseOrganization(f.q,organizationId,actorId),false);
  f.state.organizations=[{organization_id:actorId}];assert.equal(await lockFleetLeaseOrganization(f.q,organizationId,actorId),false);
});
test('only active owner membership returned; read and write differ in locking',async()=>{
  const f=fixture();assert.equal(await fleetLeaseOwnerMembership(f.q,organizationId,actorId,false),membershipId);
  assert.match(f.calls[0]!,/member_role='owner' and m.ended_at is null/);assert.doesNotMatch(f.calls[0]!,/for share/);
  assert.equal(await fleetLeaseOwnerMembership(f.q,organizationId,actorId,true),membershipId);
  assert.match(f.calls[1]!,/for share of m/);
});
test('missing, duplicate or malformed membership denied',async()=>{
  const f=fixture();for(const members of [[],[{membership_id:'bad'}],[{membership_id:membershipId},{membership_id:membershipId}]]){
    f.state.members=members;assert.equal(await fleetLeaseOwnerMembership(f.q,organizationId,actorId,true),null);
  }
});
