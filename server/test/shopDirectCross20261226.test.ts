import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {ShopService} from '../src/services/shop.ts';
import {createOriginalLookup} from '../src/services/shopOriginals.ts';

test('exact stored replacement in a selected vehicle is discoverable without a supplier request',async()=>{
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'), client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const vehicle=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2013},client.token));
    const other=ok(await t.api('POST','/api/vehicles',{brand:'MAN',model:'TGX',year:2013},client.token));
    const sku=async(category:string,article:string,brand:string,stock:number)=>ok(await t.api('POST','/api/admin/shop/products',{category,article,brand,name:'Учебный аналог',price:160000,stock},admin.token));
    const fit=async(ids:string[],id=vehicle.id)=>{
      const body={target:{kind:'vehicle',id},productIds:ids,original:false};
      const path='/api/admin/shop/fitments';
      const preview=ok(await t.api('POST',path,{...body,action:'preview'},admin.token));
      ok(await t.api('POST',path,{...body,action:'confirm',revision:preview.revision,evidence:'Учебный источник'},admin.token));
    };
    const part=await sku('light','123-003','DT',2);
    const unreviewed=await sku('light','123-003','DT',2);
    const noStock=await sku('light','123-003','DT',0);
    const wrongBrand=await sku('light','123-003','OTHER',2);
    const wrongCategory=await sku('fuel','123-003','DT',2);
    await fit([part.id,noStock.id,wrongBrand.id,wrongCategory.id]);
    await fit([unreviewed.id],other.id);
    const calls:string[]=[];
    const lookup=createOriginalLookup({search:async n=>{calls.push(n);return []},withCrosses:async id=>{calls.push(id);return []}});
    const shop=new ShopService(t.db,null!,t.app.settings,lookup);
    const search=(q:string,target=vehicle.id,inStock=false)=>shop.search(q,'light',0,24,{},inStock,true,{kind:'vehicle',id:target});
    const control=await search('DT 123-003',vehicle.id,true);
    assert.deepEqual(control.items.map(p=>p.id),[part.id]);
    const result=await search('DT 123-003');
    assert.deepEqual(result.items.map(p=>[p.id,p.brand,p.article,p.price,p.fitConfirmed]),[[part.id,'DT','123-003',160000,true]]);
    assert.equal('oeKind' in result.items[0]&&result.items[0].oeKind,'cross');
    assert.deepEqual((await search('DT 123-003',other.id)).items.map(p=>p.id),[unreviewed.id]);
    assert.deepEqual((await search('DT 123003')).items.map(p=>p.id),[part.id]);
    assert.deepEqual(new Set((await search('123-003')).items.map(p=>p.id)),new Set([part.id,wrongBrand.id]));
    assert.deepEqual((await search('DT 123-0031')).items,[]);
    assert.deepEqual((await search('Учебный аналог')).items,[]);
    assert.deepEqual(calls,[]);
    // True OE lookup remains available with a separate verified original;
    // the directly matched replacement must not itself become a seed.
    const original=await sku('light','123-003','OEM',2);
    const body={target:{kind:'vehicle',id:vehicle.id},productIds:[original.id],original:true};
    const path='/api/admin/shop/fitments';
    const preview=ok(await t.api('POST',path,{...body,action:'preview'},admin.token));
    ok(await t.api('POST',path,{...body,action:'confirm',revision:preview.revision,evidence:'Учебный оригинал'},admin.token));
    const combined=await search('123-003');
    assert.deepEqual(new Set(combined.items.map(p=>p.id)),new Set([part.id,wrongBrand.id,original.id]));
    assert.deepEqual(calls,['123-003']);
    const raced:typeof lookup=async (input,known)=>{
      const output=await lookup(input,known);
      await t.db.query('delete from shop_fitments where vehicle_id=$1 and product_id=$2',[vehicle.id,part.id]);
      return output;
    };
    const raceShop=new ShopService(t.db,null!,t.app.settings,raced);
    await assert.rejects(raceShop.search('DT 123-003','light',0,24,{},false,true,{kind:'vehicle',id:vehicle.id}),(e:any)=>e.code==='fitment_changed');
  }finally{await t.close();}
});
