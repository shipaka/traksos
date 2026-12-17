import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
// Synthetic test pixel, not a product photograph.
const imageDataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
test('only actual buyer can submit a received line; moderation and withdrawal control publication',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),buyer=await t.login('+79996663951'),stranger=await t.login('+79996663952');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const product=ok(await t.api('POST','/api/admin/shop/products',{category:'light',name:'Учебный фонарь',brand:'TEST',article:'L-BUYER',price:100000,stock:5},admin.token));
  const order=ok(await t.api('POST','/api/shop/orders',{items:[{productId:product.id,qty:1}],delivery:'pickup'},buyer.token));
  const path='/api/shop/orders/'+order.id+'/products/'+product.id+'/photo-submissions',queue='/api/admin/shop/photo-submissions',gallery='/api/shop/products/'+product.id+'/gallery';
  const body={angle:'connector',imageDataUrl,consentVersion:'buyer-photo-v1',ownPhoto:true,consentToPublish:true,noPersonalData:true};
  const upload=(token=buyer.token,payload=body)=>t.api('POST',path,payload,token);
  const photos=async()=>ok(await t.api('GET',gallery,undefined,buyer.token)).items;
  assert.equal((await upload()).status,409);
  assert.equal((await upload(stranger.token)).status,404);
  for(const status of ['confirmed','ready','done'])ok(await t.api('POST','/api/admin/shop/orders/'+order.id+'/status',{status},admin.token));
  assert.equal((await upload(buyer.token,{...body,consentToPublish:false})).status,400);
  const submitted=ok(await upload());
  assert.equal(submitted.rewardEnabled,false);const row=submitted.item;
  assert.equal(row.state,'pending');assert.equal((await upload()).status,409);
  assert.deepEqual(await photos(),[]);
  assert.equal((await t.api('GET',queue,undefined,buyer.token)).status,403);
  const list=ok(await t.api('GET',queue,undefined,admin.token)).items;
  assert.equal(list.length,1);assert.equal('authorId' in list[0],false);
  assert.equal((await fetch(t.base+queue+'/'+row.id+'/image',{headers:{authorization:'Bearer '+stranger.token}})).status,403);
  const review={expectedRevision:row.revision,decision:'accepted',identityConfirmed:true,rightsConfirmed:true,privacyConfirmed:true,reason:'Проверено в учебном сценарии'};
  assert.equal((await t.api('PUT',queue+'/'+row.id,{...review,privacyConfirmed:false},admin.token)).status,400);
  const accepted=ok(await t.api('PUT',queue+'/'+row.id,review,admin.token));
  assert.equal(accepted.item.state,'accepted');assert.equal(accepted.rewardEnabled,false);
  const published=await photos();assert.equal(published.length,1);
  assert.equal('authorId' in published[0],false);
  assert.equal((await t.api('PUT',queue+'/'+row.id,review,admin.token)).status,409);
  const withdraw='/api/shop/photo-submissions/'+row.id+'/withdraw';
  assert.equal((await t.api('POST',withdraw,{},stranger.token)).status,404);
  ok(await t.api('POST',withdraw,{},buyer.token));
  const withdrawnRevision=(await t.db.one<{revision:string}>('select revision from shop_gallery_submissions where id=$1',[row.id]))!.revision;
  const repeated=await Promise.all([t.api('POST',withdraw,{},buyer.token),t.api('POST',withdraw,{},buyer.token)]);
  assert.deepEqual(repeated.map(ok),[{withdrawn:true},{withdrawn:true}]);
  assert.equal((await t.db.one<{revision:string}>('select revision from shop_gallery_submissions where id=$1',[row.id]))!.revision,withdrawnRevision);
  assert.equal((await t.db.one<{n:number}>("select count(*)::int as n from audit_log where action='shop.buyer_photo_withdraw' and target=$1",[row.id]))!.n,1);

  assert.deepEqual(await photos(),[]);
  assert.equal((await fetch(t.base+gallery+'/'+published[0].id)).status,404);
  const mine=ok(await t.api('GET','/api/shop/photo-submissions/mine',undefined,buyer.token)).items;
  assert.equal(mine[0].state,'withdrawn');
  assert.equal((await t.db.one<{image:unknown}>('select image from shop_gallery_submissions where id=$1',[row.id]))?.image,null);
  ok(await t.api('PUT','/api/admin/shop/products/'+product.id,{article:'CHANGED'},admin.token));
  assert.equal((await upload()).status,409);
 }finally{await t.close();}
});
