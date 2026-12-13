import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('admin user order history prioritizes active work and exposes archive pages; blocking requires audited reason',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001');
  const client=await t.login('+79997809521');
  const root=ok(await t.api('POST','/api/orders',{service:'electric',zoneId:'spb',description:'Старая активная заявка'},client.token)).order;
  await t.db.query("update orders set status='working',created_at='2026-01-01T00:00:00Z' where id=$1",[root.id]);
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
  const first=ok(await t.api('GET',card+'/orders?role=client&offset=0',undefined,admin.token));
  assert.equal(first.total,202);assert.equal(first.items.length,50);assert.equal(first.items[0].id,root.id);assert.equal(first.nextOffset,50);
  const all=[...first.items];
  for(let offset=50;offset<=200;offset+=50){
    const page=ok(await t.api('GET',card+'/orders?role=client&offset='+offset,undefined,admin.token));
    assert.equal(page.items.length,offset===200?2:50);assert.equal(page.nextOffset,offset===200?null:offset+50);all.push(...page.items);
  }
  assert.equal(new Set(all.map(x=>x.id)).size,202);
  assert.equal(ok(await t.api('GET',card,undefined,admin.token)).asClient[0].id,root.id);
  assert.equal((await t.api('GET',card+'/orders?role=client',undefined,client.token)).status,403);
  assert.equal((await t.api('GET',card+'/orders?role=invalid',undefined,admin.token)).status,400);
  assert.equal((await t.api('POST',card+'/block',{blocked:true,reason:'   '},admin.token)).status,400);
  assert.equal((await t.db.one<{status:string}>('select status from users where id=$1',[client.id]))?.status,'active');
  ok(await t.api('POST',card+'/block',{blocked:true,reason:'  Проверка причины  '},admin.token));
  const audit=await t.db.one<{data:{reason:string}}>("select data from audit_log where target=$1 and action='user.block' order by id desc limit 1",[client.id]);
  assert.equal(audit?.data.reason,'Проверка причины');
  ok(await t.api('POST',card+'/block',{blocked:false},admin.token));
 }finally{await t.close();}
});
