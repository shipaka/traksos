import test from 'node:test';
import assert from 'node:assert/strict';
import {setup,ok} from './helpers.ts';
import {refineShopJargonChoice,resolveTruckShopJargon,shopSearchPlan} from '../src/domain/shopSearchTerms.ts';
import {createTrakBotPartPlan} from '../src/domain/trakbotPartLookup.ts';

test('shop language distinguishes contextual jargon from ambiguous and mixed requests',()=>{
 for (const q of ['лягушку','лягушки стоп и заднего хода','не лягушка стоп','трещётка','пневмоподушка','перекидка и энергач','помпа','помпа охлаждения или топлива','сапун','сапун кпп и моста','осушитель','картридж осушителя','осушитель пневматики'])
   assert.equal(resolveTruckShopJargon(q)?.kind,'clarify',q);
 const cases=[['лягушка стопов','stop-lamp-switch'],['лягушка заднего хода','reverse-lamp-switch'],
  ['трещётка тормоза левая','brake-slack-adjuster'],['ключ трещотка','ratchet-tool'],
  ['энергача','spring-brake-actuator'],['пневмоподушка кабины','air-spring'],['пневмоподушка подвески','air-spring'],
  ['помпа водяная','coolant-pump'],['помпа ручной подкачки топлива','fuel-primer'],
  ['осушитель пневматики в сборе','air-dryer-unit'],['картридж осушителя пневматики','air-dryer-cartridge'],
  ['осушитель кондиционера','ac-receiver-drier'],['сапун двигателя','engine-breather'],
  ['сапун кпп','gearbox-breather'],['сапун редуктора','axle-breather']];
 for(const [q,key] of cases){
   const plan=resolveTruckShopJargon(q);assert.ok(plan?.kind==='match',q);
   assert.equal(plan.key,key);assert.ok(shopSearchPlan(q).nameTerms?.length);
   assert.equal(createTrakBotPartPlan({query:q}).clarify,null);
 }
 assert.equal(resolveTruckShopJargon('ЛЯГУШКА-АКСЕССУАР')?.kind,'clarify');
 assert.equal(resolveTruckShopJargon('АБ123-88'),null);
 assert.equal(resolveTruckShopJargon('лягушка артикул STP-101'),null);
 assert.equal(refineShopJargonChoice('лягушка левая 24/24','лягушка заднего хода'),'лягушка заднего хода левая 24/24');
 assert.equal(refineShopJargonChoice('осушитель, WABCO 432-410','картридж осушителя пневматики'),'картридж осушителя пневматики WABCO 432-410');
 assert.equal(refineShopJargonChoice('трещотка','сапун кпп'),null);
 assert.equal(refineShopJargonChoice('лягушка стоп и заднего хода','лягушка стоп'),'лягушка стоп');
 assert.deepEqual(shopSearchPlan('лягушка заднего хода левая 24/24').terms,['левая','24/24']);
 assert.equal(createTrakBotPartPlan({query:'лягушка артикул STP-101'}).intent.kind,'article');
 assert.deepEqual(shopSearchPlan('трещотка тормоза левая').terms,['левая']);
 assert.match(createTrakBotPartPlan({query:'лягушка'}).clarify??'',/стоп-сигнал, на задний ход/);
});

test('both shop endpoints and TrakBot respect true families, qualifiers and reviewed visibility',async()=>{
 const t=await setup();
 const nativeFetch=globalThis.fetch;
 try{
  globalThis.fetch=(async(input,init)=>{
   assert.equal(new URL(input instanceof Request?input.url:input).hostname,'127.0.0.1');
   return nativeFetch(input,init);
  }) as typeof fetch;
  const admin=await t.login('+79990000001'), client=await t.login('+79997111124','client');
  const scope='/api/admin/shop/catalog';
  const items=[
   ['STP-101','Выключатель сигналов торможения','electric'],
   ['REV-102','Выключатель света заднего хода','transmission'],
   ['ADJ-103','Регулировочный рычаг тормоза левая сторона','brakes'],
   ['ADJ-104','Регулировочный рычаг тормоза правая сторона','brakes'],
   ['TOOL-101','Ключ-трещотка','tools'],
   ['ACT-106','Энергоаккумулятор тормоза','trailer_brakes'],
   ['CAB-107','Пневморессора кабины','cabin'],
   ['AXLE-108','Пневмобаллон подвески','trailer_suspension'],
   ['FALSE-109','Компрессор пневматической подвески','suspension'],
   ['FALSE-110','Фонарь стоп-сигнала','light'],
   ['HOLD-111','Выключатель стоп-сигнала','electric'],
   ['WATER-112','Насос водяной охлаждения двигателя','cooling'],
   ['FUEL-113','Ручной насос подкачки топлива','fuel'],
   ['AIR-114','Осушитель воздуха в сборе','air'],
   ['CART-115','Картридж осушителя воздуха','air'],
   ['AC-116','Ресивер-осушитель кондиционера','cabin'],
   ['ENG-117','Сапун двигателя','engine'],
   ['BOX-118','Сапун КПП','transmission'],
   ['AXLE-119','Сапун редуктора','drivetrain'],
   ['FALSE-120','Ремкомплект насоса водяного','cooling'],
   ['FALSE-121','Корпус осушителя воздуха','air'],
  ].map(([article,name,category])=>({article,name,category,brand:'Учебный производитель',searchTerms:'лягушка трещотка пневмоподушка'}));
  ok(await t.api('POST',scope+'/import',{sourceNote:'synthetic catalog only',rightsConfirmed:true,dryRun:false,rows:items},admin.token));
  const pending=ok(await t.api('GET',scope,undefined,admin.token)).items as {id:string;article:string}[];
  for(const row of pending.filter(x=>x.article!=='HOLD-111'))ok(await t.api('POST',scope+'/'+row.id+'/review',{reviewed:true},admin.token));
  for(const row of items.filter(x=>x.article!=='HOLD-111'))ok(await t.api('POST','/api/admin/shop/products',{...row,price:20000,stock:1,active:true},admin.token));
  const get=(path:string,q:string,cat='all')=>t.api('GET',path+'?q='+encodeURIComponent(q)+'&category='+cat,undefined,client.token);
  const articles=(rows:{article:string}[])=>rows.map(x=>x.article);
  const ask=(q:string)=>t.api('POST','/api/trakbot/parts/lookup',{query:q},client.token);
  assert.deepEqual(ok(await get('/api/shop/search','энергач')).items,[]);
  assert.equal(ok(await ask('энергач')).status,'not_found');
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const examples=[
   ['лягушка стоп','STP-101'],['лягушка заднего хода','REV-102'],['трещотка тормоза левая','ADJ-103'],
   ['ключ трещотка','TOOL-101'],['энергач','ACT-106'],['пневмоподушка кабины','CAB-107'],
   ['пневмоподушка подвески','AXLE-108'],
   ['помпа водяная','WATER-112'],['помпа ручной подкачки топлива','FUEL-113'],
   ['осушитель пневматики в сборе','AIR-114'],['картридж осушителя пневматики','CART-115'],
   ['осушитель кондиционера','AC-116'],['сапун двигателя','ENG-117'],['сапун кпп','BOX-118'],['сапун редуктора','AXLE-119'],
  ];
  for(const p of ['/api/shop/search','/api/shop/catalog/search']){
   for(const [q,code] of examples)assert.deepEqual(articles(ok(await get(p,q)).items),[code],p+': '+q);
   for(const q of ['лягушка','трещотка','пневмоподушка','не энергач','сапун','помпа','осушитель','картридж осушителя'])assert.deepEqual(ok(await get(p,q)).items,[],q);
   assert.deepEqual(ok(await get(p,'трещотка тормоза левая','tools')).items,[]);
  }
  for(const [q,code] of examples){
   const answer=ok(await ask(q));assert.equal(answer.status,'match',q);assert.deepEqual(articles(answer.items),[code],q);
   assert.equal(answer.items[0].referenceOnly,true,q);assert.match(answer.message,/Совместимость .* не подтверждены/);
  }
  assert.equal(ok(await ask('лягушка')).status,'clarify');
 }finally{globalThis.fetch=nativeFetch;await t.close();}
});
