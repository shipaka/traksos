import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('inspection detail exposes only assigned vehicle and recorded terminal evidence', {timeout:60000},async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79996667211');
  const assigned=await t.login('+79996667212');
  const outsider=await t.login('+79996667213');
  await t.db.query("update users set roles=array['inspection_operator']::text[] where id in ($1,$2)",[assigned.id,outsider.id]);
  const vehicle=await t.db.one<{id:string}>(`insert into vehicles(owner_id,brand,model,year,plate,vin)
    values ($1,'Volvo','FH',2022,'QA-INS-1','YV2TEST0000000001') returning id`,[owner.id]);
  assert.ok(vehicle);
  const request=await t.db.one<{id:string}>(`insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind,assigned_to,status,comment)
    values ($1,$1,$2,'inspection',$3,'sent_to_partner','Учебный техосмотр') returning id`,[owner.id,vehicle.id,assigned.id]);
  assert.ok(request);
  const path='/api/insurer/inspections/'+request.id;
  const get=async()=>ok(await t.api('GET',path,undefined,assigned.token));
  const active=await get();
  assert.equal(active.year,2022);
  assert.equal(active.vin,'YV2TEST0000000001');
  assert.equal(active.result_at,null);
  assert.equal((await t.api('GET',path,undefined,outsider.token)).status,404);
  assert.equal((await t.api('GET',path,undefined,owner.token)).status,403);
  const queue=ok(await t.api('GET','/api/insurer/inspections/page',undefined,assigned.token));
  const listed=queue.items.find((row:{id:string})=>row.id===request.id);
  assert.ok(listed);
  assert.equal(Object.hasOwn(listed,'vin'),false);
  // Distinguish a recorded terminal event from a later metadata update.
  await t.db.query("update vehicle_service_requests set status='completed',staff_note='Учебный результат',updated_at='2026-12-11T12:00:00Z' where id=$1",[request.id]);
  await t.db.query("update vehicle_service_request_events set changed_at='2026-12-10T12:00:00Z' where request_id=$1 and status='completed'",[request.id]);
  const completed=await get();
  assert.equal(completed.status,'completed');
  assert.equal(Date.parse(completed.result_at),Date.parse('2026-12-10T12:00:00Z'));
  assert.notEqual(Date.parse(completed.updated_at),Date.parse(completed.result_at));
  // A legacy row lacking the terminal event must not fabricate a timestamp.
  await t.db.query("delete from vehicle_service_request_events where request_id=$1 and status='completed'",[request.id]);
  assert.equal((await get()).result_at,null);
  await t.db.query("update vehicle_service_requests set assigned_to=$2 where id=$1",[request.id,outsider.id]);
  assert.equal((await t.api('GET',path,undefined,assigned.token)).status,404);
 }finally{await t.close();}
});
