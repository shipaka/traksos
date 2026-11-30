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
