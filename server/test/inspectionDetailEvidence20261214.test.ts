import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('assigned inspection detail: identity, exact result event and unchanged partner scope',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const owner=await t.login('+79996667231');
    const partner=await t.login('+79996667232','insurer');
    const outsider=await t.login('+79996667233','insurer');
    const vehicle=ok(await t.api('POST','/api/vehicles',{
      brand:'Volvo',model:'FH',year:2022,plate:'А931ВС178',vin:'YV2RT40A0NB123456'
    },owner.token));
    const request=ok(await t.api('POST','/api/vehicle-service-requests',{
      vehicleId:vehicle.id,kind:'inspection',comment:'Учебный техосмотр'
    },owner.token));
    await t.db.query("update vehicle_service_requests set assigned_to=$1,status='sent_to_partner' where id=$2",[partner.id,request.id]);
    const path='/api/insurer/inspections/'+request.id;
    const active=ok(await t.api('GET',path,undefined,partner.token));
    assert.equal(active.year,2022);
    assert.equal(active.vin,'YV2RT40A0NB123456');
    assert.equal(active.result_at,null);
    assert.equal((await t.api('GET',path,undefined,outsider.token)).status,404);
    assert.equal((await t.api('GET',path,undefined,owner.token)).status,403);
    const queue=ok(await t.api('GET','/api/insurer/inspections',undefined,partner.token));
    const row=queue.find((r:{id:string})=>r.id===request.id);
    assert.ok(row);
    assert.equal(Object.hasOwn(row,'vin'),false);
    await t.db.query("update vehicle_service_requests set status='completed',staff_note='Учебный результат' where id=$1",[request.id]);
    // The test fixture explicitly records two matching events and a later
    // update. Neither a later note edit nor another status is the result date.
    await t.db.query("delete from vehicle_service_request_events where request_id=$1",[request.id]);
    const missing=ok(await t.api('GET',path,undefined,partner.token));
    assert.equal(missing.result_at,null);
    await t.db.query(`insert into vehicle_service_request_events(request_id,status,changed_at)
      values ($1,'sent_to_partner','2026-12-10T09:00:00Z'),
      ($1,'completed','2026-12-11T09:00:00Z'),
      ($1,'completed','2026-12-12T09:00:00Z')`,[request.id]);
    const done=ok(await t.api('GET',path,undefined,partner.token));
    assert.equal(new Date(done.result_at).toISOString(),'2026-12-11T09:00:00.000Z');
    assert.equal(done.status,'completed');
    await t.db.query("update vehicle_service_requests set assigned_to=$1 where id=$2",[outsider.id,request.id]);
    assert.equal((await t.api('GET',path,undefined,partner.token)).status,404);
    assert.equal(ok(await t.api('GET',path,undefined,outsider.token)).vin,'YV2RT40A0NB123456');
  }finally{await t.close();}
});
