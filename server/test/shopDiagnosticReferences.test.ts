import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { setup, ok, type T } from './helpers.ts';
import { diagnosticExactReferences, diagnosticNumber } from '../src/services/shopDiagnosticReferences.ts';
import { ShopCatalogService } from '../src/services/shopCatalog.ts';

const payload=JSON.parse(readFileSync(new URL('../src/shop-data/diagnostic-references.json',import.meta.url),'utf8'));
const number='810001101';
const url='/api/shop/catalog/search?reference=diagnostic&q='+number;
let t:T, admin:{token:string}, client:{token:string};
before(async()=>{t=await setup();admin=await t.login('+79990000001');client=await t.login('+79991112233');});
after(async()=>{await t?.close();});

test('static exact 78 new references are unique and expose only a minimal wire contract',()=>{
  assert.equal(payload.entries.length,78);
  assert.equal(new Set(payload.entries.map((x:any)=>x.article)).size,78);
  assert.equal(payload.counts.accepted,78);
  assert.deepEqual(diagnosticExactReferences('810 001 101'),[{
    article:number,brand:'HALDEX',family:'EB+ Gen1',
    sourceUrl:'https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/'
  }]);
  for(const entry of payload.entries){
    assert.equal(diagnosticExactReferences(entry.article).length,1);
    assert.deepEqual(Object.keys(diagnosticExactReferences(entry.article)[0]).sort(),['article','brand','family','sourceUrl']);
  }
  for(const q of ['81000110','8100011010','810001101\n','810-001-101','810  001 101',' 810001101','810001101 ','810001101a','VIN810001101','８１０００１１０１','820007141','364564001','35503100090','810011001']){
    assert.deepEqual(diagnosticExactReferences(q),[],q);
  }
  assert.equal(diagnosticNumber('000 000 001'),'000000001','leading zeros preserved');
});
test('service diagnostic mode never reads database or normal review/provider data',async()=>{
  const fakeDb = new Proxy({}, {get(){throw new Error('unexpected database access');}});
  const ref = new ShopCatalogService(fakeDb as any,{get:async()=>({enabled:true})} as any);
  assert.equal((await ref.diagnosticSearch(number,'all','0')).diagnosticReferences.length,1);
  await assert.rejects(ref.diagnosticSearch(number,'air','0'));
  await assert.rejects(ref.diagnosticSearch(number,'all','1'));
  const closed = new ShopCatalogService(fakeDb as any,{get:async()=>({enabled:false})} as any);
  assert.deepEqual(await closed.diagnosticSearch(number,'all','0'),{enabled:false,diagnosticReferences:[]});
});
test('real HTTP auth and store closure hide reference rows',async()=>{
  assert.equal((await t.api('GET',url)).status,401);
  assert.deepEqual(ok(await t.api('GET',url,undefined,client.token)),{enabled:false,diagnosticReferences:[]});
});
test('real HTTP guarded mode serves exact existing Mini facts, never ordinary search/offline index',async()=>{
  ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
  const baseline=ok(await t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token));
  const hit=ok(await t.api('GET',url+'&category=trailer_ebs&page=0',undefined,client.token));
  assert.deepEqual(hit,{enabled:true,diagnosticReferences:diagnosticExactReferences(number)});
  const miss=ok(await t.api('GET','/api/shop/catalog/search?reference=diagnostic&q=820007141',undefined,client.token));
  assert.deepEqual(miss,{enabled:true,diagnosticReferences:[]});
  for(const suffix of ['&category=air','&page=1','&q=810001102','&reference=diagnostic','&vehicleId=abc','&trailerId=abc','&bookingId=abc','&inStock=1','&voltage=24','&limit=1']){
    assert.equal((await t.api('GET',url+suffix,undefined,client.token)).status,400,suffix);
  }
  assert.equal((await t.api('GET',url.replace('reference=diagnostic','reference=unknown'),undefined,client.token)).status,400);
  const ordinary=ok(await t.api('GET','/api/shop/catalog/search?q='+number,undefined,client.token));
  assert.equal('diagnosticReferences' in ordinary,false);
  assert.equal(ordinary.items.length,0);
  assert.deepEqual(ok(await t.api('GET','/api/shop/catalog/index/manifest',undefined,client.token)),baseline);
  const offline=ok(await t.api('GET','/api/shop/catalog/index/page',undefined,client.token));
  assert.ok(!offline.rows.some((r:any)=>r.includes(number)));
});
