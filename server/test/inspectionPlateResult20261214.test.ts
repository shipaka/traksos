import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {VehicleServiceRequests} from '../src/services/vehicleServiceRequests.ts';
import type {AuthUser} from '../src/http/router.ts';

test('full plate aliases and exact inspection result retain authorized scope', {timeout:60000},async()=>{
 const t=await setup();
 try{
  const owner=await t.login('+79996667301');
  const otherOwner=await t.login('+79996667302');
  const p=await t.login('+79996667303');
  const other=await t.login('+79996667304');
  await t.db.query("update users set roles=array['inspection_operator']::text[] where id=any($1::uuid[])",[[p.id,other.id]]);
  const actor=async(id:string)=>{
   const u=await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[id]);
   assert.ok(u);return u;
  };
  const operator=await actor(p.id),outsider=await actor(other.id);
  const svc=new VehicleServiceRequests(t.db);
  const vehicle=async(ownerId:string,plate:string,vin:string)=>{
   const row=await t.db.one<{id:string}>(`insert into vehicles(owner_id,brand,model,year,plate,vin)
    values ($1,'DAF','XF',2022,$2,$3) returning id`,[ownerId,plate,vin]);
   assert.ok(row);return row.id;
  };
  const v=await vehicle(owner.id,'А123ВС78','XTEST000000000001');
  const v2=await vehicle(otherOwner.id,'A123BC78','XTEST000000000002');
  const v3=await vehicle(owner.id,'А124ВС78','XTEST000000000003');
  // The queue also searches request IDs. Use deterministic IDs without the
  // plate fragment '123' so that this partial-plate assertion cannot match a random UUID.
  const request=async(ownerId:string,vehicleId:string,assigned:string,requestId:string)=>{
   const row=await t.db.one<{id:string}>(`insert into vehicle_service_requests(id,owner_id,requested_by,vehicle_id,kind,assigned_to,status)
     values ($4,$1,$1,$2,'inspection',$3,'sent_to_partner') returning id`,[ownerId,vehicleId,assigned,requestId]);
   assert.ok(row);return row.id;
  };
  const id=await request(owner.id,v,p.id,'c0a57e11-1111-4111-8111-000000000001'),outside=await request(otherOwner.id,v2,other.id,'c0a57e11-1111-4111-8111-000000000002');
  const reassignmentId=await request(owner.id,v3,p.id,'c0a57e11-1111-4111-8111-000000000003');
  for(const q of ['A123BC78','а123вс78',' a 123 bc 78 ','А123BC78']){
   const page=await svc.inspectionPage(operator,'active',1,q);
   assert.deepEqual(page.items.map(row=>row.id),[id]);
   assert.equal(page.active,1);
   assert.ok(!('vin' in page.items[0]),'Queue must not add VIN to its projection');
   assert.ok(!('result_at' in page.items[0]));
  }
  assert.deepEqual((await svc.inspectionPage(outsider,'active',1,'А123ВС78')).items.map(row=>row.id),[outside]);
  assert.equal((await svc.inspectionPage(operator,'active',1,'%')).items.length,0);
  assert.equal((await svc.inspectionPage(operator,'active',1,'DAF')).items.length,2);
  assert.equal((await svc.inspectionPage(operator,'active',1,'123')).items.length,1);
  const path='/api/insurer/inspections/'+id;
  const get=async(token=p.token)=>ok(await t.api('GET',path,undefined,token));
  const detail=await get();
  assert.equal((await t.api('GET',path,undefined,owner.token)).status,403);
  assert.equal((await t.api('GET',path,undefined,other.token)).status,404);
  const list=ok(await t.api('GET','/api/insurer/inspections',undefined,p.token));
  const listRow=list.find((r:{id:string})=>r.id===id);
  assert.ok(listRow);assert.ok(!Object.hasOwn(listRow,'vin')&&!Object.hasOwn(listRow,'result_at'));
  assert.equal(detail.vin,'XTEST000000000001');assert.equal(detail.year,2022);
  assert.equal(detail.result_at,null);
  await assert.rejects(()=>svc.inspectionDetail(outsider,id));
  await svc.updateInspection(operator,id,'completed','Учебный результат');
  const event=await t.db.one<{changed_at:Date|string}>(`select changed_at from vehicle_service_request_events
   where request_id=$1 and status='completed' order by changed_at asc limit 1`,[id]);
  assert.ok(event,'Completion must have its own recorded event');
  const completed=await get();
  assert.equal(completed.status,'completed');
  const expectedMs=event.changed_at instanceof Date?event.changed_at.getTime():Date.parse(event.changed_at);
  assert.ok(Number.isFinite(expectedMs),'recorded event timestamp must be valid');
  assert.ok(typeof completed.result_at==='string','HTTP projects an ISO timestamp');
  assert.equal(Date.parse(completed.result_at),expectedMs);
  assert.equal((await svc.inspectionPage(operator,'history',1,'a123bc78')).items[0].id,id);
  await t.db.query('delete from vehicle_service_request_events where request_id=$1',[id]);
  assert.equal((await get()).result_at,null,'No event must not invent a timestamp for legacy records');
  await t.db.query(`insert into vehicle_service_request_events(request_id,status,changed_at) values
    ($1,'rejected','2025-01-01T10:00:00Z'),
    ($1,'completed','2025-02-01T10:00:00Z'),
    ($1,'completed','2025-03-01T10:00:00Z')`,[id]);
  assert.equal(new Date((await get()).result_at).toISOString(),'2025-02-01T10:00:00.000Z');
  // Simulate an assignment update separately from terminal results. Do not
  // fabricate a completed→rejected transition that the workflow forbids.
  const reassignedPath='/api/insurer/inspections/'+reassignmentId;
  assert.equal((await t.api('GET',reassignedPath,undefined,p.token)).status,200);
  assert.equal((await t.api('GET',reassignedPath,undefined,other.token)).status,404);
  await t.db.query('update vehicle_service_requests set assigned_to=null where id=$1',[reassignmentId]);
  assert.equal((await t.api('GET',reassignedPath,undefined,p.token)).status,404);
  assert.equal((await t.api('GET',reassignedPath,undefined,other.token)).status,404);
  await t.db.query('update vehicle_service_requests set assigned_to=$2 where id=$1',[reassignmentId,other.id]);
  assert.equal((await t.api('GET',reassignedPath,undefined,p.token)).status,404);
  const reassigned=ok(await t.api('GET',reassignedPath,undefined,other.token));
  assert.equal(reassigned.vin,'XTEST000000000003');
  assert.equal(reassigned.status,'sent_to_partner');
  assert.equal(reassigned.result_at,null);
  // Independently exercise a rejected request through the real service transition.
  await svc.updateInspection(outsider,outside,'rejected','Учебная причина отказа');
  await t.db.query(`insert into vehicle_service_request_events(request_id,status,changed_at)
    values ($1,'rejected','2025-01-01T10:00:00Z')`,[outside]);
  const rejected=ok(await t.api('GET','/api/insurer/inspections/'+outside,undefined,other.token));
  assert.equal(rejected.status,'rejected');
  assert.equal(new Date(rejected.result_at).toISOString(),'2025-01-01T10:00:00.000Z');
 }finally{await t.close();}
});
