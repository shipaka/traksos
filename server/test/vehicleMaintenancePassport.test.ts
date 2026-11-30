import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {VehicleMaintenancePassport} from '../src/services/vehicleMaintenancePassport.ts';
import {HttpError,type AuthUser} from '../src/http/router.ts';

const actor=(id:string):AuthUser=>({id,phone:'synthetic',name:null,roles:['client'],status:'active',owner_id:null});
const status=(code:number)=>(e:unknown)=>e instanceof HttpError&&e.status===code;
test('maintenance passport uses closed canonical records and historical payer boundaries',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542001'),b=await t.login('+79996542002'),sto=await t.login('+79996542003','service');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture STO','Fixture address') returning id",[sto.id]))!.id;
    const order=async(payer:string,service:string,state:string,result:string|null,when:string|null)=>(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,result,completed_at,description,call_out_amount)
      values ($1,$1,$2,$3,$4,$5,$6,'private fixture',12345) returning id`,[payer,v.id,service,state,result,when]))!.id;
    const booking=async(payer:string,state:string,when:string|null)=>(await t.db.one<{id:string}>(`
      insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,status,closed_at,works,amount)
      values ($1,$2,$2,$3,'other',current_date,$4,$5,array['private fixture']::text[],67890) returning id`,[center,payer,v.id,state,when]))!.id;
    const closed=await order(a.id,'consult','completed',null,'2026-11-20T12:00:00Z');
    const service=await booking(a.id,'closed','2026-11-21T12:00:00Z');
    await order(a.id,'consult','completed',null,null);
    await order(a.id,'consult','cancelled',null,'2026-11-22T12:00:00Z');
    const report=new VehicleMaintenancePassport(t.db);
    const read=(id:string,limit=50)=>report.read(actor(id),{vehicleId:v.id,limit});
    const h=await read(a.id);
    assert.deepEqual(h.items.map(x=>[x.id,x.outcome]),[[service,'booking_closed'],[closed,'not_applicable']]);
    assert.equal(h.installedPartsCoverage,'unavailable');
    assert.equal(h.mileageCoverage,'unavailable');
    assert.equal(h.hasMore,false);
    assert.equal((await read(a.id,1)).hasMore,true);
    assert.doesNotMatch(JSON.stringify(h),/private fixture|12345|67890/);
    await assert.rejects(read(b.id),status(404));
    await assert.rejects(report.read({...actor(a.id),roles:['driver']},{vehicleId:v.id}),status(403));
    await assert.rejects(report.read(actor(a.id),{vehicleId:v.id,payerId:b.id}),status(400));
    // Synthetic reassignment in the disposable database, not a transfer endpoint.
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    const newer=await booking(b.id,'closed','2026-11-23T12:00:00Z');
    assert.deepEqual((await read(b.id)).items.map(x=>x.id),[newer]);
    await assert.rejects(read(a.id),status(404));
    await t.db.query('update users set delete_requested_at=now() where id=$1',[b.id]);
    await assert.rejects(read(b.id),status(403));
  }finally{await t.close();}
});

test('passport continuation preserves microseconds, equal-time ordering and live ownership',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542011'),b=await t.login('+79996542012'),sto=await t.login('+79996542013','service');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture STO','Fixture address') returning id",[sto.id]))!.id;
    const insertOrder=async(at:string)=>(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,completed_at)
      values ($1,$1,$2,'consult','completed',$3) returning id`,[a.id,v.id,at]))!.id;
    const same='2026-11-20T12:00:00.123456Z';
    const first=await insertOrder('2026-11-20T12:00:00.123457Z');
    const x=await insertOrder(same),y=await insertOrder(same);
    const booking=(await t.db.one<{id:string}>(`
      insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,status,closed_at)
      values ($1,$2,$2,$3,'other',current_date,'closed',$4) returning id`,[center,a.id,v.id,same]))!.id;
    const last=await insertOrder('2026-11-20T12:00:00.123455Z');
    const report=new VehicleMaintenancePassport(t.db);
    const read=(cursor?:{at:string;source:'order'|'booking';id:string})=>report.read(actor(a.id),{vehicleId:v.id,limit:1,cursor});
    const initial=await read();
    assert.equal(initial.items[0].id,first);
    assert.equal(initial.nextCursor?.at,'2026-11-20T12:00:00.123457Z');
    await insertOrder('2026-11-21T00:00:00.000000Z');
    const seen=[initial.items[0].id];
    let page=initial;
    for(let i=0;i<4;i++){
      assert.ok(page.nextCursor);
      page=await read(page.nextCursor);
      assert.equal(page.items.length,1);
      seen.push(page.items[0].id);
    }
    assert.deepEqual(seen,[first,booking,...[x,y].sort(),last]);
    assert.equal(page.hasMore,false);
    assert.equal(page.nextCursor,null);
    await assert.rejects(read({...initial.nextCursor!,at:'2026-02-30T12:00:00.000000Z'}),status(400));
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    await assert.rejects(read(initial.nextCursor!),status(404));
    assert.deepEqual((await report.read(actor(b.id),{vehicleId:v.id,limit:1,cursor:initial.nextCursor})).items,[]);
  }finally{await t.close();}
});

test('passport detail separates recorded works, billed time and unknown installation evidence',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996542021'),b=await t.login('+79996542022'),sto=await t.login('+79996542023','service');
    const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'XF'},a.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX'},a.token));
    const center=(await t.db.one<{id:string}>("insert into service_centers(owner_id,name,address) values ($1,'Fixture STO','Fixture address') returning id",[sto.id]))!.id;
    const booking=(await t.db.one<{id:string}>(`
      insert into service_bookings(center_id,client_id,created_by,vehicle_id,need,when_day,status,works,ready_at,invoiced_at,closed_at,amount)
      values ($1,$2,$2,$3,'other',current_date,'closed',array['Диагностика','Тормоза','Тормоза','private fixture'],
      '2026-11-20T10:00Z','2026-11-20T11:00Z','2026-11-20T12:00Z',67890) returning id`,[center,a.id,v.id]))!.id;
    const order=(await t.db.one<{id:string}>(`
      insert into orders(client_id,created_by,vehicle_id,service,status,result,bill,amount_confirmed_at,completed_at,result_note)
      values ($1,$1,$2,'electric','completed','cause_found',$3,'2026-11-20T12:00Z','2026-11-20T12:00Z','private fixture') returning id`,
      [a.id,v.id,JSON.stringify({step:30,units:3,hour:12345,extras:[{name:'private fixture',amount:12345}]})]))!.id;
    const report=new VehicleMaintenancePassport(t.db);
    const detail=(source:'order'|'booking',id:string)=>report.detail(actor(a.id),{vehicleId:v.id,source,id});
    const service=await detail('booking',booking);
    assert.deepEqual(service.recordedWorkCategories,['Диагностика','Тормоза']);
    assert.equal(service.workEvidence,'recorded_categories_in_closed_booking');
    assert.equal(service.categoriesMayBeIncomplete,true);
    const master=await detail('order',order);
    assert.equal(master.outcome,'cause_found');
    assert.equal(master.billedMinutes,90);
    assert.equal(master.installedPartsCoverage,'unavailable');
    assert.doesNotMatch(JSON.stringify([service,master]),/private fixture|12345|67890/);
    await t.db.query('update orders set amount_confirmed_at=null where id=$1',[order]);
    assert.equal((await detail('order',order)).billedMinutes,null);
    await t.db.query('update service_bookings set ready_at=null where id=$1',[booking]);
    assert.deepEqual((await detail('booking',booking)).recordedWorkCategories,[]);
    await assert.rejects(detail('booking',order),status(404));
    await assert.rejects(report.detail(actor(a.id),{vehicleId:other.id,source:'order',id:order}),status(404));
    await t.db.query('update vehicles set owner_id=$2 where id=$1',[v.id,b.id]);
    await assert.rejects(report.detail(actor(b.id),{vehicleId:v.id,source:'order',id:order}),status(404));
    await assert.rejects(detail('booking',booking),status(404));
  }finally{await t.close();}
});
