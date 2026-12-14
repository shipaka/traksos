import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {TECHBASE_CATALOG} from '../src/domain/techbase.ts';
import {buildTechBaseGapCsv} from '../src/http/techBaseDtcRoutes.ts';

const sample: (typeof TECHBASE_CATALOG)[number]={id:'qa-order-electric-overview',title:'Учебный обзор системы',audience:'master',kind:'truck',vehicleMake:'QA Truck',models:['QA Series'],
 modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'diagnostics',language:'RU',source:'Синтетические данные',
 url:'https://example.invalid/',access:'open',applicability:'model',warning:'Учебный материал, не инструкция.',
 reviewedOn:'2026-12-14',illustratedMaterial:{status:'approved',version:'r1',caption:'Учебный маршрут.',path:['Узел А','Обзор','Узел Б'],orderReferenceServices:['electric']}};


test('gap CSV leaves unexpectedly invalid keys blank and cannot start spreadsheet formulas',()=>{
 assert.equal(buildTechBaseGapCsv([{brand_key:'=1+1',model_key:'qa-series',model_year:2011,service:'electric'}]),
  'brand_key,model_key,model_year,service\r\n,qa-series,2011,electric\r\n');
});

test('verified order material gap is explicit, deduplicated and exported without order identity', {timeout:90000},async()=>{
 const t=await setup();
 try{
  const admin=await t.login('+79990000001'),m=await t.login('+79995553530','master');
  const other=await t.login('+79995553532','master'),client=await t.login('+79995553531','client');
  ok(await t.api('PUT','/api/performer/profile',{name:'Учебный мастер',kind:'master',specialties:['electric']},m.token));
  ok(await t.api('POST','/api/admin/performers/'+m.id+'/verify',{decision:'approved'},admin.token));
  ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},m.token));
  ok(await t.api('POST','/api/performer/location',{lat:59.9,lng:30.3},m.token));
  const order=ok(await t.api('POST','/api/orders',{service:'electric',isSos:false,zoneId:'spb',lat:59.9,lng:30.3},client.token)).order;
  const path='/api/orders/'+order.id, ctx='/api/techbase/orders/'+order.id;
  const journal='/api/admin/techbase/material-gaps';
  await t.db.query('update orders set brand=$2,model=$3,year=$4 where id=$1',[order.id,'QA Truck','QA Series',2011]);
  t.clock.advance(31);await t.app.orders.tick();
  ok(await t.api('POST',path+'/offers',{},m.token));
  const offer=ok(await t.api('GET',path+'/offers',undefined,client.token)).offers.find((x:any)=>x.name==='Учебный мастер');assert.ok(offer);
  ok(await t.api('POST',path+'/offers/'+offer.id+'/choose',{},client.token));
  const report=(token:string)=>t.api('POST',ctx+'/material-gap',{},token);
  assert.equal((await report(m.token)).status,404);
  for(const action of ['depart','arrive'])ok(await t.api('POST',path+'/step',{action},m.token));
  assert.equal((await report(other.token)).status,404);
  assert.equal((await report(client.token)).status,403);
  assert.equal((await report(m.token)).status,409,'raw labels are never stored without an approved catalogue match');
  assert.deepEqual(ok(await t.api('GET',journal,undefined,admin.token)),{items:[],nextOffset:null});

  await t.db.query(`insert into vehicle_ref_sources(source_key,source_name,origin_url,license_name,license_url,rights_evidence,redistribution_approved,state,created_by,approved_by,approved_at)
    values('qa-source','Учебный источник','https://example.invalid/fixture','QA only','https://example.invalid/license','Синтетические данные для проверки без публикации',true,'approved',$1,$1,now())`,[admin.id]);
  const snap=await t.db.one<{id:string}>(`insert into vehicle_ref_snapshots
    (source_key,revision,content_sha256,state,brand_count,model_count,created_by,published_by,published_at)
    values('qa-source','qa1',repeat('a',64),'active',1,1,$1,$1,now()) returning id`,[admin.id]);
  assert.ok(snap);
  await t.db.query("insert into vehicle_ref_brands(snapshot_id,category,brand_key,display_name) values($1,'truck','qa-truck','QA Truck')",[snap.id]);
  await t.db.query("insert into vehicle_ref_models(snapshot_id,category,brand_key,model_key,display_name,year_from,year_to) values($1,'truck','qa-truck','qa-series','QA Series',2011,2011)",[snap.id]);
  const old=ok(await t.api('GET',ctx+'/materials',undefined,m.token));
  assert.deepEqual(old.materials,[]);
  assert.deepEqual(ok(await t.api('GET',journal,undefined,admin.token)).items,[],'reading an empty view is not a report');
  // A synthetic entry is temporary and never added to production catalogue data.
  assert.equal(Object.isFrozen(TECHBASE_CATALOG),false);
  const fixtureCatalogue=TECHBASE_CATALOG as Array<(typeof TECHBASE_CATALOG)[number]>;
  const fixtureIndex=fixtureCatalogue.push(sample)-1;
  try{assert.equal((await report(m.token)).status,409,'a newly available material blocks the stale report');}
  finally{fixtureCatalogue.splice(fixtureIndex,1);}
  const repeats=await Promise.all([report(m.token),report(m.token),report(m.token)]);
  assert.deepEqual(repeats.map(ok),[{recorded:true},{recorded:true},{recorded:true}]);
  await t.db.query("update performer_profiles set specialties=array['air'] where user_id=$1",[m.id]);
  assert.equal((await report(m.token)).status,404);
  assert.equal((await t.api('GET',journal,undefined,m.token)).status,403);
  const items=ok(await t.api('GET',journal,undefined,admin.token));
  assert.deepEqual(items,{items:[{brand_key:'qa-truck',model_key:'qa-series',model_year:2011,service:'electric'}],nextOffset:null});
  const csv=await fetch(t.base+journal+'/export',{headers:{authorization:'Bearer '+admin.token}});
  assert.equal(csv.status,200);assert.match(csv.headers.get('content-type')??'',/^text\/csv/);
  assert.equal(await csv.text(),'brand_key,model_key,model_year,service\r\nqa-truck,qa-series,2011,electric\r\n');
 }finally{await t.close();}
});
