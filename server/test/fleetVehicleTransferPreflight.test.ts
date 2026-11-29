import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';
import { readFleetVehicleTransferPreflight } from '../src/services/fleetVehicleTransferPreflight.ts';

test('vehicle transfer preflight reports known blockers without approving or changing ownership',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664201'),b=await t.login('+79996664202');
    const driver=await t.login('+79996664203','driver');
    const sto=await t.login('+79996664204','service');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const foreign=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},b.token));
    const check=()=>readFleetVehicleTransferPreflight(t.db,a.id,car.id);
    assert.deepEqual(await check(),{blockers:[],coverage:'linked_records_only',transferAuthorized:false,requiresFreshReview:true});
    await assert.rejects(readFleetVehicleTransferPreflight(t.db,b.id,car.id));
    await assert.rejects(readFleetVehicleTransferPreflight(t.db,a.id,foreign.id));
    await t.db.query('update vehicles set driver_id=$2 where id=$1',[car.id,driver.id]);
    const root=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,vehicle_id,service,status) values ($1,$1,$2,'consult','completed') returning id",[a.id,car.id]))!.id;
    const linked=(await t.db.one<{id:string}>("insert into orders(client_id,created_by,case_root_id,service,status) values ($1,$1,$2,'consult','searching') returning id",[a.id,root]))!.id;
    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture','Fixture') returning id",[sto.id]))!.id;
    const booking=(await t.db.one<{id:string}>("insert into service_bookings(center_id,client_id,created_by,case_root_id,need,when_day) values ($1,$2,$2,$3,'other',current_date) returning id",[center,a.id,root]))!.id;
    const request=(await t.db.one<{id:string}>("insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind) values ($1,$1,$2,'inspection') returning id",[a.id,car.id]))!.id;
    await t.db.query("insert into orders(client_id,created_by,vehicle_id,service,status) values ($1,$1,$2,'consult','searching')",[b.id,foreign.id]);
    assert.deepEqual((await check()).blockers,['driver_assigned','open_orders','open_bookings','open_vehicle_requests']);
    await t.db.query("update orders set status='cancelled' where id=$1",[linked]);
    await t.db.query("update service_bookings set status='cancelled' where id=$1",[booking]);
    await t.db.query("update vehicle_service_requests set status='cancelled' where id=$1",[request]);
    await t.db.query('update vehicles set driver_id=null where id=$1',[car.id]);
    assert.deepEqual((await check()).blockers,[]);
    assert.equal((await check()).transferAuthorized,false);
    assert.deepEqual(await t.db.one('select owner_id from vehicles where id=$1',[car.id]),{owner_id:a.id});
    assert.deepEqual(await t.db.one('select client_id,created_by from orders where id=$1',[root]),{client_id:a.id,created_by:a.id});
  }finally{await t.close();}
});
