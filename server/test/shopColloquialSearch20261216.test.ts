import test from 'node:test';
import assert from 'node:assert/strict';
import { setup, ok } from './helpers.ts';
import { shopSearchPlan,shopSearchContainsVin } from '../src/domain/shopSearchTerms.ts';
import { createTrakBotPartPlan } from '../src/domain/trakbotPartLookup.ts';

test('shop search normalizes bounded cable intent without broadening socket or air queries',()=>{
  assert.deepEqual(shopSearchPlan('Перекидка EBS'),{terms:['перекидн','кабел','EBS'],requiredCategory:'cable'});
  assert.deepEqual(shopSearchPlan('кабель перекидной 15'),{terms:['перекидн','кабел','15'],requiredCategory:'cable'});
  for(const query of ['розетка EBS','перекидка или розетка','перекидка воздушная','VOLVO-1142','перекидкав']) {
    assert.equal(shopSearchPlan(query).requiredCategory,null,query);
  }
  assert.equal(shopSearchContainsVin('XTC549010N0123456'),true);
  assert.equal(shopSearchContainsVin('TRKTEST-101'),false);
  assert.equal(createTrakBotPartPlan({query:'перекидка'}).clarify,null);
  assert.equal(createTrakBotPartPlan({query:'перекидка или розетка'}).intent.kind,'clarify');
});

test('same cable term resolves enabled storefront and reviewed references, never the socket',async()=>{
  const t=await setup();
  const nativeFetch=globalThis.fetch;
  try{
    globalThis.fetch=(async(input,init)=>{
      const url=new URL(input instanceof Request?input.url:input);
      assert.equal(url.hostname,'127.0.0.1','no supplier or external model');
      return nativeFetch(input,init);
    }) as typeof fetch;
    const c=await t.login('+79997111123','client'), admin=await t.login('+79990000001');
    const api='/api/admin/shop/catalog';
    const rows=[
      {brand:'Учебный производитель',article:'TEST-CAB-779',name:'Кабель перекидной EBS 7 контактов',category:'cable'},
      {brand:'Учебный производитель',article:'TEST-SOC-779',name:'Розетка EBS',category:'socket',searchTerms:'перекидной кабель EBS 7'},
      {brand:'Учебный производитель',article:'TEST-DRAFT-779',name:'Кабель перекидной EBS 7',category:'cable'},
      {brand:'Учебный производитель',article:'TEST-CAB-159',name:'Кабель перекидной 15 контактов',category:'cable'},
    ];
    ok(await t.api('POST',api+'/import',{sourceNote:'synthetic catalog only',rightsConfirmed:true,dryRun:false,rows},admin.token));
    const all=ok(await t.api('GET',api+'?q=TEST-',undefined,admin.token)).items as {id:string;article:string}[];
    for(const row of all.filter(x=>x.article!=='TEST-DRAFT-779'))ok(await t.api('POST',api+'/'+row.id+'/review',{reviewed:true},admin.token));
    const products='/api/admin/shop/products';
    for(const row of [rows[0],rows[1],rows[3]])ok(await t.api('POST',products,{...row,price:20000,stock:1,active:true},admin.token));
    const normal=(query:string,category='all')=>'?q='+encodeURIComponent(query)+'&category='+category;
    const ask=(q:string)=>t.api('POST','/api/trakbot/parts/lookup',{query:q},c.token);
    const get=(path:string)=>t.api('GET',path,undefined,c.token);
    assert.deepEqual(ok(await get('/api/shop/search'+normal('перекидка'))).items,[]);
    assert.equal(ok(await ask('перекидка')).status,'not_found');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    for(const p of ['/api/shop/search','/api/shop/catalog/search']){
      assert.deepEqual(ok(await get(p+normal('перекидка EBS'))).items.map((x:{article:string})=>x.article),['TEST-CAB-779']);
      assert.deepEqual(new Set(ok(await get(p+normal('перекидка'))).items.map((x:{article:string})=>x.article)),new Set(['TEST-CAB-779','TEST-CAB-159']));
      assert.deepEqual(ok(await get(p+normal('перекидка','socket'))).items,[]);
      assert.deepEqual(ok(await get(p+normal('розетка EBS'))).items.map((x:{article:string})=>x.article),['TEST-SOC-779']);
    }
    const result=ok(await ask('перекидка'));
    assert.equal(result.status,'match');assert.match(result.message,/Совместимость .* наличие и цена не подтверждены/);
    assert.ok(result.items.every((i:{referenceOnly:boolean})=>i.referenceOnly));
    assert.deepEqual(new Set(result.items.map((x:{article:string})=>x.article)),new Set(['TEST-CAB-779','TEST-CAB-159']));
  }finally{globalThis.fetch=nativeFetch;await t.close();}
});
