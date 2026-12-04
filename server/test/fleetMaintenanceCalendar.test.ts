import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { FleetMaintenanceDates } from '../src/services/fleetMaintenanceDates.ts';

test('existing calendar exposes current owner-only maintenance dates, never obsolete revisions or bookings', {timeout:60000}, async()=>{
  const t=await setup();
  try {
    const owner=await t.login('+79996663701');
    const stranger=await t.login('+79996663702');
    const driver=await t.login('+79996663703','driver');
    const car=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token));
    const fleet=ok(await t.api('GET','/api/fleet',undefined,owner.token));
    ok(await t.api('POST','/api/qr/'+fleet.cars[0].qrCode+'/join',{},driver.token));
    const dates=new FleetMaintenanceDates(t.db);
    const path='/api/client/calendar?from=2027-01-01&to=2027-01-07';
    const read=async(token:string)=>ok(await t.api('GET',path,undefined,token));
    await dates.record(owner.id,car.id,'maintenance','2027-01-02');
    await dates.record(owner.id,car.id,'maintenance','2027-02-01');
    const inspection=await dates.record(owner.id,car.id,'inspection','2027-01-07');
    const own=await read(owner.token);
    assert.deepEqual(own.maintenanceDates,{items:[{id:inspection.id,vehicle_id:car.id,kind:'inspection',day:'2027-01-07',brand:'DAF',model:'XF',source:'owner_confirmed'}],truncated:false});
    assert.equal(own.items.length,0,'due dates must not be reported as bookings');
    assert.deepEqual((await read(stranger.token)).maintenanceDates.items,[]);
    assert.deepEqual((await read(driver.token)).maintenanceDates.items,[]);
    await dates.record(owner.id,car.id,'inspection',null);
    assert.deepEqual((await read(owner.token)).maintenanceDates.items,[]);
    await dates.record(owner.id,car.id,'maintenance','2027-01-01');
    assert.equal((await read(owner.token)).maintenanceDates.items[0].day,'2027-01-01');
    // Synthetic ownership transition only; the legal transfer process is separate.
    await t.db.query('update vehicles set owner_id=$2,driver_id=null where id=$1',[car.id,stranger.id]);
    assert.deepEqual((await read(owner.token)).maintenanceDates.items,[]);
    assert.deepEqual((await read(stranger.token)).maintenanceDates.items,[]);
  } finally {await t.close();}
});
