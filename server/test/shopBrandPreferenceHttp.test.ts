import {test} from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
const path='/api/shop/brand-preferences';
const browse='/api/shop/preferred-browse';
const choices='/api/shop/brand-choices';
const corporate='/api/shop/organization-brand-preferences/capability';
const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');

test('personal routes remain absent by default even if existing fixture shop is open',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const a=await t.login('+79996541071');
    await t.app.settings.set('shop',{enabled:true},null);
    assert.equal(ok(await t.api('GET','/api/shop?light=1',undefined,a.token)).enabled,true);
    assert.equal((await t.api('GET',path+'?category=brakes',undefined,a.token)).status,404);
    assert.equal((await t.api('POST',corporate,{organizationId:id(1),category:'brakes'},a.token)).status,404);
  }finally{await t.close();}
});

test('explicit fixture composition: real catalog, exact revisions, account isolation and closed-shop gate',{timeout:60000},async()=>{
  const t=await setup({shopBrandPreferenceFixtures:true});
  try{
    const a=await t.login('+79996541072'),b=await t.login('+79996541073');
    const read=path+'?category=brakes';
    assert.equal((await t.api('GET',read,undefined,a.token)).status,400);
    await t.app.settings.set('shop',{enabled:true},null);
    assert.equal((await t.api('GET',read)).status,401);
    await t.db.query(`insert into shop_products(category,name,price,brand,active,sort)
      values('brakes','A other',100,'Fixture Other',true,1),
            ('brakes','Z preferred',200,'Fixture Preferred',true,99)`);
    const labels=ok(await t.api('POST',choices,{category:'brakes',query:'Fixture',page:0},a.token));
    assert.deepEqual(labels.labels,['Fixture Other','Fixture Preferred']);
    const command={category:'brakes',expectedVersion:0,requestId:id(2),brands:['Fixture Preferred']};
    const saved=ok(await t.api('PUT',path,command,a.token));
    assert.equal(saved.applied.version,1);
    assert.deepEqual(ok(await t.api('PUT',path,command,a.token)),saved);
    assert.equal((await t.api('PUT',path,{...command,userId:b.id},a.token)).status,400);
    assert.deepEqual(ok(await t.api('GET',read,undefined,b.token)),{category:'brakes',version:0,brands:[]});
    const result=ok(await t.api('POST',browse,{category:'brakes',preferenceVersion:1,productPage:0,referencePage:0},a.token));
    assert.equal(result.products.total,2);
    assert.equal(result.products.items[0].brand,'Fixture Preferred');
    assert.equal(result.products.items[1].brand,'Fixture Other');
    assert.equal((await t.api('POST',corporate,{organizationId:id(1),category:'brakes'},a.token)).status,404);
    // Warm old settings cache, then close shop directly in DB; new routes
    // must not return preferences or pricing from the stale cached gate.
    assert.equal(ok(await t.api('GET','/api/shop?light=1',undefined,a.token)).enabled,true);
    await t.db.query("update settings set value=jsonb_set(value,'{enabled}','false'::jsonb) where key='shop'");
    assert.equal((await t.api('GET',read,undefined,a.token)).status,400);
    assert.equal((await t.api('POST',browse,{category:'brakes',preferenceVersion:1,productPage:0,referencePage:0},a.token)).status,400);
  }finally{await t.close();}
});

test('personal preference history is exported only to its account and erased on soft deletion',{timeout:60000},async()=>{
  const t=await setup({shopBrandPreferenceFixtures:true});
  try{
    const a=await t.login('+79996541074'),b=await t.login('+79996541075');
    await t.app.settings.set('shop',{enabled:true},null);
    await t.db.query(`insert into shop_products(category,name,price,brand,active)
      values('brakes','Fixture brake',100,'Fixture A',true)`);
    const cmd={category:'brakes',expectedVersion:0,requestId:id(3),brands:['Fixture A']};
    ok(await t.api('PUT',path,cmd,a.token));
    const own=ok(await t.api('GET','/api/me/export',undefined,a.token));
    assert.equal(own.shopBrandPreferences.length,1);
    assert.deepEqual(own.shopBrandPreferences[0].brands,['Fixture A']);
    assert.equal('request_id' in own.shopBrandPreferences[0],false);
    assert.deepEqual(own.exportLimits.shopBrandPreferences,{total:1,included:1,limit:500,truncated:false});
    assert.deepEqual(ok(await t.api('GET','/api/me/export',undefined,b.token)).shopBrandPreferences,[]);
    ok(await t.api('POST','/api/me/delete',{},a.token));
    assert.equal((await t.api('GET',path+'?category=brakes',undefined,a.token)).status,403);
    t.clock.advance(31*86400);
    assert.equal(await t.app.privacy.processDeletions(),1);
    assert.equal((await t.db.query('select revision from shop_brand_preference_revisions where user_id=$1',[a.id])).length,0);
    assert.equal((await t.api('GET',path+'?category=brakes',undefined,a.token)).status,401);
  }finally{await t.close();}
});
