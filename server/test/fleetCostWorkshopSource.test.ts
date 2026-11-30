import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetCostReport} from '../src/services/fleetCostReport.ts';
import {fleetCostWorkshopSource} from '../src/services/fleetCostWorkshopSource.ts';
import type {AuthUser} from '../src/http/router.ts';

test('workshop accounting evidence respects payer, vehicle, Moscow dates and signed refunds',{timeout:90000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996541101'),other=await t.login('+79996541102');
    const service=await t.login('+79996541103','service');
    const center=ok(await t.api('PUT','/api/base',{name:'Fixture STO',address:'Санкт-Петербург, тестовый адрес'},service.token)).center.id;
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},owner.token)).id;
    const another=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'CF'},owner.token)).id;
    const booking=async(payer:string,vid:string)=> (await t.db.one<{id:string}>(`
      insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day)
      values($1,$2,$2,$3,'electric','2026-10-01') returning id`,[center,payer,vid]))!.id;
    const own=await booking(owner.id,vehicle),foreign=await booking(other.id,vehicle),unselected=await booking(owner.id,another);
    const event=async(id:string,kind:string,amount:number,at:string,ref:string)=>{
      await t.db.query(`insert into service_payment_events(booking_id,kind,amount,method,reference,confirmed_by,created_at)
        values($1,$2,$3,'invoice',$4,$5,$6::timestamptz)`,[id,kind,amount,ref,service.id,at]);
    };
    await event(own,'receipt',1000,'2026-09-30T21:00:00Z','fixture-receipt');
    await event(own,'refund',250,'2026-10-01T12:00:00Z','fixture-refund');
    await event(own,'receipt',700,'2026-10-07T21:00:00Z','fixture-end-excluded');
    await event(own,'receipt',300,'2026-10-31T21:00:00Z','fixture-second-period');
    await event(foreign,'receipt',9000,'2026-10-01T12:00:00Z','fixture-foreign');
    await event(unselected,'receipt',8000,'2026-10-01T12:00:00Z','fixture-unselected');
    const actor:AuthUser={id:owner.id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null};
    const report=await new FleetCostReport(t.db,fleetCostWorkshopSource).read(actor,{
      vehicleIds:[vehicle],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},{from:'2026-11-01',toExclusive:'2026-11-08'}]
    });
    const first=report.periods[0].vehicles[0],second=report.periods[1].vehicles[0];
    assert.equal(first.actualObservedKopecks,'750');
    assert.equal(second.actualObservedKopecks,'300');
    assert.equal(first.actualTotalKopecks,null);
    assert.equal(first.outstandingTotalKopecks,null);
    assert.equal(report.periods[0].coverage.actual,'partial');
    assert.equal(first.breakdown[0].details.length,2);
    assert.equal(first.breakdown[0].details[0].date,'2026-10-01');
    assert.ok(!JSON.stringify(report).includes('fixture-receipt'));
    assert.ok(!JSON.stringify(report).includes(other.id));
  }finally{await t.close();}
});
