import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('CRM order pages keep active work first and do not mix client and performer records',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  const client=await t.login('+79997809521');
  const performer=await t.login('+79997809522');
  const root=ok(await t.api('POST','/api/orders',{service:'electric',zoneId:'spb',description:'Старая активная заявка'},client.token)).order;
  await t.db.query("update orders set status='working',performer_id=$2,created_at='2026-01-01T00:00:00Z' where id=$1",[root.id,performer.id]);
  await t.db.query(`insert into orders(client_id,created_by,vehicle_id,service,is_sos,problem,description,address,lat,lng,
      zone_id,night,group_trip,tier,brand,estimate,payment_method,client_fee_pct,destination,cargo,loaded,driver_on_site,
      discount_amount,discount_reason,model,year,site,status,owner_note,
      commission_pct_override,location_region,verified_only,created_at)
      select client_id,created_by,vehicle_id,service,is_sos,problem,description,address,lat,lng,
      zone_id,night,group_trip,tier,brand,estimate,payment_method,client_fee_pct,destination,cargo,loaded,driver_on_site,
      discount_amount,discount_reason,model,year,site,'completed',owner_note,
      commission_pct_override,location_region,verified_only,'2026-11-01T00:00:00Z'::timestamptz
      from orders cross join generate_series(1,201) where id=$1`,[root.id]);
  const card='/api/admin/users/'+client.id;
  const as=(role:string,offset:number)=>t.api('GET',card+'/orders?role='+role+'&offset='+offset,undefined,admin.token);
  const first=ok(await as('client',0));
  assert.equal(first.total,202);assert.equal(first.items.length,50);assert.equal(first.items[0].id,root.id);
  assert.equal(first.items[0].status,'working');assert.equal(first.nextOffset,50);
  assert.ok(first.items.slice(1).every((x:any)=>x.status==='completed'));
  assert.ok(!('address' in first.items[0]));
  const pages=await Promise.all([50,100,150,200].map(async offset=>ok(await as('client',offset))));
  assert.deepEqual(pages.map(p=>p.items.length),[50,50,50,2]);
  assert.equal(pages.at(-1)?.nextOffset,null);
  assert.equal(new Set([first,...pages].flatMap(p=>p.items.map((x:any)=>x.id))).size,202);
  assert.equal(ok(await as('performer',0)).total,0);
  const executor=ok(await t.api('GET','/api/admin/users/'+performer.id+'/orders?role=performer',undefined,admin.token));
  assert.equal(executor.total,1);assert.equal(executor.items[0].id,root.id);
  const old=ok(await t.api('GET',card,undefined,admin.token));
  assert.equal(old.asClient.length,200,'old card shape is unchanged');
  assert.equal((await t.api('GET',card+'/orders?role=client',undefined,client.token)).status,403);
  assert.equal((await as('invalid',0)).status,400);
  assert.equal((await as('client',-1)).status,400);
  assert.equal((await t.api('GET','/api/admin/users/00000000-0000-4000-8000-000000000001/orders?role=client',undefined,admin.token)).status,404);
 }finally{await t.close();}
});
