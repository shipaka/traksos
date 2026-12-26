import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','a disposable PostgreSQL only');

const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://techbase-version-stand.invalid',id='qa-connection-stand',version='r1';
const dir='/api/techbase', path=dir+'/materials/'+id+'/'+version, route='#/techbase/master/material/'+id+'/'+version;
const pilot={id,title:'Учебный материал · связь двух узлов',audience:'master',kind:'truck',vehicleMake:'Учебная техника',models:['Учебная серия'],modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'wiring',language:'RU',source:'Синтетические данные',url:'https://example.invalid/',access:'open',applicability:'model',warning:'Стенд, не ремонтный материал.',reviewedOn:'2026-12-14',
 illustratedMaterial:{status:'approved',version,caption:'Учебный маршрут, не распиновка.',path:['Узел А','Учебная связь','Узел Б']}};

const t=await setup();
let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.equal((await t.api('GET',path+'?audience=master',undefined,master.token)).status,404);
 TECHBASE_CATALOG.push(pilot);
 const directory=await t.api('GET',dir+'?audience=master',undefined,master.token);
 const summary=directory.body.documents.find(d=>d.id===id);
 assert.deepEqual(summary.illustratedRef,{id,version});
 assert.equal(summary.illustratedMaterial,undefined,'directory must not preload payload');
 const liveId='isuzu-n-4hk1-nox-v1403', livePath=dir+'/materials/'+liveId+'/r1';
 const releaseRecord=directory.body.documents.find(d=>d.id===liveId);
 assert.deepEqual(releaseRecord.illustratedRef,{id:liveId,version:'r1'});
 assert.equal(releaseRecord.illustratedMaterial,undefined,'versioned material must not be in the directory payload');
 const live=await t.api('GET',livePath+'?audience=master',undefined,master.token);
 assert.equal(live.status,200);
 assert.equal(live.body.illustratedMaterial.part.article,'8-98231-391-1');
 assert.equal(live.body.illustratedMaterial.part.fit,'unverified');
 assert.deepEqual(live.body.models,['N series']);
 assert.equal(live.body.modelYearFrom,2011);assert.equal(live.body.modelYearTo,2011);
 assert.equal((await t.api('GET',livePath+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',livePath.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 const first=await t.api('GET',path+'?audience=master',undefined,master.token);
 assert.equal(first.status,200);assert.deepEqual(first.body.illustratedMaterial,pilot.illustratedMaterial);
 assert.equal((await t.api('GET',path+'?audience=master')).status,401);
 assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',path+'?audience=driver',undefined,client.token)).status,404);
 assert.equal((await t.api('GET',path.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 pilot.illustratedMaterial.status='review';
 assert.equal((await t.api('GET',path+'?audience=master',undefined,master.token)).status,404);
 const held=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.find(d=>d.id===id);
 assert.equal(held.illustratedRef,undefined);assert.equal(held.illustratedMaterial,undefined);
 pilot.illustratedMaterial.status='approved';
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
    ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  let broken=false,clientMode=false,yearOverride=null;const reads=[],writes=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/me')return r.fulfill({json:{id:clientMode?'qa-driver':'qa-master',name:'Учебный участник',roles:[clientMode?'client':'master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'962b951b67f800da842101ce48899983854a50d6'}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     reads.push(a);
     if(a===path&&broken)return r.fulfill({status:503,json:{error:'Учебный сбой'}});
     const res=await t.api('GET',a+u.search,undefined,clientMode?client.token:master.token);
     const body=a===path&&res.status===200&&yearOverride?{...res.body,...yearOverride}:res.body;
     return r.fulfill({status:res.status,json:body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(base+'/#/techbase/master');
   const search=p.getByRole('region',{name:'Поиск технических материалов'});
   await search.getByLabel('Марка техники').fill('Учебная техника');
   const anchor=p.getByRole('link',{name:'Открыть иллюстрацию: '+pilot.title});
   await anchor.waitFor();
   assert.deepEqual(reads,[dir]);
   assert.equal(await p.getByRole('figure').count(),0);
   broken=true;await anchor.press('Enter');
   const retry=p.getByRole('button',{name:'Повторить загрузку',exact:true});await retry.waitFor();
   assert.equal(await p.getByRole('figure').count(),0);
   broken=false;await retry.press('Enter');
   const figure=p.getByRole('figure');await figure.waitFor();
   assert.equal(await figure.getByRole('listitem').count(),3);
   assert.equal(await p.getByRole('button',{name:'Увеличить схему',exact:true}).count(),0,'unlisted fixtures do not gain zoom');
   if(process.env.QA_SHOTS&&(w===390||w===1440))await figure.screenshot({path:resolve(process.env.QA_SHOTS,'material-'+w+'.png')});
   assert.ok(await p.getByText('Годы: 2011 — 2011 · Версия r1',{exact:true}).isVisible());
   assert.equal(reads.filter(r=>r===dir).length,1,'article does not fetch another directory');
   // Exact-card readback must enforce the same year bounds as catalogue search.
   for(const years of [
    {modelYearFrom:1899,modelYearTo:2011},
    {modelYearFrom:2011,modelYearTo:2101},
    {modelYearFrom:2026,modelYearTo:2011},
   ]){
    yearOverride=years;
    await p.reload();
    await retry.waitFor();
    assert.equal(await figure.count(),0,'malformed applicability must not render a material');
   }
   for(const [years,label] of [
    [{modelYearFrom:2011,modelYearTo:undefined},'Годы: 2011 — не указан · Версия r1'],
    [{modelYearFrom:undefined,modelYearTo:undefined},'Точный год источником не подтверждён · Версия r1'],
   ]){
    yearOverride=years;
    await p.reload();
    await figure.waitFor();
    assert.ok(await p.getByText(label,{exact:true}).isVisible());
   }
   yearOverride={modelYearFrom:2026,modelYearTo:2011};
   await p.reload();
   await retry.waitFor();
   yearOverride=null;
   await retry.press('Enter');
   await figure.waitFor();
   assert.ok(await p.getByText('Годы: 2011 — 2011 · Версия r1',{exact:true}).isVisible());
   await p.goto(base+'/'+route.replace('/r1','/r2'));
   await p.getByText(/Другую версию не подставляем/).waitFor();
   assert.equal(await p.getByRole('figure').count(),0);
   assert.equal(await p.getByRole('button',{name:'Увеличить схему',exact:true}).count(),0);
   await p.goto(base+'/#/techbase/master');
   await search.getByLabel('Марка техники').fill('Isuzu');
   await search.getByLabel('Модель',{exact:true}).fill('N series');
   await search.getByLabel('Год выпуска',{exact:true}).fill('2011');
   const systemGroup=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Доочистка выхлопа/})});
   await systemGroup.waitFor({state:'visible'});
   if(await systemGroup.getAttribute('open')===null)await systemGroup.locator(':scope > summary').press('Enter');
   const releaseLink=p.getByRole('link',{name:'Открыть иллюстрацию: '+releaseRecord.title,exact:true});
   await releaseLink.press('Enter');
   await p.getByRole('figure').getByText('Датчик NOx №1',{exact:true}).waitFor();
   assert.ok(await p.getByText('8-98231-391-1',{exact:true}).isVisible());
   assert.equal(await p.getByRole('link',{name:'Найти в магазине',exact:true}).count(),0);
   if(process.env.QA_SHOTS&&(w===390||w===1440))await p.getByRole('figure').screenshot({path:resolve(process.env.QA_SHOTS,'isuzu-nox-'+w+'.png')});
   const open=p.getByRole('button',{name:'Увеличить схему',exact:true});
   const referencePath=p.getByRole('list',{name:'Маршрут по схеме'});
   const view=p.getByRole('dialog',{name:'Увеличенная схема'});
   const sameCard=p.url();
   assert.match(sameCard,/#\/techbase\/master\/material\/isuzu-n-4hk1-nox-v1403\/r1$/);
   await open.scrollIntoViewIfNeeded();
   const beforeZoom=[...reads],startScroll=await p.evaluate(()=>scrollY);
   const inlineFont=await referencePath.evaluate(el=>parseFloat(getComputedStyle(el).fontSize));
   if(w<900)await open.tap();else await open.press('Enter');
   const close=view.getByRole('button',{name:'Назад к схеме',exact:true});
   await close.waitFor();
   assert.equal(await close.evaluate(el=>el===document.activeElement),true);
   const zoomed=view.getByRole('list',{name:'Маршрут по схеме'});
   assert.deepEqual(await zoomed.locator('li b').allTextContents(),live.body.illustratedMaterial.path);
   assert.ok(await zoomed.evaluate(el=>parseFloat(getComputedStyle(el).fontSize))>inlineFont);
   assert.ok(await view.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'dialog fits without sideways scroll');
   const textViewport=view.getByRole('region',{name:'Область прокрутки схемы'});
   assert.ok(await textViewport.evaluate(el=>el.scrollWidth<=el.clientWidth+1),
     'text-only reference wraps without horizontal diagram scrolling');
   const nativeBack=()=>p.evaluate(()=>window.dispatchEvent(new CustomEvent('traksos-native-back',{cancelable:true})));
   if(w<900){
    await close.tap();
    await view.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    assert.equal(await open.evaluate(el=>el===document.activeElement),true);
    assert.equal(p.url(),sameCard,'tap-close keeps the exact card and revision');
    assert.ok(Math.abs((await p.evaluate(()=>scrollY))-startScroll)<=1,'tap-close restores the same scroll position');
    assert.deepEqual(reads,beforeZoom,'tap-close makes no additional material reads');
    await open.tap();
    await close.waitFor();
    assert.deepEqual(await zoomed.locator('li b').allTextContents(),live.body.illustratedMaterial.path);
    assert.equal(await nativeBack(),false,'first Android Back is consumed by zoom');
   }
   else await p.keyboard.press('Escape');
   await view.waitFor({state:'hidden'});
   await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
   assert.equal(await open.evaluate(el=>el===document.activeElement),true);
   assert.equal(p.url(),sameCard);
   assert.ok(Math.abs((await p.evaluate(()=>scrollY))-startScroll)<=1,'return to the same scroll position');
   assert.deepEqual(reads,beforeZoom,'no second catalogue or exact material fetch on zoom');
   if(w<900){
    assert.equal(await nativeBack(),true,'second Android Back is available to the host');
    await p.goBack();await search.waitFor();
    assert.match(p.url(),/#\/techbase\/master$/);
   }
   await p.goto(base+'/#/techbase/master/material/'+liveId+'/r2');
   await p.getByText(/Другую версию не подставляем/).waitFor();
   assert.equal(await p.getByRole('button',{name:'Увеличить схему',exact:true}).count(),0);
   console.log('PASS release Isuzu NOx card through real catalog and authenticated API',w,h);
   clientMode=true;const before=reads.length;
   await p.goto(base+'/?separate-role-session=1'+route,{waitUntil:'domcontentloaded'});
   await p.getByText('Нет доступа к этому разделу ТехБазы',{exact:true}).waitFor();
   assert.equal(reads.length,before,'wrong role must not request material or catalog');
   assert.equal(await p.getByRole('button',{name:'Увеличить схему',exact:true}).count(),0);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS exact version, lazy read, 503/retry, wrong revision and role',w,h);
  }finally{await c.close();}
 }
}finally{
 const i=TECHBASE_CATALOG.indexOf(pilot);
 if(i>=0)TECHBASE_CATALOG.splice(i,1);
 await browser?.close();
 await t.close();
}
