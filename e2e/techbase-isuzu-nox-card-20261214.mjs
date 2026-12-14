import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const base='http://techbase-illustrated-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-tech-dtc-first';
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};

for(const [width,height] of [[1440,900],[390,844],[320,568],[568,320]]){
 const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await context.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],searches=[];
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
   const doc={id:'fixture',title:'Датчик NOx №1 · Isuzu N-Series',audience:'master',kind:'truck',vehicleMake:'Isuzu',models:['N-Series'],modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Доочистка выхлопа',type:'wiring',language:'RU',source:'Isuzu · CB14-L-001',url:'https://static.nhtsa.gov/odi/tsbs/2014/SB-10056376-6665.pdf#page=2',access:'open',applicability:'model',warning:'Североамериканское исполнение: 4HK1 5,2 л с SCR. Карточка на редакционной проверке.',reviewedOn:'2026-12-14'};
   const illustratedMaterial={status:'review',caption:'Функции узлов, не монтажная схема. Реальный жгут, разъёмы и пины не подтверждены.',path:['Выхлопная система SCR','Датчик NOx №1','Блок управления DEF'],part:{manufacturer:'Isuzu',article:'8-98231-391-1',fit:'unverified'},notes:{purpose:'Датчик измеряет содержание оксидов азота в выхлопе для системы SCR.',placement:'Ищите узел в системе доочистки выхлопа. Точный кронштейн и положение №1 на этом исполнении ещё не подтверждены.',signal:'U029D связан с потерей связи с NOx №1 или его CAN. Код читается в блоке DEF. Физический маршрут жгута неизвестен.',checks:'P2201, P2206 и P2207 могут быть связаны с этим узлом. Код не подтверждает поломку датчика. Распиновку, условия и контрольные значения пока не показываем.'}};
   return ok({audiences:['master'],documents:[{...doc,illustratedMaterial},{...doc,id:'legacy',title:'Справка без схемы',illustratedMaterial:{...illustratedMaterial,path:['Ошибка']}}]});
  }
  return ok([]);
 });
 try{
  await page.goto(base+'/#/techbase/master');
  const card=page.locator('article').filter({hasText:'Датчик NOx №1 · Isuzu N-Series'});
  const figure=card.getByRole('figure');await figure.waitFor();
  assert.equal(await figure.getByRole('listitem').count(),3);
  assert.equal(await page.getByRole('figure').count(),1);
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
  console.log('PASS',width,'real fact card, malformed ignored, details, no shop promise, closed preserves article');
 }finally{await context.close();}
}
await browser.close();
