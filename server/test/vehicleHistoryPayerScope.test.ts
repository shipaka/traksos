import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('legacy history isolates both historical payer and current driver after a fleet transfer',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996665341');
    const b=await t.login('+79996665342');
    const driver=await t.login('+79996665343','driver');
    const workshop=await t.login('+79996665344','service');
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const center=(await t.db.one<{id:string}>(`insert into service_centers(owner_id,name,address,hours)
      values($1,'Fixture workshop','Fixture address','08:00–20:00') returning id`,[workshop.id]))!;
    const setFleet=async(owner:string)=>{
      // Simulate the resulting DB state only; no production transfer API is introduced.
      await t.db.tx(async q=>{
        await q.query('update vehicles set owner_id=$2,driver_id=$3 where id=$1',[vehicle.id,owner,driver.id]);
        await q.query('update users set owner_id=$2 where id=$1',[driver.id,owner]);
      });
    };
    const addOrder=async(payer:string,creator:string,marker:string,amount:number)=>
      (await t.db.one<{id:string}>(`insert into orders(client_id,created_by,vehicle_id,service,status,completed_at,description,work_amount)
        values($1,$2,$3,'consult','completed',now(),$4,$5) returning id`,[payer,creator,vehicle.id,marker,amount]))!.id;
    const addBooking=async(payer:string,creator:string,marker:string,amount:number)=>
      (await t.db.one<{id:string}>(`insert into service_bookings(center_id,client_id,created_by,vehicle_id,vehicle,need,when_day,arrival,status,closed_at,works,amount,discount)
        values($1,$2,$3,$4,'{"brand":"DAF"}'::jsonb,'other','2026-12-01','self','closed',now(),array[$5::text],$6,0) returning id`,
        [center.id,payer,creator,vehicle.id,marker,amount]))!.id;
    const url='/api/vehicles/'+vehicle.id+'/history';
    const get=async(token:string)=>ok(await t.api('GET',url,undefined,token));
    const ids=(history:any)=>history.items.map((row:any)=>row.id).sort();
    await setFleet(a.id);
    const oldOrder=await addOrder(a.id,driver.id,'private-old-order',123400);
    const oldBooking=await addBooking(a.id,driver.id,'private-old-work',567800);
    const before=await get(a.token);
    assert.deepEqual(ids(before),[oldOrder,oldBooking].sort());
    assert.equal(before.summary.completed,2);
    assert.ok(before.summary.spent>0);
    const driverBefore=await get(driver.token);
    assert.deepEqual(ids(driverBefore),[oldOrder,oldBooking].sort());
    assert.equal(driverBefore.summary.spent,null);
    assert.ok(driverBefore.items.every((item:any)=>item.amount===null&&item.lines===null));
    await setFleet(b.id);
    assert.equal((await t.api('GET',url,undefined,a.token)).status,404);
    for(const token of [b.token,driver.token]){
      const empty=await get(token);
      assert.deepEqual(empty.items,[]);
      assert.equal(empty.summary.total,0);
      assert.equal(empty.summary.completed,0);
      assert.equal(empty.summary.lastAt,null);
      assert.equal(empty.summary.spent,token===b.token?0:null);
    }
    const newOrder=await addOrder(b.id,driver.id,'new-order',20000);
    const newBooking=await addBooking(b.id,driver.id,'new-work',30000);
    const ownerOrder=await addOrder(b.id,b.id,'owner-only-order',40000);
    const ownerBooking=await addBooking(b.id,b.id,'owner-only-work',50000);
    const current=await get(b.token);
    assert.deepEqual(ids(current),[newOrder,newBooking,ownerOrder,ownerBooking].sort());
    assert.equal(current.summary.completed,4);
    assert.doesNotMatch(JSON.stringify(current),/private-old/);
    const currentDriver=await get(driver.token);
    assert.deepEqual(ids(currentDriver),[newOrder,newBooking].sort());
    assert.equal(currentDriver.summary.spent,null);
    assert.ok(currentDriver.items.every((item:any)=>item.amount===null&&item.lines===null));
    assert.doesNotMatch(JSON.stringify(currentDriver),/private-old|owner-only/);
    // Historical records remain attributed to the old payer; no silent transfer.
    assert.deepEqual(await t.db.one('select client_id,created_by from orders where id=$1',[oldOrder]),{client_id:a.id,created_by:driver.id});
    assert.deepEqual(await t.db.one('select client_id,created_by from service_bookings where id=$1',[oldBooking]),{client_id:a.id,created_by:driver.id});
    await t.db.query('update vehicles set driver_id=null where id=$1',[vehicle.id]);
    assert.equal((await t.api('GET',url,undefined,driver.token)).status,404);
    assert.deepEqual(ids(await get(b.token)),[newOrder,newBooking,ownerOrder,ownerBooking].sort());
  }finally{await t.close();}
});
