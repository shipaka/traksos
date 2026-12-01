import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {setup} from './helpers.ts';
import {HttpError,Router,type AuthUser} from '../src/http/router.ts';
import {ShopBrandPreferences} from '../src/services/shopBrandPreferences.ts';
import {brandPreferenceCommand,brandPreferenceRank,preferredBrandOrder} from '../src/domain/shopBrandPreference.ts';
import {registerShopBrandPreferenceRoutes,SHOP_BRAND_PREFERENCE_PATH} from '../src/http/shopBrandPreferenceRoutes.ts';
import {sha256} from '../src/util.ts';

const id=(n:number)=>'10000000-0000-4000-8000-'+String(n).padStart(12,'0');
const status=(n:number)=>(e:unknown)=>e instanceof HttpError&&e.status===n;
test('strict personal command: ordered labels, explicit clear, no extra scope',()=>{
  const base={category:'brakes',expectedVersion:0,requestId:id(1),brands:['WABCO','Knorr-Bremse']};
  assert.ok(brandPreferenceCommand.safeParse(base).success);
  assert.ok(brandPreferenceCommand.safeParse({...base,brands:[]}).success);
  for(const body of [{...base,userId:id(2)},{...base,brands:['WABCO','WABCO']},
    {...base,brands:[' WABCO']},{...base,expectedVersion:-1}])
    assert.equal(brandPreferenceCommand.safeParse(body).success,false);
});
test('ranking does not infer aliases and keeps unmatched alternatives',()=>{
  const p={category:'brakes',version:1,brands:['WABCO','Knorr-Bremse']};
  assert.equal(brandPreferenceRank('brakes','WABCO',p),1);
  assert.equal(brandPreferenceRank('brakes','Knorr-Bremse',p),2);
  assert.equal(brandPreferenceRank('brakes','Other',p),null);
  assert.equal(brandPreferenceRank('brakes','wabco',p),null);
  assert.equal(brandPreferenceRank('engine','WABCO',p),null);
  const params:unknown[]=['brakes','existing term'];
  const sql=preferredBrandOrder(p,params);
  assert.equal(sql,'case when category=$3 then coalesce(array_position($4::text[],brand),2147483647) else 2147483647 end');
  assert.deepEqual(params,['brakes','existing term','brakes',['WABCO','Knorr-Bremse']]);
  assert.equal(preferredBrandOrder({...p,brands:[]},params),null);
});
test('route is off by default and requires explicit gate',{timeout:60000},async()=>{
  const t=await setup();
  try{
    const router=new Router();
    assert.equal(registerShopBrandPreferenceRoutes(router,t.db,{shopEnabled:async()=>true}),false);
    assert.equal(router.match('GET',SHOP_BRAND_PREFERENCE_PATH),null);
    assert.equal(registerShopBrandPreferenceRoutes(router,t.db,{enabled:true,shopEnabled:async()=>true}),true);
    assert.ok(router.match('PUT',SHOP_BRAND_PREFERENCE_PATH));
  }finally{await t.close();}
});
test('personal stream, canonical category, version, replay and revoked session',{timeout:60000},async()=>{
  const t=await setup();
  try{
    await t.db.exec(await readFile(new URL('../../docs/sql/shop_brand_preferences_candidate.sql',import.meta.url),'utf8'));
    const a=await t.login('+79996541051'),b=await t.login('+79996541052');
    const actor=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[a.id]))!;
    const other=(await t.db.one<AuthUser>('select id,phone,name,roles,status,owner_id from users where id=$1',[b.id]))!;
    await t.db.query(`insert into shop_products(category,name,price,brand,active)
      values('brakes','Test brake',100,'Fixture A',true),('engine','Test engine',100,'Fixture B',true)`);
    const service=new ShopBrandPreferences(t.db),h='Bearer '+a.token;
    const cmd={category:'brakes',expectedVersion:0,requestId:id(1),brands:['Fixture A']};
    assert.deepEqual(await service.read(actor,h,'brakes'),{category:'brakes',version:0,brands:[]});
    const first=await service.change(actor,h,cmd);
    assert.equal(first.applied.version,1);
    assert.deepEqual(await service.change(actor,h,cmd),first);
    await assert.rejects(service.change(actor,h,{...cmd,brands:[]}),status(409));
    await assert.rejects(service.change(actor,h,{...cmd,requestId:id(2)}),status(409));
    await assert.rejects(service.change(actor,h,{...cmd,expectedVersion:1,requestId:id(2),brands:['Fixture B']}),status(400));
    await assert.rejects(service.read(actor,'Bearer '+b.token,'brakes'),status(403));
    assert.deepEqual(await service.read(other,'Bearer '+b.token,'brakes'),{category:'brakes',version:0,brands:[]});
    const second=await service.change(actor,h,{...cmd,expectedVersion:1,requestId:id(3),brands:[]});
    assert.equal(second.current.version,2);
    assert.deepEqual(await service.change(actor,h,cmd),{applied:first.applied,current:second.current});
    await t.db.query('delete from sessions where token_hash=$1',[sha256(a.token)]);
    await assert.rejects(service.read(actor,h,'brakes'),status(403));
  }finally{await t.close();}
});
