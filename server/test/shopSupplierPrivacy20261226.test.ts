import {test} from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {mkdtemp,rm,writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {staticHandler} from '../src/http/static.ts';

const vendorName=/(?:авто[\s._-]*континент|auto[\s._-]*[kc]ontinent)/iu;
const decoded=(js:string)=>js.replace(/\\u([\da-f]{4})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)))
  .replace(/\\x([\da-f]{2})/gi,(_,hex)=>String.fromCharCode(parseInt(hex,16)));

test('unauthenticated browser and packaged WebView application JS contain no supplier proper name',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'shop-public-bundle-'));
  const server=createServer((req,res)=>void staticHandler(dir)(req,res));
  try{
    // Same production JS entry, ESM/minification/target and defines; omit
    // CSS and copied assets because only shipped application text is under test.
    const result=await build({entryPoints:[fileURLToPath(new URL('../../web/src/main.tsx',import.meta.url))],
      bundle:true,write:false,format:'esm',target:['es2018','chrome69'],jsx:'automatic',minify:true,
      define:{'process.env.NODE_ENV':'"production"',__API_URL__:'""',__TRAKSOS_BUILD_REV__:'"privacy-fixture"'},
      loader:{'.css':'empty'},logLevel:'silent'});
    assert.equal(result.outputFiles.length,1);
    await writeFile(join(dir,'app.js'),result.outputFiles[0].contents);
    await new Promise<void>(resolve=>server.listen(0,'127.0.0.1',resolve));
    const response=await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/app.js`);
    assert.equal(response.status,200);
    const text=decoded(await response.text());
    assert.ok(text.includes('Артикул поставщика'));
    assert.equal(vendorName.test(text),false,'supplier proper name in downloadable app.js');
  }finally{
    if(server.listening)await new Promise<void>(resolve=>server.close(()=>resolve()));
    await rm(dir,{recursive:true,force:true});
  }
});

test('client responses hide procurement identity and raw supplier metadata; admin identity preserved',async()=>{
  const dir=await mkdtemp(join(tmpdir(),'shop-supplier-privacy-'));
  const authFile=join(dir,'fixture');
  await writeFile(authFile,'Authorization: Basic dGVzdDp0ZXN0',{mode:0o600});
  const calls:string[]=[];
  const fixtureFetch:typeof fetch=async input=>{
    const url=new URL(String(input));
    assert.equal(url.origin,'https://api.autokontinent.ru');
    if(url.pathname.endsWith('/part.json')){
      const article=url.searchParams.get('part_code');calls.push('part:'+article);
      if(article==='PRIVATE-SUPPLIER-42')return Response.json([{part_id:42,part_code:article,brand_name:'Marshall',part_descr:'Автоконтинент, внутренняя запись'}]);
      if(article==='0068852')return Response.json([{part_id:43,part_code:article,brand_name:'DAF'}]);
      return Response.json([]);
    }
    assert.ok(url.pathname.endsWith('/price.json'));
    const id=url.searchParams.get('part_id');calls.push('price:'+id);
    assert.ok(id==='42'||id==='43');
    return Response.json([{part_id:id==='42'?42:44,brand_name:id==='42'?'Marshall':'DT',part_code:id==='42'?'PRIVATE-SUPPLIER-42':'TEST-CROSS-43',
      part_name:'Учебный аналог',price:1000,quantity:'2',warehouse_id:10,warehouse_name:'Автоконтинент, закрытый склад',
      package:1,currency_name:'RUB',supplier_account:'PRIVATE-ACCOUNT',dt_delivery:'PRIVATE-DATE'}]);
  };
  const savedFetch=globalThis.fetch,savedOffers=process.env.TRAKSOS_SHOP_LIVE_OFFERS,savedAuth=process.env.AUTOKONTINENT_AUTH_FILE;
  let helper:typeof import('./helpers.ts');
  try{
    globalThis.fetch=fixtureFetch;process.env.TRAKSOS_SHOP_LIVE_OFFERS='1';process.env.AUTOKONTINENT_AUTH_FILE=authFile;
    helper=await import('./helpers.ts');
  }finally{
    globalThis.fetch=savedFetch;
    if(savedOffers===undefined)delete process.env.TRAKSOS_SHOP_LIVE_OFFERS;else process.env.TRAKSOS_SHOP_LIVE_OFFERS=savedOffers;
    if(savedAuth===undefined)delete process.env.AUTOKONTINENT_AUTH_FILE;else process.env.AUTOKONTINENT_AUTH_FILE=savedAuth;
  }
  const {setup,ok}=helper!;
  const t=await setup();
  try{
    const admin=await t.login('+79990000001'),client=await t.login('+79997111124','client');
    ok(await t.api('PUT','/api/admin/settings/shop',{enabled:true},admin.token));
    const sku=ok(await t.api('POST','/api/admin/shop/products',{category:'light',name:'Учебная деталь',brand:'Marshall',article:'LOCAL-AB42',price:150000,stock:0},admin.token));
    const path=`/api/admin/shop/products/${sku.id}/supplier`,status='/api/admin/shop/supplier/status';
    const body={article:'PRIVATE-SUPPLIER-42',brand:'Marshall',sourceNote:'Автоконтинент, внутренняя сверка',verified:true};
    ok(await t.api('PUT',path,body,admin.token));
    assert.equal(ok(await t.api('GET',status,undefined,admin.token)).supplier,'autokontinent');
    const adminRef=ok(await t.api('GET',path,undefined,admin.token));
    assert.equal(adminRef.supplier,'autokontinent');assert.equal(adminRef.article,body.article);assert.equal(adminRef.sourceNote,body.sourceNote);
    const assertPrivate=(value:unknown)=>{
      const json=JSON.stringify(value);
      assert.doesNotMatch(json,vendorName);
      assert.doesNotMatch(json,/PRIVATE-SUPPLIER-42|PRIVATE-ACCOUNT|PRIVATE-DATE|supplier_article|supplier_brand|warehouse(?:_id|_name|Id)|supplierPrice|sourceNote|partId/i);
    };
    for(const [method,p,v] of [['GET',status,undefined],['GET',path,undefined],['PUT',path,body],['DELETE',path,undefined]] as const){
      const denied=await t.api(method,p,v,client.token);assert.equal(denied.status,403);assertPrivate(denied.body);
      const anonymous=await t.api(method,p,v);assert.equal(anonymous.status,401);assertPrivate(anonymous.body);
    }
    assert.equal(ok(await t.api('GET',path,undefined,admin.token)).article,body.article);
    for(const p of ['/api/shop','/api/shop/search?q=LOCAL-AB42&category=light','/api/shop/selection?ids='+sku.id,'/api/shop/index/manifest','/api/shop/index/page','/api/shop/catalog/search?q=LOCAL-AB42&category=all']){
      assertPrivate(ok(await t.api('GET',p,undefined,client.token)));
    }
    const availability=ok(await t.api('GET','/api/shop/availability?ids='+sku.id,undefined,client.token));
    assert.deepEqual(availability,{offers:[{id:sku.id,stock:'available'}]});assertPrivate(availability);
    const archive=ok(await t.api('GET','/api/shop/search?q=0068852&category=all',undefined,client.token));
    assert.ok(archive.quotes.some((q:any)=>q.brand==='DT'&&q.article==='TEST-CROSS-43'&&q.price===120000));assertPrivate(archive);
    assert.ok(calls.includes('part:PRIVATE-SUPPLIER-42')&&calls.includes('price:42')&&calls.includes('price:43'));
  }finally{await t.close();await rm(dir,{recursive:true,force:true});}
});
