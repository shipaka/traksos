import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';

const base='http://techbase-illustrated-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-tech-dtc-first';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

// The only modified catalog is this test process. No seed, flag, or media is deployed.
const fixtureDb=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test','only run in test mode');
assert.equal(fixtureDb.hostname,'127.0.0.1','use a disposable local PostgreSQL');
assert.equal(fixtureDb.pathname,'/traksos_isuzu_stand','test helper resets this isolated database');
const t=await setup();
let browser;
const recordId='isuzu-n-4hk1-nox-v1403';
const i=TECHBASE_CATALOG.findIndex(d=>d.id===recordId);
assert.notEqual(i,-1);
const unmodified=TECHBASE_CATALOG[i];
assert.equal(unmodified.illustratedMaterial,undefined);
const illustratedMaterial={status:'review',caption:'Функции узлов, не монтажная схема. Реальный жгут, разъёмы и пины не подтверждены.',path:['Выхлопная система SCR','Датчик NOx №1','Блок управления DEF'],part:{manufacturer:'Isuzu',article:'8-98231-391-1',fit:'unverified'},notes:{purpose:'Датчик измеряет содержание оксидов азота в выхлопе для системы SCR.',placement:'Ищите узел в системе доочистки выхлопа. Точный кронштейн и положение №1 на этом исполнении ещё не подтверждены.',signal:'U029D связан с потерей связи с NOx №1 или его CAN. Код читается в блоке DEF. Физический маршрут жгута неизвестен.',checks:'P2201, P2206 и P2207 могут быть связаны с этим узлом. Код не подтверждает поломку датчика. Распиновку, условия и контрольные значения пока не показываем.'}};
const title='Датчик NOx №1 · Isuzu N-Series';
try{
 browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
 const master=await t.login('+79995553420','master');
 const driver=await t.login('+79995553421','client');
 const endpoint='/api/techbase';
 const baseline=await t.api('GET',endpoint+'?audience=master',undefined,master.token);
 assert.equal(baseline.status,200);
 assert.equal(baseline.body.documents.find(d=>d.id===recordId).illustratedMaterial,undefined);
 TECHBASE_CATALOG[i]={...unmodified,title,illustratedMaterial};
 const anonymous=await t.api('GET',endpoint+'?audience=master');
 assert.equal(anonymous.status,401);
 const wrong=await t.api('GET',endpoint+'?audience=master',undefined,driver.token);
 assert.equal(wrong.status,403);
 const driverRead=await t.api('GET',endpoint+'?audience=driver',undefined,driver.token);
 assert.equal(driverRead.status,200);
 assert.equal(driverRead.body.documents.some(d=>d.id===recordId),false);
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
  if(a==='/api/techbase'){
   const live=await t.api('GET',a+u.search,undefined,master.token);
   assert.equal(live.status,200);
   const seen=live.body.documents.filter(d=>d.id===recordId);
   assert.equal(seen.length,1);
   assert.deepEqual(seen[0].illustratedMaterial,illustratedMaterial);
   reads.push(u.search);
   return r.fulfill({status:live.status,json:live.body});
  }
  return ok([]);
 });
 try{
  await page.goto(base+'/#/techbase/master');
  const card=page.locator('article').filter({hasText:'Датчик NOx №1 · Isuzu N-Series'});
  const search=page.getByRole('region',{name:'Поиск технических материалов'});
  await search.getByLabel('Раздел техники').selectOption('truck');
  await search.getByLabel('Марка техники').fill('Isuzu');
  await search.getByLabel('Модель',{exact:true}).fill('N series');
  const year=search.getByLabel('Год выпуска');
  await year.fill('2012');
  await page.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
  assert.equal(await card.count(),0,'card cannot leak into a different model year');
  await year.fill('2011');
  await search.locator('label').filter({has:page.getByText('Система',{exact:true})}).locator('select').selectOption(unmodified.system);
  const figure=card.getByRole('figure');await figure.waitFor();
  assert.equal(await figure.getByRole('listitem').count(),3);
  assert.equal(await page.getByRole('figure').count(),1);
  assert.ok(reads.length>0, 'card must come from the real authorized endpoint');
  assert.ok(await card.getByText('Артикул из бюллетеня. Сверьте замену и применимость по VIN.').isVisible());
  assert.equal(await card.evaluate(e=>e.scrollWidth<=e.clientWidth+1),true);
  if(process.env.QA_SHOTS)await card.screenshot({path:process.env.QA_SHOTS+'/tech-card-'+width+'.png'});
  assert.equal(await card.getByRole('link',{name:'Найти в магазине'}).count(),0);
  await card.getByText('Связь с блоком',{exact:true}).click();
  assert.ok(await card.getByText(/U029D/).isVisible());
  await card.getByText('Коды и что проверить',{exact:true}).click();
  assert.ok(await card.getByText(/P2201, P2206/).isVisible());
  if(process.env.QA_SHOTS&&width===390)await card.screenshot({path:process.env.QA_SHOTS+'/isuzu-390-expanded.png'});
  await page.goto(base+'/#/shop?article=FIXTURE-PART-02');
  await page.getByRole('heading',{name:'Каталог запчастей пока закрыт'}).waitFor();
  assert.ok(await page.getByText('FIXTURE-PART-02',{exact:true}).isVisible());
  assert.deepEqual(searches,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS',width,'real API + current master role, review details, no shop promise, closed preserves article');
 }finally{await context.close();}
}
 TECHBASE_CATALOG[i]=unmodified;
 const restored=await t.api('GET',endpoint+'?audience=master',undefined,master.token);
 assert.equal(restored.body.documents.find(d=>d.id===recordId).illustratedMaterial,undefined);
 console.log('PASS real route: anonymous/driver denied, driver list clean, review fixture not in normal catalog');
}finally{
 TECHBASE_CATALOG[i]=unmodified;
 await browser?.close();
 await t.close();
}
