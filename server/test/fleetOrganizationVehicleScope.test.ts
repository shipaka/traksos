import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';
import { FleetOrganizationInvitations } from '../src/services/fleetOrganizationInvitations.ts';
import { FleetOrganizationMemberships } from '../src/services/fleetOrganizationMemberships.ts';
import { FleetOrganizationVehicleScope } from '../src/services/fleetOrganizationVehicleScope.ts';

test('mechanic receives only explicitly granted technical vehicle data and loses access on departure',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996663901'),b=await t.login('+79996663902');
    const m=await t.login('+79996663903','driver'), stranger=await t.login('+79996663904','driver');
    const org=async(actor:string)=>{
      const id=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[actor]))!.id;
      await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[id,actor]);
      return id;
    };
    const oa=await org(a.id),ob=await org(b.id);
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2020,plate:'А391АА178'},a.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},a.token));
    const foreign=ok(await t.api('POST','/api/vehicles',{brand:'Scania',model:'R'},b.token));
    const invites=new FleetOrganizationInvitations(t.db), memberships=new FleetOrganizationMemberships(t.db), scopes=new FleetOrganizationVehicleScope(t.db);
    const i=await invites.create(a.id,oa,m.id,'mechanic',3600);
    const {membershipId}=await invites.accept(m.id,i.id);
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,v.id));
    await assert.rejects(scopes.grant(b.id,oa,membershipId,v.id));
    await assert.rejects(scopes.grant(a.id,oa,membershipId,foreign.id));
    const grants=await Promise.all([scopes.grant(a.id,oa,membershipId,v.id),scopes.grant(a.id,oa,membershipId,v.id)]);
    assert.equal(grants[0].scopeId,grants[1].scopeId);
    assert.equal(grants.filter(x=>x.replayed).length,1);
    assert.deepEqual(await scopes.readTechnicalVehicle(m.id,oa,v.id),{id:v.id,brand:'DAF',model:'XF',year:2020});
    await assert.rejects(scopes.readTechnicalVehicle(stranger.id,oa,v.id));
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,other.id));
    await assert.rejects(scopes.readTechnicalVehicle(m.id,ob,v.id));
    await assert.rejects(scopes.revoke(b.id,oa,grants[0].scopeId));
    await scopes.revoke(a.id,oa,grants[0].scopeId);
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,v.id));
    const next=await scopes.grant(a.id,oa,membershipId,v.id);
    assert.notEqual(next.scopeId,grants[0].scopeId);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,v.id));
    const invalid=await t.db.one<{invalidated_at:Date|null;revoked_at:Date|null;revoked_by:string|null}>(
      'select invalidated_at,revoked_at,revoked_by from fleet_organization_vehicle_scopes where id=$1',[next.scopeId]);
    assert.ok(invalid?.invalidated_at);
    assert.equal(invalid.revoked_at,null);
    assert.equal(invalid.revoked_by,null);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,a.id]);
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,v.id),'return to former owner must not revive old permission');
    assert.deepEqual(await scopes.revoke(a.id,oa,next.scopeId),{revoked:false,invalidated:true});
    const fresh=await scopes.grant(a.id,oa,membershipId,v.id);
    assert.notEqual(fresh.scopeId,next.scopeId);
    await t.db.query('update vehicles set owner_id=owner_id where id=$1',[v.id]);
    assert.equal((await scopes.readTechnicalVehicle(m.id,oa,v.id)).id,v.id,'unchanged owner must not revoke fresh permission');
    await memberships.end(a.id,oa,membershipId,'departure');
    assert.deepEqual(await t.db.one('select invalidated_at,revoked_at,revoked_by from fleet_organization_vehicle_scopes where id=$1',[next.scopeId]),invalid);
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_vehicle_scopes where membership_id=$1 and revoked_at is null and invalidated_at is null',[membershipId]))?.n,0);
    await assert.rejects(scopes.readTechnicalVehicle(m.id,oa,v.id));
    await assert.rejects(scopes.grant(a.id,oa,membershipId,other.id));
    assert.equal((await t.db.one<{n:number}>('select count(*)::int n from fleet_organization_vehicle_scopes where membership_id=$1',[membershipId]))?.n,3);
    assert.notEqual((await t.api('GET','/api/fleet',undefined,m.token)).status,200);
  }finally{await t.close();}
});
