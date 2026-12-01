import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {LeaseAppendCommand} from '../src/services/fleetLeaseContractAppend.ts';
import {createFleetLeaseOwnerWriteAuthority,type LeaseOwnerWritePolicy} from '../src/services/fleetLeaseOwnerWriteAuthority.ts';
import {leaseContractManifestDigest,leaseContractRevisionDigest} from '../src/services/fleetLeaseContractSnapshot.ts';
const actorId='00000000-0000-4000-8000-000000000001';
const vehicleId='00000000-0000-4000-8000-000000000002';
const caller={actorId,sessionHash:'a'.repeat(64)};
const scope={organizationId:'00000000-0000-4000-8000-000000000004',authorityEpoch:'e1',snapshotRevision:'s1'};
const next={...scope,snapshotRevision:'s2'};
const vehicles=[{vehicleId,vehicleEpoch:'v1'}];
const command:LeaseAppendCommand={requestId:'00000000-0000-4000-8000-000000000003',expectedRevision:0,
  row:{organizationId:'00000000-0000-4000-8000-000000000004',authorityEpoch:'e1',vehicleId,vehicleEpoch:'v1',contractId:'contract',
    kind:'leasing',revision:1,state:'confirmed',startOn:'2026-01-01',endOn:'2027-01-01',
    assetOwnerPartyId:'lessor',fleetPartyId:'fleet',documentRevisionId:'doc',maintenance:'fleet',repair:'shared'}};
function fixture(){
  const state={organization:true,membershipId:'00000000-0000-4000-8000-000000000005',active:true,session:true,owned:true,ownerId:actorId,vehicles:[...vehicles],
    coverage:'complete' as 'complete'|'partial',grantId:'write1',authorized:true,allow:true,
    lifecycle:true,approval:true,rows:[] as LeaseAppendCommand['row'][],
    publication:{snapshot_revision:'s1',generation:1,manifest_digest:leaseContractManifestDigest(scope,vehicles,[]),approval_id:'a1'}};
  const calls:string[]=[];
  const q:Queryable={
    async query<T>(sql:string,params?:unknown[]):Promise<T[]>{
      if(sql.includes('from fleet_organizations')){assert.match(sql,/for update/);calls.push('org');return (state.organization?[{organization_id:scope.organizationId}]:[]) as unknown as T[];}
      if(sql.includes('from fleet_organization_memberships')){assert.match(sql,/for share of m/);calls.push('membership');return (state.membershipId?[{membership_id:state.membershipId}]:[]) as unknown as T[];}
      if(sql.includes('from users')){assert.match(sql,/for update/);assert.match(sql,/delete_requested_at is null/);
        calls.push('user');return (state.active?[{actor_id:actorId}]:[]) as unknown as T[];}
      if(sql.includes('from sessions')){assert.match(sql,/for update/);calls.push('session');
        return (state.session?[{actor_id:actorId}]:[]) as unknown as T[];}
      if(sql.includes('from vehicles')){assert.match(sql,/order by id for update/);calls.push('vehicle');
        return (state.owned?state.vehicles.map(v=>({vehicle_id:v.vehicleId})):[]) as unknown as T[];}
      if(sql.startsWith('insert into fleet_lease_contract_publications')){
        calls.push('publish');state.publication={snapshot_revision:String(params?.[2]),generation:2,
          manifest_digest:String(params?.[3]),approval_id:String(params?.[4])};
        return [state.publication] as unknown as T[];
      }
      if(sql.includes('from fleet_lease_contract_publications')){
        calls.push('publication');return [state.publication] as unknown as T[];
      }
      if(sql.includes('from fleet_lease_contract_revisions')){
        calls.push('rows');return state.rows as unknown as T[];
      }
      throw new Error('unexpected query');
    },
    async one<T>(sql:string):Promise<T|null>{assert.match(sql,/select exists/);calls.push('preflight');return {allowed:state.active&&state.session} as T;}
  };
  const policy:LeaseOwnerWritePolicy={
    async selectOrganization(){calls.push('selectOrg');return scope.organizationId;},
    async lockScope(){calls.push('lockScope');return {ownerId:state.ownerId,scope,vehicles:state.vehicles,
      coverage:state.coverage,writeGrantId:state.grantId,nextSnapshotRevision:'s2'};},
    async allowCurrentPublication(){calls.push('allow');return state.allow;},
    async stillAuthorized(){calls.push('authorized');return state.authorized;},
    async approveLifecycle(){calls.push('lifecycle');return state.lifecycle;},
    async verifiedDocuments(_q,_c,_s,rows){calls.push('proof');return rows.map(leaseContractRevisionDigest);},
    publication:{
      async approveLocked(){calls.push('approve');return state.approval?'a2':null;},
      async stillApprovedLocked(){return state.approval;}
    }
  };
  return {state,calls,q,policy,authority:createFleetLeaseOwnerWriteAuthority(policy)};
}
test('preflights then locks organization, sorted vehicles, owner/session and membership',async()=>{
  const f=fixture();const g=await f.authority.lockAndAuthorize(f.q,caller,command);
  assert.equal(g?.nextSnapshotRevision,'s2');
  assert.deepEqual(f.calls.slice(0,8),['preflight','selectOrg','org','lockScope','vehicle','user','session','membership']);
  assert.equal(await f.authority.stillCurrent(f.q,caller,scope),true);
  assert.equal(await f.authority.approveChange(f.q,caller,scope,command),true);
  assert.deepEqual(await f.authority.verifiedDocuments(f.q,caller,scope,[command.row]),[leaseContractRevisionDigest(command.row)]);
});
test('inactive account or expired session cannot select independent grant',async()=>{
  for(const change of [{active:false},{session:false}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.authority.lockAndAuthorize(f.q,caller,command),null);
    assert.equal(f.calls.includes('lockScope'),false);
  }
});
test('incomplete foreign or stale membership and missing write grant denied',async()=>{
  for(const change of [{organization:false},{membershipId:''},{owned:false},{ownerId:vehicleId},{coverage:'partial'},{grantId:''},
    {vehicles:[{vehicleId,vehicleEpoch:'v2'}]},{vehicles:[...vehicles,...vehicles]}]){
    const f=fixture();Object.assign(f.state,change);
    assert.equal(await f.authority.lockAndAuthorize(f.q,caller,command),null);
  }
});
test('no authority across transaction objects, changed actor or changed command',async()=>{
  const f=fixture();await f.authority.lockAndAuthorize(f.q,caller,command);
  assert.equal(await f.authority.stillCurrent({...f.q},caller,scope),false);
  assert.equal(await f.authority.stillCurrent(f.q,{...caller,sessionHash:'b'.repeat(64)},scope),false);
  assert.equal(await f.authority.approveChange(f.q,caller,scope,{...command,row:{...command.row,repair:'fleet'}}),false);
});
test('new independent lifecycle approval and current write grant required',async()=>{
  const f=fixture();await f.authority.lockAndAuthorize(f.q,caller,command);
  f.state.lifecycle=false;assert.equal(await f.authority.approveChange(f.q,caller,scope,command),false);
  f.state.authorized=false;assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
  assert.deepEqual(await f.authority.verifiedDocuments(f.q,caller,scope,[command.row]),[]);
});
test('post-insert manifest and D publication must match exact successor',async()=>{
  const f=fixture();await f.authority.lockAndAuthorize(f.q,caller,command);
  f.state.rows=[command.row];
  const digest=leaseContractManifestDigest(next,vehicles,f.state.rows);
  assert.equal(await f.authority.publish(f.q,caller,scope,{...next,snapshotRevision:'other'},digest),false);
  assert.equal(await f.authority.publish(f.q,caller,scope,next,'f'.repeat(64)),false);
  assert.equal(await f.authority.publish(f.q,caller,scope,next,digest),true);
  assert.equal(await f.authority.stillCurrent(f.q,caller,next),true);
  assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
  assert.equal(await f.authority.publish(f.q,caller,scope,next,digest),false);
});
test('publication approval failure or final revocation denied',async()=>{
  const f=fixture();await f.authority.lockAndAuthorize(f.q,caller,command);
  f.state.rows=[command.row];const digest=leaseContractManifestDigest(next,vehicles,f.state.rows);
  f.state.approval=false;assert.equal(await f.authority.publish(f.q,caller,scope,next,digest),false);
  f.state.approval=true;assert.equal(await f.authority.publish(f.q,caller,scope,next,digest),true);
  f.state.session=false;assert.equal(await f.authority.stillCurrent(f.q,caller,next),false);
});
test('old manifest cannot silently change, failed new grant clears context',async()=>{
  const f=fixture();await f.authority.lockAndAuthorize(f.q,caller,command);
  f.state.rows=[command.row];assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
  f.state.active=false;assert.equal(await f.authority.lockAndAuthorize(f.q,caller,command),null);
  f.state.active=true;assert.equal(await f.authority.approveChange(f.q,caller,scope,command),false);
});

test('current membership replacement invalidates the locked context',async()=>{
  const f=fixture();assert.ok(await f.authority.lockAndAuthorize(f.q,caller,command));
  f.state.membershipId='00000000-0000-4000-8000-000000000006';
  assert.equal(await f.authority.stillCurrent(f.q,caller,scope),false);
});
test('client-supplied organization cannot override independently selected organization',async()=>{
  const f=fixture();assert.equal(await f.authority.lockAndAuthorize(f.q,caller,{...command,row:{...command.row,organizationId:vehicleId}}),null);
  assert.equal(f.calls.includes('org'),false);assert.equal(f.calls.includes('lockScope'),false);
});
