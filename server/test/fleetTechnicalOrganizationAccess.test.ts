import test from 'node:test';
import assert from 'node:assert/strict';
import type {Queryable} from '../src/db/index.ts';
import type {AuthUser} from '../src/http/router.ts';
import {FleetTechnicalOrganizationAccess,type TechnicalOrganizationEpochAuthority} from '../src/services/fleetTechnicalOrganizationAccess.ts';
import {OrganizationComponentCalendarAuthority} from '../src/services/organizationComponentRegistryAuthority.ts';
const id=(n:number)=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor:AuthUser={id:id(1),phone:'',name:null,roles:['client'],status:'active',owner_id:null};
const s={organizationId:id(2),vehicleId:id(3)},membership=id(4),scope=id(5);
const epoch:TechnicalOrganizationEpochAuthority={vehicle:async()=>true,organization:async()=>true,selectedOrganization:async()=>s.organizationId};
function db(row:unknown){
  const calls:{sql:string;args:unknown[]}[]=[];
  return {calls,q:{one:async(sql:string,args:unknown[])=>{calls.push({sql,args});return row;}} as unknown as Queryable};
}
test('owner grant uses exact current owner, membership and epoch',async()=>{
  const {q,calls}=db({legacyOwnerId:actor.id,membershipId:membership,vehicleScopeId:null});
  const g=await new FleetTechnicalOrganizationAccess(epoch).require(q,actor,s,'owner');
  assert.equal(g.actorId,actor.id);assert.equal(g.membershipId,membership);
  assert.deepEqual(calls[0].args,[actor.id,s.organizationId,s.vehicleId,'owner']);
  assert.ok(calls[0].sql.includes('v.owner_id=o.created_by'));
  assert.ok(calls[0].sql.includes('g.invalidated_at is null'));
  await assert.rejects(new FleetTechnicalOrganizationAccess({...epoch,vehicle:async()=>false}).require(q,actor,s,'owner'),{status:403});
});
test('mechanic must have specific live assignment, no owner or membership fallback',async()=>{
  const gate=new FleetTechnicalOrganizationAccess(epoch);
  const mechanic={...actor,id:id(6),roles:['driver']};
  const g=await gate.require(db({legacyOwnerId:actor.id,membershipId:membership,vehicleScopeId:scope}).q,mechanic,s,'mechanic');
  assert.equal(g.vehicleScopeId,scope);
  await assert.rejects(gate.require(db({legacyOwnerId:actor.id,membershipId:membership,vehicleScopeId:null}).q,mechanic,s,'mechanic'),{status:403});
  await assert.rejects(gate.require(db(null).q,mechanic,s,'mechanic'),{status:403});
  await assert.rejects(gate.require(db({legacyOwnerId:actor.id,membershipId:membership,vehicleScopeId:null}).q,mechanic,s,'owner'),{status:403});
});
test('no selected organization inferred from actor ID; empty cohort still needs legal grant',async()=>{
  const denied=new FleetTechnicalOrganizationAccess({...epoch,organization:async()=>false});
  assert.equal(await new OrganizationComponentCalendarAuthority(denied).verify(db({id:s.organizationId}).q,actor,s.organizationId,[],100),false);
  const noSelection=new FleetTechnicalOrganizationAccess({...epoch,selectedOrganization:async()=>null});
  assert.equal(await noSelection.selectedOwnerOrganization(db(null).q,actor),null);
});
