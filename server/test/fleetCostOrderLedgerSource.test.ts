import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {FleetCostReport} from '../src/services/fleetCostReport.ts';
import {fleetCostOrderLedgerSource,fleetCostPostedSources} from '../src/services/fleetCostOrderLedgerSource.ts';
import type {AuthUser} from '../src/http/router.ts';

test('fleet report reads scoped posted client movements, not estimates or performer entries',{timeout:90000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541201'),b=await t.login('+79996541202');
    const service=await t.login('+79996541203','service');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token)).id;
    const other=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'CF'},a.token)).id;
    const order=async(payer:string,vid:string)=>(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status)
      values($1,$1,$2,'electric','completed') returning id`,[payer,vid]))!.id;
    const own=await order(a.id,vehicle),foreign=await order(b.id,vehicle),unselected=await order(a.id,other);
    const post=async(id:string,account:string,kind:string,amount:number,date:string)=>
      t.db.query(`insert into ledger_entries(order_id,account,kind,amount,note,created_at)
        values($1,$2,$3,$4,'private fixture note',$5::timestamptz)`,[id,account,kind,amount,date]);
    const first='2026-09-30T21:00:00Z',second='2026-10-31T21:00:00Z';
    await post(own,'client','payment',-1200,first);
    await post(own,'client','refund',200,first);
    await post(own,'performer','earning',1000,first);
    await post(own,'client','payment',-300,'2026-10-07T21:00:00Z');
    await post(own,'client','payment',-500,second);
    await post(foreign,'client','payment',-9000,first);
    await post(unselected,'client','payment',-8000,first);
    const actor:AuthUser={id:a.id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null};
    const input={vehicleIds:[vehicle],periods:[{from:'2026-10-01',toExclusive:'2026-10-08'},
      {from:'2026-11-01',toExclusive:'2026-11-08'}]};
    const report=await new FleetCostReport(t.db,fleetCostOrderLedgerSource).read(actor,input);
    assert.equal(report.periods[0].vehicles[0].actualObservedKopecks,'1000');
    assert.equal(report.periods[1].vehicles[0].actualObservedKopecks,'500');
    assert.equal(report.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.equal(report.periods[0].vehicles[0].outstandingTotalKopecks,null);
    assert.equal(report.periods[0].vehicles[0].breakdown[0].details.length,2);
    assert.ok(!JSON.stringify(report).includes('private fixture note'));
    assert.ok(!JSON.stringify(report).includes(b.id));
    const center=ok(await t.api('PUT','/api/base',{name:'Fixture STO',address:'Санкт-Петербург, тестовый адрес'},service.token)).center.id;
    const booking=(await t.db.one<{id:string}>(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day)
      values($1,$2,$2,$3,'electric','2026-10-01') returning id`,[center,a.id,vehicle]))!.id;
    await t.db.query(`insert into service_payment_events(booking_id,kind,amount,method,reference,confirmed_by,created_at)
      values($1,'receipt',700,'invoice','fixture-sto-receipt',$2,$3::timestamptz)`,[booking,service.id,first]);
    const combined=await new FleetCostReport(t.db,fleetCostPostedSources).read(actor,input);
    assert.equal(combined.periods[0].vehicles[0].actualObservedKopecks,'1700');
    assert.equal(combined.periods[0].vehicles[0].actualTotalKopecks,null);
    assert.equal(combined.periods[0].vehicles[0].breakdown.length,2);
    assert.equal(combined.periods[0].coverage.actual,'partial');
    assert.ok(!JSON.stringify(combined).includes('fixture-sto-receipt'));
  }finally{await t.close();}
});
