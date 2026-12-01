import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setup} from './helpers.ts';
import {HttpError,type AuthUser,Router} from '../src/http/router.ts';
import {ShopBrandPreferences} from '../src/services/shopBrandPreferences.ts';
import {ShopService} from '../src/services/shop.ts';
import {ShopCatalogService} from '../src/services/shopCatalog.ts';
import {preferredBrowseInput,brandChoiceInput} from '../src/domain/shopBrandPreference.ts';
import {registerShopBrandPreferenceRoutes,SHOP_PREFERRED_BROWSE_PATH} from '../src/http/shopBrandPreferenceRoutes.ts';

const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
const requestId='10000000-0000-4000-8000-000000000101';
test('explicit category browse rejects query, brand list, arbitrary actor and invalid pages',()=>{
  const base={category:'brakes',preferenceVersion:1,productPage:0,referencePage:0};
  assert.ok(preferredBrowseInput.safeParse(base).success);
  for(const raw of [{...base,q:'1234'},{...base,brands:['A']},{...base,userId:requestId},
    {...base,referencePage:-1},{...base,productPage:1001},{...base,preferenceVersion:1.2}])
    assert.equal(preferredBrowseInput.safeParse(raw).success,false);
  assert.equal(brandChoiceInput.safeParse({category:'brakes',page:0,query:'a',userId:requestId}).success,false);
});

test('PG category priority precedes pagination; all alternatives and ordinary order survive',{timeout:60000},async()=>{
  const t=await setup();
  try{
    await t.db.exec(await readFile(new URL('../../docs/sql/shop_brand_preferences_candidate.sql',import.meta.url),'utf8'));
    const a=await t.login('+79996541061');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    await t.db.query(`insert into shop_products(category,name,price,brand,active,sort)
      select 'brakes','A alternative '||lpad(i::text,2,'0'),100,'Fixture Other',true,1 from generate_series(1,25) i`);
    await t.db.query(`insert into shop_products(category,name,price,brand,active,sort)
      values('brakes','Z preferred',100,'Fixture Preferred',true,99)`);
    const service=new ShopBrandPreferences(t.db);
    const h='Bearer '+a.token;
    // The existing services are used directly with a synthetic enabled shop
    // settings adapter. No production settings or provider calls.
    const settings={get:async()=>({enabled:true})} as unknown as ConstructorParameters<typeof ShopService>[2];
    const shop=new ShopService(t.db,{} as ConstructorParameters<typeof ShopService>[1],settings);
    const catalog=new ShopCatalogService(t.db,settings);
    await service.change(actor,h,{category:'brakes',expectedVersion:0,requestId,brands:['Fixture Preferred']});
    const cmd={category:'brakes',preferenceVersion:1,productPage:0,referencePage:0};
    const first=await service.browse(actor,h,cmd,shop,catalog,async()=>true);
    const second=await service.browse(actor,h,{...cmd,productPage:1},shop,catalog,async()=>true);
    assert.equal(first.products.total,26);
    assert.equal(second.products.total,26);
    assert.equal(first.products.items[0].brand,'Fixture Preferred');
    const rows=[...first.products.items,...second.products.items];
    assert.equal(rows.length,26);
    assert.equal(new Set(rows.map(r=>r.id)).size,26);
    assert.equal(rows.filter(r=>r.brand==='Fixture Other').length,25);
    const ordinary=await shop.search('','brakes',0,24);
    assert.equal(ordinary.items[0].brand,'Fixture Other');
    const labels=await service.choices(actor,h,{category:'brakes',page:0,query:'Fixture'});
    assert.deepEqual(labels.labels,['Fixture Other','Fixture Preferred']);
    await assert.rejects(service.browse(actor,h,{...cmd,preferenceVersion:0},shop,catalog,async()=>true),status(409));
    await assert.rejects(service.browse(actor,h,cmd,shop,catalog,async()=>false),status(400));
  }finally{await t.close();}
});

test('personal preferences routes do not implicitly enable ranked browse',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const r=new Router();
    assert.equal(registerShopBrandPreferenceRoutes(r,t.db,{shopEnabled:async()=>true}),false);
    assert.equal(r.match('POST',SHOP_PREFERRED_BROWSE_PATH),null);
    assert.equal(registerShopBrandPreferenceRoutes(r,t.db,{enabled:true,shopEnabled:async()=>true}),true);
    assert.equal(r.match('POST',SHOP_PREFERRED_BROWSE_PATH),null);
  }finally{await t.close();}
});
