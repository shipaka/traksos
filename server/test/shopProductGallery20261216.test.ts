import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
// Known RGB/RGBA, noninterlaced fixture; not a product photograph.
const imageDataUrl='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';
test('gallery requires moderation and rights, and identity edits withdraw old images',{timeout:60000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),buyer=await t.login('+79996663950');
  const p=ok(await t.api('POST','/api/admin/shop/products',{category:'light',name:'Учебный фонарь',brand:'TEST',article:'L-GALLERY',price:100000,stock:5},admin.token));
  const path='/api/admin/shop/products/'+p.id+'/gallery',pub='/api/shop/products/'+p.id+'/gallery';
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const body={angle:'connector',imageDataUrl,sourceNote:'Учебный снимок',rightsNote:'Собственная тестовая фотография',rightsConfirmed:true};
  assert.equal((await t.api('POST',path,body,buyer.token)).status,403);
  assert.equal((await t.api('POST',path,{...body,rightsConfirmed:false},admin.token)).status,400);
  const a=ok(await t.api('POST',path,body,admin.token)).item;
  assert.equal(a.state,'pending');
  assert.equal((await t.api('POST',path,body,admin.token)).status,409);
  const read=async()=>ok(await t.api('GET',pub,undefined,buyer.token)).items;
  const raw=()=>fetch(t.base+pub+'/'+a.id);
  assert.deepEqual(await read(),[]);
  assert.equal((await raw()).status,404);
  assert.equal((await t.api('GET',path,undefined,buyer.token)).status,403);
  const review={expectedRevision:a.revision,state:'published',identityConfirmed:true,rightsConfirmed:true};
  assert.equal((await t.api('PUT',path+'/'+a.id,{...review,identityConfirmed:false},admin.token)).status,400);
  const published=ok(await t.api('PUT',path+'/'+a.id,review,admin.token)).item;
  assert.equal((await t.api('PUT',path+'/'+a.id,review,admin.token)).status,409);
  const items=await read();
  assert.equal(items.length,1);assert.equal(items[0].angle,'connector');assert.equal('sourceNote' in items[0],false);
  const photo=await raw();assert.equal(photo.status,200);assert.equal(photo.headers.get('content-type'),'image/png');assert.equal(photo.headers.get('cache-control'),'no-store');
  await photo.arrayBuffer();
  ok(await t.api('PUT','/api/admin/shop/products/'+p.id,{price:110000,stock:4},admin.token));
  assert.equal((await read()).length,1);
  ok(await t.api('PUT','/api/admin/shop/products/'+p.id,{article:'L-CHANGED'},admin.token));
  assert.deepEqual(await read(),[]);assert.equal((await raw()).status,404);
  const withdrawn=ok(await t.api('GET',path,undefined,admin.token)).items[0];
  assert.equal(withdrawn.state,'withdrawn');assert.notEqual(withdrawn.revision,published.revision);
  assert.equal((await t.api('PUT',path+'/'+a.id,{...review,expectedRevision:published.revision},admin.token)).status,409);
  const remove=path+'/'+a.id+'/remove';
  assert.equal((await t.api('POST',remove,{expectedRevision:withdrawn.revision,reason:'Учебное удаление'},buyer.token)).status,403);
  assert.equal((await t.api('POST',remove,{expectedRevision:published.revision,reason:'Учебное удаление'},admin.token)).status,409);
  assert.equal((await t.api('POST',remove,{expectedRevision:withdrawn.revision,reason:' '},admin.token)).status,400);
  ok(await t.api('POST',remove,{expectedRevision:withdrawn.revision,reason:'Учебное удаление'},admin.token));
  assert.deepEqual(ok(await t.api('GET',path,undefined,admin.token)).items,[]);
 }finally{await t.close();}
});
