import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetOrganizationInvitations} from '../src/services/fleetOrganizationInvitations.ts';
import {FleetOrganizationVehicleScope} from '../src/services/fleetOrganizationVehicleScope.ts';
import {FleetMaintenanceDates} from '../src/services/fleetMaintenanceDates.ts';

test('protected deletion keeps driver link; ordinary deletion preserves payer and author history',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664501'),b=await t.login('+79996664502');
    const da=await t.login('+79996664503','driver'),db=await t.login('+79996664504','driver');
    const m=await t.login('+79996664505','driver'),sto=await t.login('+79996664506','service');
    const vehicle=async(owner:typeof a,driver:typeof da)=>{
      const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
      const fleet=ok(await t.api('GET','/api/fleet',undefined,owner.token));
      const car=fleet.cars.find((c:any)=>c.id===v.id);
      assert.ok(car?.qrCode);
      ok(await t.api('POST','/api/qr/'+car.qrCode+'/join',{},driver.token));
      assert.deepEqual(await t.db.one('select driver_id from vehicles where id=$1',[v.id]),{driver_id:driver.id});
      assert.deepEqual(await t.db.one('select owner_id from users where id=$1',[driver.id]),{owner_id:owner.id});
      return v;
    };
    const protectedCar=await vehicle(a,da),plain=await vehicle(b,db);
    const org=(await t.db.one<{id:string}>('insert into fleet_organizations(created_by) values ($1) returning id',[a.id]))!.id;
    await t.db.query("insert into fleet_organization_memberships(organization_id,user_id,member_role,granted_by) values ($1,$2,'owner',$2)",[org,a.id]);
    const invites=new FleetOrganizationInvitations(t.db),scopes=new FleetOrganizationVehicleScope(t.db);
    const invitation=await invites.create(a.id,org,m.id,'mechanic',3600);
    const {membershipId}=await invites.accept(m.id,invitation.id);
    const grant=await scopes.grant(a.id,org,membershipId,protectedCar.id);
    await scopes.revoke(a.id,org,grant.scopeId);
    const denied=await t.api('DELETE','/api/vehicles/'+protectedCar.id,undefined,a.token);
    assert.equal(denied.status,409);
    assert.equal(denied.body.error,'vehicle_history_retained');
    assert.deepEqual(await t.db.one('select driver_id from vehicles where id=$1',[protectedCar.id]),{driver_id:da.id});
    assert.deepEqual(await t.db.one('select owner_id from users where id=$1',[da.id]),{owner_id:a.id});
    assert.ok(await t.db.one('select id from fleet_organization_vehicle_scopes where id=$1 and revoked_at is not null',[grant.scopeId]));

    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture STO','Fixture address') returning id",[sto.id]))!.id;
    const order=(await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service,status,description,call_out_amount)
      values ($1,$2,$3,'consult','completed','historical fixture',12345) returning id`,[b.id,db.id,plain.id]))!.id;
    const booking=(await t.db.one<{id:string}>(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,works,amount,status)
      values ($1,$2,$3,$4,'other',current_date,array['historical fixture']::text[],67890,'closed') returning id`,[center,b.id,db.id,plain.id]))!.id;
    const date=await new FleetMaintenanceDates(t.db).record(b.id,plain.id,'maintenance','2027-02-15');
    assert.equal((await t.api('DELETE','/api/vehicles/'+plain.id,undefined,b.token)).status,200);
    assert.equal(await t.db.one('select id from vehicles where id=$1',[plain.id]),null);
    assert.deepEqual(await t.db.one('select owner_id from users where id=$1',[db.id]),{owner_id:null});
    assert.deepEqual(await t.db.one('select client_id,created_by,vehicle_id,call_out_amount from orders where id=$1',[order]),
      {client_id:b.id,created_by:db.id,vehicle_id:null,call_out_amount:12345});
    assert.deepEqual(await t.db.one('select client_id,created_by,vehicle_id,amount from service_bookings where id=$1',[booking]),
      {client_id:b.id,created_by:db.id,vehicle_id:null,amount:67890});
    assert.deepEqual(await t.db.one('select owner_id,vehicle_id,due_on::text from fleet_maintenance_date_revisions where id=$1',[date.id]),
      {owner_id:b.id,vehicle_id:null,due_on:'2027-02-15'});
  }finally{await t.close();}
});
