import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';

test('shop ranks full articles before text matches and filters stock before paging',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'), client=await t.login('+79997111124','client');
    for(const [name,article,stock] of [
      ['Адаптер для ZX78123','ABC-777',3],
      ['Фонарь левый','ZX-78 123',0],
      ['Фонарь правый','ZX.78123',2],
    ] as const){
      ok(await t.api('POST','/api/admin/shop/products',{name,article,stock,category:'light',
        brand:'Тест',price:20000,active:true},admin.token));
    }
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    ok(await t.api('POST','/api/admin/shop/products',{name:'Набор дорожный',isKit:true,
      category:'other',price:30000,stock:1,active:true},admin.token));
    ok(await t.api('POST','/api/admin/shop/products',{name:'Устройство Тест TS901',category:'traksos',price:10000,stock:1,active:true},admin.token));
    const own=async(category:string)=>ok(await t.api('GET','/api/shop/search?q=TS901&category='+category,undefined,client.token));
    assert.equal((await own('traksos')).total,1);
    assert.equal((await own('all')).total,0);
    const find=async(params:string)=>ok(await t.api('GET','/api/shop/search?q=zx78123&limit=1&'+params,undefined,client.token));
    assert.equal((await find('')).total,3);
    const first=await find('inStock=1');
    assert.equal(first.total,2);
    assert.equal(first.items[0].article,'ZX.78123');
    assert.equal((await find('inStock=1&page=1')).items[0].article,'ABC-777');
    assert.equal((await find('category=brakes')).total,0);
    const search=async(q:string)=>ok(await t.api('GET','/api/shop/search?includeKits=1&q='+encodeURIComponent(q),undefined,client.token));
    assert.ok((await search('фонари')).items.some((item:any)=>item.article==='ZX.78123'));
    assert.ok((await search('набор дорожный')).items.some((item:any)=>item.isKit));
  }finally{await t.close();}
});
