import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';

const base='http://techbase-illustrated-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-tech-dtc-first';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

const fixtureDb=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test','only run in test mode');
assert.equal(fixtureDb.hostname,'127.0.0.1','use a disposable local PostgreSQL');
assert.equal(fixtureDb.pathname,'/traksos_isuzu_stand','test helper resets this isolated database');
const t=await setup();
let browser;
const recordId='isuzu-n-4hk1-nox-v1403';
const cardData=TECHBASE_CATALOG.find(d=>d.id===recordId);
assert.equal(cardData?.illustratedMaterial?.status,'approved');
const materialPath='/api/techbase/materials/'+recordId+'/r1';
try{
 browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
 const master=await t.login('+79995553420','master');
 const driver=await t.login('+79995553421','client');
 const endpoint='/api/techbase';
 const baseline=await t.api('GET',endpoint+'?audience=master',undefined,master.token);
 assert.equal(baseline.status,200);
 const catalogEntry=baseline.body.documents.find(d=>d.id===recordId);
 assert.deepEqual(catalogEntry.illustratedRef,{id:recordId,version:'r1'});
 assert.equal(catalogEntry.illustratedMaterial,undefined);
 assert.equal((await t.api('GET',materialPath+'?audience=master')).status,401);
 assert.equal((await t.api('GET',materialPath+'?audience=master',undefined,driver.token)).status,403);
 assert.equal((await t.api('GET',materialPath.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 const driverRead=await t.api('GET',endpoint+'?audience=driver',undefined,driver.token);
 assert.equal(driverRead.status,200);
 assert.equal(driverRead.body.documents.some(d=>d.id===recordId),false);
 const material=await t.api('GET',materialPath+'?audience=master',undefined,master.token);
 assert.equal(material.status,200);
 assert.deepEqual(material.body.illustratedMaterial,cardData.illustratedMaterial);
for(const [width,height] of [[1440,900],[390,844],[320,568],[568,320]]){
 const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await context.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],searches=[],reads=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await context.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
 await context.routeWebSocket('**/ws?*',()=>{});
 await context.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;
  if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){
   const file=resolve(root,a==='/'?'index.html':'.'+a);if(!file.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
  }
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-master',roles:['master'],name:'Учебный участник'});
  if(a==='/api/shop')return ok({enabled:false});
  if(a.match(/^\/api\/shop\/(catalog\/)?search/)){searches.push(a);return ok({items:[],total:0});}
  if(a===endpoint||a===materialPath){
   const live=await t.api('GET',a+u.search,undefined,master.token);
   reads.push(a);
   return r.fulfill({status:live.status,json:live.body});
  }
  return ok([]);
 });
 try{
  await page.goto(base+'/#/techbase/master');
  const link=page.getByRole('link',{name:'Открыть иллюстрацию: '+cardData.title,exact:true});
  const search=page.getByRole('region',{name:'Поиск технических материалов'});
  await search.getByLabel('Раздел техники').selectOption('truck');
  await search.getByLabel('Марка техники').fill('Isuzu');
  await search.getByLabel('Модель',{exact:true}).fill('N series');
  const year=search.getByLabel('Год выпуска');
  await year.fill('2012');
  await page.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:'Открыть иллюстрацию: '+cardData.title,exact:true,includeHidden:true}).count(),0);
  await year.fill('2011');
  const group=page.locator('details.techbase-system').filter({has:page.locator('summary.techbase-system-title').filter({hasText:cardData.system})});
  await group.waitFor();
  if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
  await link.click();
  const figure=page.getByRole('figure');await figure.waitFor();
  assert.deepEqual(await figure.locator('li b').allTextContents(),cardData.illustratedMaterial.path);
  assert.ok(reads.includes(materialPath));
  const detail=figure.locator('xpath=..');
  await detail.getByText('Совместимость не подтверждена.',{exact:true}).waitFor();
  assert.equal(await detail.getByRole('link',{name:'Найти в магазине'}).count(),0);
  await detail.getByText('Связь с блоком',{exact:true}).click();
  await detail.getByText(/P2201, P2206/).waitFor();
  await figure.getByRole('button',{name:'Увеличить схему'}).click();
  const zoom=page.getByRole('dialog',{name:'Увеличенная схема'});
  await zoom.waitFor();
  assert.deepEqual(await zoom.locator('li b').allTextContents(),cardData.illustratedMaterial.path);
  await zoom.getByRole('button',{name:'Назад к схеме'}).click();
  await zoom.waitFor({state:'hidden'});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
  await page.goBack({waitUntil:'domcontentloaded'});
  await link.waitFor({state:'visible'});
  assert.equal(await year.inputValue(),'2011');
  await page.goto(base+'/#/shop?article=FIXTURE-PART-02');
  await page.getByRole('heading',{name:'Каталог запчастей пока закрыт'}).waitFor();
  assert.ok(await page.getByText('FIXTURE-PART-02',{exact:true}).isVisible());
  assert.deepEqual(searches,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS',width,'real API + current master role, approved r1 functional card, no shop promise, closed preserves article');
 }finally{await context.close();}
}
 console.log('PASS real route: anonymous/driver denied, r2 absent, no fixture catalogue mutation');
}finally{
 await browser?.close();
 await t.close();
}
