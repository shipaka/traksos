import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup,ok } from './helpers.ts';

test('vehicle history never discloses previous employer orders or service bookings to new owner or driver',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996664101'),b=await t.login('+79996664102');
    const driver=await t.login('+79996664103','driver'),sto=await t.login('+79996664104','service');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const fleet=ok(await t.api('GET','/api/fleet',undefined,a.token));
    ok(await t.api('POST','/api/qr/'+fleet.cars[0].qrCode+'/join',{},driver.token));
    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture STO','Fixture address') returning id",[sto.id]))!.id;
    const order=async(payer:string,author:string,marker:string)=>(await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service,status,description,call_out_amount)
      values ($1,$2,$3,'consult','completed',$4,12345) returning id`,[payer,author,v.id,marker]))!.id;
    const booking=async(payer:string,author:string,marker:string)=>(await t.db.one<{id:string}>(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,works,amount)
      values ($1,$2,$3,$4,'other',current_date,array[$5]::text[],67890) returning id`,[center,payer,author,v.id,marker]))!.id;
    const oldOrder=await order(a.id,driver.id,'old-private-order');
    const oldBooking=await booking(a.id,driver.id,'old-private-booking');
    const url='/api/vehicles/'+v.id+'/history';
    const history=async(token:string)=>ok(await t.api('GET',url,undefined,token));
    assert.deepEqual(new Set((await history(a.token)).items.map((x:any)=>x.id)),new Set([oldOrder,oldBooking]));
    assert.deepEqual(new Set((await history(driver.token)).items.map((x:any)=>x.id)),new Set([oldOrder,oldBooking]));
    // Synthetic reassignment in disposable test DB only. No transfer endpoint
    // or permission to change the original payer is introduced by this patch.
    await t.db.tx(async q=>{
      await q.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
      await q.query('update users set owner_id=$2 where id=$1',[driver.id,b.id]);
    });
    const newOrder=await order(b.id,driver.id,'new-order');
    const newBooking=await booking(b.id,driver.id,'new-booking');
    const ownerOrder=await order(b.id,b.id,'new-owner-order');
    const ownerBooking=await booking(b.id,b.id,'new-owner-booking');
    const h=await history(b.token);
    assert.deepEqual(new Set(h.items.map((x:any)=>x.id)),new Set([newOrder,newBooking,ownerOrder,ownerBooking]));
    assert.equal(h.summary.total,4);
    assert.doesNotMatch(JSON.stringify(h),/old-private/);
    const d=await history(driver.token);
    assert.deepEqual(new Set(d.items.map((x:any)=>x.id)),new Set([newOrder,newBooking]));
    assert.ok(d.items.every((x:any)=>x.amount===null&&x.lines===null));
    assert.doesNotMatch(JSON.stringify(d),/old-private/);
    assert.equal((await t.api('GET',url,undefined,a.token)).status,404);
    assert.deepEqual(await t.db.one('select client_id,created_by from orders where id=$1',[oldOrder]),{client_id:a.id,created_by:driver.id});
    assert.deepEqual(await t.db.one('select client_id,created_by from service_bookings where id=$1',[oldBooking]),{client_id:a.id,created_by:driver.id});
  }finally{await t.close();}
});
