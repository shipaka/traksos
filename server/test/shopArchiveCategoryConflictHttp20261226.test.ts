import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('real admin preview exposes category conflict but public search and nonadmin do not',async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const v=ok(await t.api('POST','/api/vehicles',{brand:'DAF',model:'CF 75',year:2010},client.token));
  const body={action:'preview',vehicleId:v.id,category:'brakes',sheet:['1279502','000001']};
  const path='/api/admin/shop/archive';
  const denied=await t.api('POST',path,body,client.token);assert.equal(denied.status,403);assert.equal(denied.body.categoryConflicts,undefined);
  const preview=ok(await t.api('POST',path,body,admin.token));
  assert.deepEqual(preview.categoryConflicts,[{brand:'DAF',article:'1279502',browseCategories:['brakes'],directoryCategory:'suspension'}]);
  assert.equal(preview.list.length,1);assert.deepEqual(preview.current,[]);assert.deepEqual(preview.missing,['000001']);
  assert.equal((await t.db.one<{n:number}>('select count(*)::int as n from shop_vehicle_oe where vehicle_id=$1',[v.id]))?.n,0);
  const publicSearch=ok(await t.api('GET','/api/shop/search?category=brakes&q=1279502',undefined,client.token));
  assert.doesNotMatch(JSON.stringify(publicSearch),/categoryConflicts|directoryCategory/);
 }finally{await t.close();}
});
