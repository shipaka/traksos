import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('live technical filters match known exact values before pagination',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),buyer=await t.login('+79996663949');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const product=async(name:string,attributes:Record<string,unknown>|null,category='light')=>{
   const p=ok(await t.api('POST','/api/admin/shop/products',{category,name,price:100000,stock:5},admin.token));
   if(attributes)ok(await t.api('PUT','/api/admin/shop/products/'+p.id+'/technical-specs',{expectedRevision:null,attributes,sourceNote:'Учебный источник'},admin.token));
   return p;
  };
  const a=await product('Учебный фильтр А',{voltages:[12,24],contactCount:7,connection:'connector',side:'right'});
  const b=await product('Учебный фильтр Б',{voltages:[24],contactCount:7,connection:'connector',side:'right'});
  await product('Учебный фильтр В',{voltages:[12],contactCount:7,connection:'connector',side:'right'});
  await product('Учебный фильтр Г',{voltages:[24],contactCount:15,connection:'connector',side:'right'});
  await product('Учебный фильтр Д',null);
  await product('Учебный фильтр Е',{voltages:[24],contactCount:7});
  const search=async(query:string)=>ok(await t.api('GET','/api/shop/search?q='+encodeURIComponent('Учебный фильтр')+'&category=light&'+query,undefined,buyer.token));
  const filter='voltage=24&contactCount=7&connection=connector&side=right';
  const page0=await search(filter+'&limit=1&page=0'),page1=await search(filter+'&limit=1&page=1');
  assert.equal(page0.technicalFilterVersion,1);
  assert.equal(page0.total,2);assert.equal(page1.total,2);
  assert.deepEqual(new Set([...page0.items,...page1.items].map((p:any)=>p.id)),new Set([a.id,b.id]));
  assert.equal((await search('')).total,6);
  assert.equal((await search('voltage=24')).total,4);
  assert.equal((await search('side=left')).total,0);
  assert.equal((await t.api('GET','/api/shop/search?contactCount=0',undefined,buyer.token)).status,400);
  assert.equal((await t.api('GET','/api/shop/search?connection=invalid',undefined,buyer.token)).status,400);
  ok(await t.api('PUT','/api/admin/shop/products/'+a.id,{article:'CHANGED'},admin.token));
  assert.equal((await search(filter)).total,1);
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:false},admin.token));
  assert.equal((await search(filter)).total,0);
 }finally{await t.close();}
});
