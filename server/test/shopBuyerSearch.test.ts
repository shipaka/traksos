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
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'КамАЗ',model:'54901',year:2022},client.token));
    const scope='vehicleId='+vehicle.id;
    assert.equal((await find(scope)).total,0);
    const body={target:{kind:'vehicle',id:vehicle.id},productIds:[first.items[0].id]};
    const review=(action:string,revision?:string)=>t.api('POST','/api/admin/shop/fitments',
      {...body,action,revision,evidence:'Учебный каталог'},admin.token);
    const preview=ok(await review('preview'));
    ok(await review('confirm',preview.revision));
    assert.equal((await review('confirm',preview.revision)).status,409);
    const scoped=await find(scope+'&category=light');
    assert.equal(scoped.total,1);
    assert.equal(scoped.items[0].fitConfirmed,true);
    assert.equal(scoped.items[0].id,first.items[0].id);
    assert.equal((await find('')).total,3);
    ok(await review('remove',ok(await review('preview')).revision));
    assert.equal((await find(scope)).total,0);
    const oe=ok(await t.api('POST','/api/admin/shop/products',{name:'Задняя фара',article:'OE-87304',stock:1,
      category:'light',brand:'КамАЗ',price:210000,active:true},admin.token));
    const exact=async(extra='')=>ok(await t.api('GET','/api/shop/search?category=light&q=OE87304'+extra,undefined,client.token));
    ok(await t.api('POST','/api/admin/shop/products/'+oe.id+'/analogs',
      {analogId:first.items[0].id,source:'Тест каталога',verified:true},admin.token));
    assert.equal((await exact()).total,2);
    assert.equal((await exact('&'+scope)).total,0);
    const mark=(action:string,revision?:string)=>t.api('POST','/api/admin/shop/fitments',
      {...body,productIds:[oe.id],original:true,action,revision,evidence:'Учебный заводской номер'},admin.token);
    ok(await mark('confirm',ok(await mark('preview')).revision));
    assert.equal(ok(await mark('preview')).current[0].is_original,true);
    assert.equal((await exact('&'+scope)).total,1);
    ok(await mark('remove',ok(await mark('preview')).revision));
    assert.equal((await exact('&'+scope)).total,0);
  }finally{await t.close();}
});
