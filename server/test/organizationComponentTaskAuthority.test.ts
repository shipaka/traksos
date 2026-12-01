import test from 'node:test';
import assert from 'node:assert/strict';
import {OrganizationComponentTaskAuthority,type OrganizationTaskProof} from '../src/services/organizationComponentTaskAuthority.ts';
import {FleetTechnicalOrganizationAccess} from '../src/services/fleetTechnicalOrganizationAccess.ts';
import {OrganizationComponentReminderSource} from '../src/services/organizationComponentReminderSource.ts';
import {projectComponentServiceTask} from '../src/domain/componentServiceTask.ts';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const s={organizationId:id(1),vehicleId:id(2),componentId:id(3),installationEventId:id(4),policyRevisionId:id(5)};
const owner=id(6),mechanic=id(7),member=id(8);
const actor:AuthUser={id:mechanic,roles:['driver'],status:'active',owner_id:null,name:null,phone:''};
const task=projectComponentServiceTask(s,[{kind:'opened',eventId:id(9),actorId:owner,atMs:10,plannedAtMs:null},
  {kind:'assigned',eventId:id(10),actorId:owner,atMs:20,assignee:{membershipId:member,userId:mechanic}}],100);
const gate=new FleetTechnicalOrganizationAccess({vehicle:async()=>true,organization:async()=>true,selectedOrganization:async()=>null});
const proof:OrganizationTaskProof={read:async()=>true,write:async()=>true,assignee:async()=>true,repairIds:async()=>[],repair:async()=>true};
function db(membershipId=member){
  return {one:async(sql:string)=>sql.includes('select created_by')?{created_by:owner}:
    {legacyOwnerId:owner,membershipId,vehicleScopeId:id(11)},query:async()=>[]} as unknown as Queryable;
}
test('rejoined mechanic cannot read old assignment with a different membership',async()=>{
  const acl=new OrganizationComponentTaskAuthority(gate,proof);
  await acl.read(db(),actor,s,task);
  await assert.rejects(acl.read(db(id(12)),actor,s,task),{status:403});
});
test('stale or absent current plan cannot be accepted by mechanic',async()=>{
  const acl=new OrganizationComponentTaskAuthority(gate,proof);
  assert.deepEqual((await acl.options(db(),actor,s,task,100)).allowed,[]);
  await assert.rejects(acl.mutate(db(),actor,s,task,{kind:'accepted'},100),{status:403});
});
test('background discovery cannot itself deliver a notice after owner change',async()=>{
  let called=false;
  const source=new OrganizationComponentReminderSource({lockEvidence:async()=>{called=true;return null;}},100);
  const q={query:async()=>[],one:async(sql:string)=>sql.includes('fleet_organizations')?{created_by:owner}:null} as unknown as Queryable;
  assert.equal(await source.lockCurrent(q,{...s,recipientId:mechanic},100),null);
  assert.equal(called,false);
});
