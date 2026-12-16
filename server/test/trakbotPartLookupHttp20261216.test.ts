import assert from 'node:assert/strict';
import test from 'node:test';
import { setup, ok } from './helpers.ts';

test('TrakBot parts: customer-only, reviewed exact article, no model/supplier call, shop gate respected',async()=>{
 const t=await setup();
 const originalFetch=globalThis.fetch;
 try{
  const c=await t.login('+79997774501','client');
  const master=await t.login('+79997774502','master');
  const admin=await t.login('+79990000001');
  const path='/api/trakbot/parts/lookup';
  const ask=(body:unknown,token=c.token)=>t.api('POST',path,body,token);
  globalThis.fetch=(async (input,init)=>{
   const u=new URL(input instanceof Request?input.url:input);
   assert.ok(['127.0.0.1','localhost','[::1]'].includes(u.hostname),'must not contact AI or supplier');
   return originalFetch(input,init);
  }) as typeof fetch;
  assert.equal((await ask({query:'TRKTEST-101'},master.token)).status,403);
  assert.equal((await ask({query:'TRKTEST-101',vin:'would-not-be-used'})).status,400);
  const api='/api/admin/shop/catalog';
  const items=[
   {article:'TRKTEST-101',brand:'TestBrand',name:'Датчик скорости',category:'other'},
   {article:'TRKTEST-1019',brand:'TestBrand',name:'Датчик скорости соседний',category:'other'},
  ];
  ok(await t.api('POST',api+'/import',{sourceNote:'synthetic catalog only',rightsConfirmed:true,dryRun:false,rows:items},admin.token));
  const remote=ok(await t.api('GET',api+'?q=TRKTEST-101',undefined,admin.token)).items as Array<{id:string;article:string}>;
  const exact=remote.find(x=>x.article===items[0].article);
  assert.ok(exact);
  await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token).then(ok);
  assert.equal(ok(await ask({query:'TRKTEST-101'})).status,'not_found');
  ok(await t.api('POST',api+'/'+exact.id+'/review',{reviewed:true},admin.token));
  const result=ok(await ask({query:'TRKTEST-101'}));
  assert.equal(result.status,'match');
  assert.deepEqual(result.items,[{article:'TRKTEST-101',manufacturer:'TestBrand',title:'Датчик скорости',make:'',model:'',referenceOnly:true}]);
  assert.match(result.message,/наличие и цена не подтверждены/);
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:false},admin.token));
  assert.equal(ok(await ask({query:'TRKTEST-101'})).status,'not_found');
 }finally{
  globalThis.fetch=originalFetch;
  await t.close();
 }
});
