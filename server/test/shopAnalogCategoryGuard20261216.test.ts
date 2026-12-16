import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('verified cross-category analogs never reach the customer, including legacy links',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),buyer=await t.login('+79996663947');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const product=async(category:string,name:string,isKit=false)=>ok(await t.api('POST','/api/admin/shop/products',{category,name,isKit,price:100000,stock:5},admin.token));
  const socket=await product('socket','Розетка EBS 7 контактов');
  const cable=await product('cable','Кабель перекидной EBS');
  const other=await product('socket','Розетка EBS проверяемая');
  const bundle=await product('socket','Комплект розеток',true);
  const link=(a:string,b:string,verified:boolean,source='Учебная сверка')=>t.api('POST','/api/admin/shop/products/'+a+'/analogs',{analogId:b,verified,source},admin.token);
  const alternatives=async(id:string)=>ok(await t.api('GET','/api/shop/products/'+id+'/analogs',undefined,buyer.token));
  assert.equal((await link(socket.id,cable.id,true)).status,400);
  assert.equal((await link(socket.id,bundle.id,true)).status,400);
  assert.equal((await link(socket.id,other.id,true,'   ')).status,400);
  assert.equal((await link(socket.id,socket.id.toUpperCase(),true)).status,400);
  ok(await link(socket.id,cable.id,false));
  assert.equal((await alternatives(socket.id)).items.length,0);
  // Simulate older inconsistent data, including an incorrectly verified pair.
  const [first,second]=[socket.id,cable.id].sort();
  await t.db.query('update shop_product_analogs set verified=true where product_id=$1 and analog_id=$2',[first,second]);
  assert.equal((await alternatives(socket.id)).items.length,0);
  assert.equal((await alternatives(cable.id)).items.length,0);
  ok(await link(socket.id,other.id,true));
  const result=await alternatives(socket.id);
  assert.deepEqual(result.items.map((p:any)=>p.id),[other.id]);
  assert.equal(result.compatibilityConfirmed,false);
  // Ordinary retail updates must not discard technical review.
  ok(await t.api('PUT','/api/admin/shop/products/'+other.id,{price:99000,stock:4},admin.token));
  assert.deepEqual((await alternatives(socket.id)).items.map((p:any)=>p.id),[other.id]);
  // Identity changes require a fresh review even within the same category.
  ok(await t.api('PUT','/api/admin/shop/products/'+other.id,{article:'NEW-ART-1'},admin.token));
  assert.equal((await alternatives(socket.id)).items.length,0);
  ok(await link(socket.id,other.id,true));
  assert.equal((await alternatives(socket.id)).items.length,1);
  // A later catalog correction cannot make a cross-category pair public.
  await t.db.query("update shop_products set category='plug' where id=$1",[other.id]);
  assert.equal((await alternatives(socket.id)).items.length,0);
  assert.equal((await alternatives(other.id)).items.length,0);
  assert.equal((await t.api('POST','/api/admin/shop/products/'+socket.id+'/analogs',{analogId:other.id,source:'Учебный источник',verified:true},buyer.token)).status,403);
 }finally{await t.close();}
});
