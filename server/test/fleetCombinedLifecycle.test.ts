import {test} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setup,ok} from './helpers.ts';
import {FleetOrganizationInvitations} from '../src/services/fleetOrganizationInvitations.ts';
import {FleetOrganizationVehicleScope} from '../src/services/fleetOrganizationVehicleScope.ts';
import {readFleetMechanicCabinet} from '../src/services/fleetOrganizationCabinet.ts';
import {FleetVehicleTransferProposals} from '../src/services/fleetVehicleTransferProposals.ts';
import {fleetMaintenanceCalendar} from '../src/services/fleetMaintenanceCalendar.ts';
import {storeFleetReminderBatch} from '../src/services/fleetMaintenanceReminders.ts';

test('combined fleet lifecycle: rollback, ownership round trip, explicit reconfirmation and retained evidence',{timeout:60000},async()=>{
  const t=await setup();
  try{
    assert.equal(t.db.driver,'pg');
    const a=await t.login('+79996664201'),b=await t.login('+79996664202');
    const m=await t.login('+79996664203','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2020},a.token));
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[a.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,a.id]);
    const invitations=new FleetOrganizationInvitations(t.db);
    const invite=await invitations.create(a.id,org,m.id,'mechanic',3600);
    const {membershipId}=await invitations.accept(m.id,invite.id);
    const scopes=new FleetOrganizationVehicleScope(t.db),proposals=new FleetVehicleTransferProposals(t.db);
    const original=await scopes.grant(a.id,org,membershipId,car.id);
    const proposalId=randomUUID();
    await proposals.propose(a.id,b.id,car.id,proposalId,3600);
    const day=await t.db.one<{today:string}>(`select ((now() at time zone 'Europe/Moscow')::date)::text as today`);
    assert.ok(day);
    const path='/api/vehicles/'+car.id+'/maintenance-dates';
    const edit={kind:'maintenance',dueOn:day.today,expectedRevisionId:null};
    const date=ok(await t.api('PUT',path,edit,a.token)).item;
    ok(await t.api('PUT','/api/fleet/maintenance-reminders',{leadDays:[0]},a.token));
    const evidence=()=>t.db.one<{dateInvalid:boolean;grantInvalid:boolean;proposalInvalid:boolean}>(`select
      (select invalidated_at is not null from fleet_maintenance_date_revisions where id=$1) as "dateInvalid",
      (select invalidated_at is not null from fleet_organization_vehicle_scopes where id=$2) as "grantInvalid",
      (select invalidated_at is not null from fleet_vehicle_transfer_proposals where id=$3) as "proposalInvalid"`,[date.id,original.scopeId,proposalId]);
    const activeEvidence={dateInvalid:false,grantInvalid:false,proposalInvalid:false};
    const invalidEvidence={dateInvalid:true,grantInvalid:true,proposalInvalid:true};
    assert.deepEqual(await evidence(),activeEvidence);
    // Simulate a failed ownership transaction, not a legal transfer workflow.
    const abort=new Error('fixture rollback');
    await assert.rejects(()=>t.db.tx(async q=>{
      await q.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
      const inside=await q.one<{n:number}>(`select
        (select count(*) from fleet_maintenance_date_revisions where id=$1 and invalidated_at is not null)::int+
        (select count(*) from fleet_organization_vehicle_scopes where id=$2 and invalidated_at is not null)::int+
        (select count(*) from fleet_vehicle_transfer_proposals where id=$3 and invalidated_at is not null)::int as n`,[date.id,original.scopeId,proposalId]);
      assert.equal(inside?.n,3);
      throw abort;
    }),e=>e===abort);
    assert.deepEqual(await evidence(),activeEvidence);
    assert.equal((await scopes.readTechnicalVehicle(m.id,org,car.id)).id,car.id);
    assert.equal(ok(await t.api('GET',path,undefined,a.token)).items[0].id,date.id);
    // A real change in owner_id must invalidate all three evidence registries.
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,b.id]);
    assert.deepEqual(await evidence(),invalidEvidence);
    assert.equal((await t.api('GET',path,undefined,a.token)).status,404);
    assert.deepEqual(ok(await t.api('GET',path,undefined,b.token)).items,[]);
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[car.id,a.id]);
    assert.deepEqual(await evidence(),invalidEvidence);
    assert.deepEqual(ok(await t.api('GET',path,undefined,a.token)).items,[]);
    assert.deepEqual(await fleetMaintenanceCalendar(t.db,a.id,day.today,day.today),{items:[],truncated:false});
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    assert.deepEqual((await readFleetMechanicCabinet(t.db,m.id,org,10)).vehicles,[]);
    await assert.rejects(()=>scopes.readTechnicalVehicle(m.id,org,car.id));
    await assert.rejects(()=>proposals.accept(b.id,proposalId));
    assert.equal((await proposals.propose(a.id,b.id,car.id,proposalId,3600)).transferAuthorized,false);
    assert.equal((await t.api('PUT',path,{...edit,expectedRevisionId:date.id},a.token)).status,409);
    const next=ok(await t.api('PUT',path,edit,a.token)).item;
    const newGrant=await scopes.grant(a.id,org,membershipId,car.id);
    assert.notEqual(next.id,date.id);
    assert.notEqual(newGrant.scopeId,original.scopeId);
    assert.equal((await readFleetMechanicCabinet(t.db,m.id,org,10)).vehicles[0]?.id,car.id);
    const attempts=await Promise.all([storeFleetReminderBatch(t.db,a.id),storeFleetReminderBatch(t.db,a.id)]);
    assert.equal(attempts.reduce((n,x)=>n+x.stored,0),1);
    assert.equal((await storeFleetReminderBatch(t.db,a.id)).stored,0);
    const remove=await t.api('DELETE','/api/vehicles/'+car.id,undefined,a.token);
    assert.equal(remove.status,409);
    assert.equal(remove.body.error,'vehicle_history_retained');
    assert.deepEqual(await evidence(),invalidEvidence);
    assert.equal((await t.db.one<{owner_id:string}>('select owner_id from vehicles where id=$1',[car.id]))?.owner_id,a.id);
    assert.equal((await t.db.one<{n:number}>(`select count(*)::int n from notifications where user_id=$1 and kind='fleet_maintenance_due'`,[a.id]))?.n,1);
    const plain=ok(await t.api('POST','/api/vehicles',{brand:'MAN'},a.token));
    assert.equal((await t.api('DELETE','/api/vehicles/'+plain.id,undefined,a.token)).status,200);
  }finally{await t.close();}
});
