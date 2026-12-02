import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {FleetOrganizationInvitations} from '../src/services/fleetOrganizationInvitations.ts';
import {FleetOrganizationVehicleScope} from '../src/services/fleetOrganizationVehicleScope.ts';
import {FleetVehicleTransferProposals} from '../src/services/fleetVehicleTransferProposals.ts';

test('vehicle delete retains even revoked grant and withdrawn consent history, without revealing it to others',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664101'),b=await t.login('+79996664102');
    const mechanic=await t.login('+79996664103','driver');
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[a.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,a.id]);
    const make=async()=>ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const scoped=await make(),proposed=await make(),plain=await make();
    const invites=new FleetOrganizationInvitations(t.db), scopes=new FleetOrganizationVehicleScope(t.db);
    const invitation=await invites.create(a.id,org,mechanic.id,'mechanic',3600);
    const {membershipId}=await invites.accept(mechanic.id,invitation.id);
    const grant=await scopes.grant(a.id,org,membershipId,scoped.id);
    await scopes.revoke(a.id,org,grant.scopeId);
    const proposals=new FleetVehicleTransferProposals(t.db),proposalId=randomUUID();
    await proposals.propose(a.id,b.id,proposed.id,proposalId,3600);
    await proposals.withdraw(a.id,proposalId);
    const remove=(id:string,token:string)=>t.api('DELETE','/api/vehicles/'+id,undefined,token);
    for(const v of [scoped,proposed]){
      assert.equal((await remove(v.id,b.token)).status,404);
      const denied=await remove(v.id,a.token);
      assert.equal(denied.status,409);
      assert.equal(denied.body.error,'vehicle_history_retained');
      assert.ok(await t.db.one('select id from vehicles where id=$1 and owner_id=$2',[v.id,a.id]));
    }
    assert.ok(await t.db.one('select id from fleet_organization_vehicle_scopes where id=$1 and revoked_at is not null',[grant.scopeId]));
    assert.ok(await t.db.one('select id from fleet_vehicle_transfer_proposals where id=$1 and withdrawn_at is not null',[proposalId]));
    assert.equal((await remove(plain.id,a.token)).status,200);
    assert.equal(await t.db.one('select id from vehicles where id=$1',[plain.id]),null);
  }finally{await t.close();}
});
