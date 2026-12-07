import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {FleetOrganizationInvitations} from '../src/services/fleetOrganizationInvitations.ts';
import {FleetOrganizationMemberships} from '../src/services/fleetOrganizationMemberships.ts';
import {FleetOrganizationVehicleScope} from '../src/services/fleetOrganizationVehicleScope.ts';
import {readFleetMechanicCabinet} from '../src/services/fleetOrganizationCabinet.ts';
import {readFleetOrganizationPreflight} from '../src/services/fleetOrganizationPreflight.ts';
import {FleetVehicleTransferProposals} from '../src/services/fleetVehicleTransferProposals.ts';

test('live organization ACL denies pending deletion and preview without changing evidence',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664211'),b=await t.login('+79996664212');
    const m=await t.login('+79996664213','driver'),n=await t.login('+79996664214','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[a.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,a.id]);
    const invites=new FleetOrganizationInvitations(t.db),scopes=new FleetOrganizationVehicleScope(t.db);
    const memberships=new FleetOrganizationMemberships(t.db),proposals=new FleetVehicleTransferProposals(t.db);
    const invite=await invites.create(a.id,org,m.id,'mechanic',3600);
    const {membershipId}=await invites.accept(m.id,invite.id);
    const pending=await invites.create(a.id,org,n.id,'mechanic',3600);
    const grant=await scopes.grant(a.id,org,membershipId,car.id);
    const proposalId=randomUUID();
    await proposals.propose(a.id,b.id,car.id,proposalId,3600);
    const snapshot=()=>t.db.one(`select
      (select count(*)::int from fleet_organization_invitations where organization_id=$1) as invites,
      (select accepted_at is null and revoked_at is null from fleet_organization_invitations where id=$2) as pending,
      (select ended_at is null from fleet_organization_memberships where id=$3) as membership,
      (select revoked_at is null and invalidated_at is null from fleet_organization_vehicle_scopes where id=$4) as grant,
      (select accepted_at is null and withdrawn_at is null and invalidated_at is null from fleet_vehicle_transfer_proposals where id=$5) as proposal`,[org,pending.id,membershipId,grant.scopeId,proposalId]);
    const before=await snapshot();
    for(const flag of ['delete_requested_at','admin_preview_until'] as const){
      const set=async(id:string)=>t.db.query(flag==='delete_requested_at'
        ? 'update users set delete_requested_at=now() where id=$1'
        : "update users set admin_preview_until=now()+interval '1 hour' where id=$1",[id]);
      const clear=async(id:string)=>t.db.query('update users set delete_requested_at=null,admin_preview_until=null where id=$1',[id]);
      await set(a.id);
      await assert.rejects(()=>invites.create(a.id,org,n.id,'mechanic',3600));
      await assert.rejects(()=>invites.accept(n.id,pending.id));
      await assert.rejects(()=>invites.revoke(a.id,org,pending.id));
      await assert.rejects(()=>scopes.grant(a.id,org,membershipId,car.id));
      await assert.rejects(()=>scopes.revoke(a.id,org,grant.scopeId));
      await assert.rejects(()=>scopes.readTechnicalVehicle(m.id,org,car.id));
      await assert.rejects(()=>readFleetMechanicCabinet(t.db,m.id,org,10));
      await assert.rejects(()=>memberships.end(a.id,org,membershipId,'fixture'));
      await assert.rejects(()=>proposals.withdraw(a.id,proposalId));
      const preflight=await readFleetOrganizationPreflight(t.db,200);
      assert.ok(preflight.findings.find(x=>x.userId===a.id)?.ownerReasons?.includes('inactive_or_preview_account'));
      await clear(a.id);
      await set(m.id);
      await assert.rejects(()=>scopes.readTechnicalVehicle(m.id,org,car.id));
      await assert.rejects(()=>readFleetMechanicCabinet(t.db,m.id,org,10));
      await assert.rejects(()=>scopes.grant(a.id,org,membershipId,car.id));
      await assert.rejects(()=>memberships.end(m.id,org,membershipId,'fixture'));
      await clear(m.id);
      await set(n.id);
      await assert.rejects(()=>invites.accept(n.id,pending.id));
      await clear(n.id);
      await set(b.id);
      await assert.rejects(()=>proposals.accept(b.id,proposalId));
      await assert.rejects(()=>proposals.withdraw(b.id,proposalId));
      await clear(b.id);
      assert.deepEqual(await snapshot(),before);
    }
    assert.equal((await scopes.readTechnicalVehicle(m.id,org,car.id)).id,car.id);
    // An eligible owner may still revoke a grant of an ineligible target.
    await t.db.query('update users set delete_requested_at=now() where id=$1',[m.id]);
    assert.deepEqual(await scopes.revoke(a.id,org,grant.scopeId),{revoked:true});
  }finally{await t.close();}
});
