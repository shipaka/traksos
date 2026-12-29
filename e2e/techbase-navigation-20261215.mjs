import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {systemChoice} from './techbase-system-choice-20261215.mjs';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://techbase-navigation-stand.invalid',dir='/api/techbase';
const path=dir+'/materials/isuzu-n-4hk1-nox-v1403/r1';
const heading='Isuzu N-Series (2011, 4HK1) — датчик NOx №1';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const dirPayload=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body;
 const isuzu=dirPayload.documents.find(x=>x.id==='isuzu-n-4hk1-nox-v1403');
 assert.deepEqual(isuzu.materialStructure,{version:'r1',block:{id:'def-dcu',label:'Блок управления DEF (DCU)'},component:{id:'nox-1',label:'Датчик NOx №1'},coverage:{location:'unconfirmed',diagram:'functional',parameters:'unconfirmed'}});
 const mazId='maz-dch8167-1-can-reference',mazPath=dir+'/materials/'+mazId+'/r1';
 const mazTitle='МАЗ — ДЧ8167-1 CAN: нет индикации давления обоих контуров';
 const maz=(await t.api('GET',mazPath+'?audience=master',undefined,master.token)).body;
 assert.deepEqual(maz.materialParameters.rows.map(({value,unit})=>[value,unit]),[['24','В'],['до 0,25','Вт']]);
 assert.equal(maz.materialParameters.version,'r1');
 assert.ok(maz.materialParameters.rows.every(x=>x.condition&&Object.keys(x).sort().join(',')==='condition,label,unit,value'));
 assert.equal(dirPayload.documents.find(x=>x.id===mazId).materialParameters,undefined);
 assert.equal((await t.api('GET',mazPath+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',mazPath.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 const exact=(await t.api('GET',path+'?audience=master',undefined,master.token)).body;
 assert.deepEqual(exact.materialStructure,isuzu.materialStructure);
 const legacy=dirPayload.documents.find(x=>x.id==='ford-fline-electrical-wiper-motor');
 assert.ok(legacy);
 assert.equal(legacy.materialStructure,undefined,'An unstructured F-LINE card remains visibly legacy');
 const fmax=dirPayload.documents.find(x=>x.id==='ford-fmax-electrical-cab-kl30');
 assert.equal(fmax?.materialStructure?.version,'r1');
 assert.equal(fmax?.materialStructure?.block?.id,'ford-fmax-zone-cab');
 assert.equal(fmax?.materialStructure?.component?.id,fmax.id);
 assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',path.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await context.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   // Diagnostic-only trace for the existing disposable browser fixture.
   await context.addInitScript(({heading})=>{
    const trace=[];let last='';
    const sample=()=>{
     const byLabel=label=>document.querySelector('[aria-label="'+label+'"]');
     const recent=byLabel('Недавно открывали'),filter=byLabel('Поиск технических материалов');
     const exact=Array.from(recent?.querySelectorAll('a')??[]).find(a=>a.getAttribute('aria-label')==='Повторно открыть: '+heading);
     const original=document.querySelector('a[data-list-material="isuzu-n-4hk1-nox-v1403"]');
     const active=document.activeElement;
     const state={catalog:!!filter,card:Array.from(document.querySelectorAll('h1,h2')).some(e=>e.textContent===heading),
      marker:!!history.state?.traksosTechCatalogReturn,recent:!!recent,links:recent?.querySelectorAll('a').length??0,
      exact:!!exact,original:!!original,draft:!!filter?.querySelector('input')?.value,
      focus:active===document.body?'body':active===exact?'recent':filter?.contains(active)?'manual':'other'};
     const key=JSON.stringify(state);if(key===last)return;last=key;
     if(trace.length>=48)trace.shift();trace.push({ms:Math.round(performance.now()),...state});
    };
    window.__qaRecentTrace=trace;
    new MutationObserver(sample).observe(document,{subtree:true,childList:true,attributes:true,attributeFilter:['hidden','open','aria-label','href']});
    for(const ev of ['input','change','focusin','hashchange','popstate','pageshow','traksos-auth-session-change','traksos-auth-external-change','traksos-auth-expired'])
     window.addEventListener(ev,sample,true);
    sample();console.log('QA_RECENT_DOCUMENT_START');
   },{heading});
   await context.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[],exactReadEvidence=[];let documentStarts=0;
   await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     reads.push(a);const started=Date.now();const res=await t.api('GET',a+u.search,undefined,master.token);
     if(a===path)exactReadEvidence.push({status:res.status,ms:Date.now()-started});
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
   p.on('console',m=>{if(m.text()==='QA_RECENT_DOCUMENT_START')documentStarts++;});
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const tree=p.getByRole('region',{name:'Марка или производитель'});
   await tree.waitFor();
   // Returning from an exact separate card must preserve the explicitly
   // chosen unfiltered list (the default master view is the tree).
   await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
   const restoreTree=p.getByRole('button',{name:'Открыть каталог по разделам',exact:true});
   await restoreTree.waitFor();
   await tree.waitFor({state:'hidden'});
   const originalLink=p.locator('a[data-list-material="isuzu-n-4hk1-nox-v1403"]');
   const originalGroup=originalLink.locator('xpath=ancestor::details[1]');
   if(await originalGroup.getAttribute('open')===null)
    await originalGroup.locator(':scope > summary').press('Enter');
   await originalLink.press('Enter');
   await p.waitForURL(u=>u.hash==='#/techbase/master/material/isuzu-n-4hk1-nox-v1403/r1');
   await p.getByRole('heading',{name:heading,exact:true}).waitFor();
   await p.goBack();
   await p.waitForURL(u=>u.hash==='#/techbase/master');
   await restoreTree.waitFor();
   await tree.waitFor({state:'hidden'});
   await originalLink.waitFor();
   assert.ok(await originalGroup.evaluate(el=>el.open),'the returned list must reveal the original section');
   await p.waitForFunction(el=>document.activeElement===el,await originalLink.elementHandle());
   await restoreTree.click();
   await tree.waitFor();
   console.log(`PASS ${w}×${h}: unfiltered list and original card focus restored; tree still selectable`);
   // An explicit choice of structure must not hide an active global search.
   const structure=p.getByRole('button',{name:'Структура техники',exact:true});
   const collapse=p.getByRole('button',{name:'Свернуть структуру техники',exact:true});
   const filter=p.getByRole('region',{name:'Поиск технических материалов'});
   const reset=filter.getByRole('button',{name:'Сбросить фильтры',exact:true});
   // A recent link opens the same exact, already viewed card, but must save
   // the current manual filters rather than reuse the preceding list marker.
   const manualQuery=filter.getByRole('textbox',{name:'Название, модель или система'});
   const materialType=filter.getByLabel('Тип материала');
   await manualQuery.fill('Учебный контекст возврата');
   await materialType.selectOption('diagnostics');
   const recentLink=p.getByRole('region',{name:'Недавно открывали'}).getByRole('link',{name:'Повторно открыть: '+heading,exact:true});
   try{await recentLink.press('Enter');}catch(error){
    const trace=await p.evaluate(({heading})=>{
     const recent=document.querySelector('[aria-label="Недавно открывали"]');
     const exact=Array.from(recent?.querySelectorAll('a')??[]).find(a=>a.getAttribute('aria-label')==='Повторно открыть: '+heading);
     const visibility=el=>el?{display:getComputedStyle(el).display==='none',hidden:getComputedStyle(el).visibility==='hidden',hasBox:!!el.getClientRects().length}:null;
     return {states:window.__qaRecentTrace??[],readyState:document.readyState,recent:visibility(recent),exact:visibility(exact)};
    },{heading}).catch(()=>null);
    console.log('QA_RECENT_FAILURE_TRACE '+JSON.stringify({w,h,documentStarts,exactReadEvidence,trace}));
    throw error;
   }
   await p.waitForURL(u=>u.hash==='#/techbase/master/material/isuzu-n-4hk1-nox-v1403/r1');
   await p.getByRole('heading',{name:heading,exact:true}).waitFor();
   await p.goBack();
   await p.waitForURL(u=>u.hash==='#/techbase/master');
   await recentLink.waitFor();
   assert.equal(await manualQuery.inputValue(),'Учебный контекст возврата');
   assert.equal(await materialType.inputValue(),'diagnostics');
   await p.waitForFunction(el=>document.activeElement===el,await recentLink.elementHandle());
   await reset.click();
   await tree.waitFor();
   console.log(`PASS ${w}×${h}: recent card returns to current manual filters and link focus`);
   await structure.click();
   await collapse.waitFor();
   await filter.getByRole('textbox',{name:'Название, модель или система'}).fill(heading);
   await structure.waitFor();
   await p.getByRole('link',{name:'Открыть иллюстрацию: '+heading,exact:true}).waitFor();
   // Explicitly opening the structure again remains possible.
   await structure.click();
   await collapse.waitFor();
   await reset.click();
   await structure.waitFor();
   await tree.waitFor();
   // Another global filter follows the same behavior and reset restores the tree.
   await structure.click();
   await filter.getByLabel('Тип материала').selectOption('diagnostics');
   await structure.waitFor();
   await reset.click();
   await tree.waitFor();
   await structure.click();
   await p.getByRole('button',{name:'По модели',exact:true}).click();
   await structure.waitFor();
   await tree.waitFor();
   console.log(`PASS ${w}×${h}: global search/filter/reset and model action leave structure; explicit reopening preserved`);
   const step=label=>p.locator('.techbase-tree-options').getByRole('button',{name:label,exact:true});
   const nav=p.getByRole('navigation',{name:'Путь по каталогу'});
   // The reference catalogue paginates at ten entries per level. Its growing
   // manufacturer list must not make any exact-card make unreachable.
   const eligibleMakes=new Set(dirPayload.documents.flatMap(d=>{
    const ref=d.illustratedRef,make=d.kind==='component'?d.componentMake:d.vehicleMake;
    return make&&ref?.id===d.id&&/^[a-z0-9][a-z0-9-]{0,95}$/.test(d.id)&&/^r[1-9][0-9]{0,5}$/.test(ref.version)?[make]:[];
   }));
   const grid=p.locator('.techbase-tree-options');
   const pager=p.locator('.techbase-tree-pages');
   const next=pager.getByRole('button',{name:'Следующая',exact:true});
   const status=pager.getByRole('status');
   const seen=[];
   await grid.getByRole('button').first().waitFor();
   for(;;){
    seen.push(...await grid.getByRole('button').allTextContents());
    if(!await next.count()||!await next.isEnabled())break;
    const before=(await status.innerText()).trim();
    await next.click();
    await status.getByText(before,{exact:true}).waitFor({state:'hidden'});
   }
   assert.equal(seen.length,new Set(seen).size,'manufacturer pages must not duplicate options');
   assert.deepEqual(new Set(seen),eligibleMakes,'all exact-card manufacturers must be reachable through the catalog');
   console.log(`PASS ${w}×${h}: all ${seen.length} makes reachable; catalog pages: ${seen.join(', ')}`);
   if(w===1440){
    await nav.getByRole('button',{name:'Каталог',exact:true}).click();
    for(const label of ['Ford Trucks','F-LINE','Предохранители кабины и освещения','Схемы'])await (await systemChoice(p,label)).click();
    const firstPage=(await status.innerText()).trim();
    assert.match(firstPage,/^1 \/ [2-9][0-9]*$/);
    const card=grid.getByRole('button').first();
    const name=(await card.innerText()).trim();
    const original=grid.getByRole('button',{name,exact:true});
    await original.click();
    const openReader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await openReader.getByRole('heading',{name,exact:true}).waitFor();
    await next.click();
    assert.match((await status.innerText()).trim(),/^2 \/ /);
    assert.equal(await original.count(),0);
    await openReader.getByRole('heading',{name,exact:true}).waitFor();
    await openReader.getByRole('button',{name:'К списку раздела',exact:true}).click();
    await original.waitFor();
    assert.equal((await status.innerText()).trim(),firstPage);
    await p.waitForFunction(el=>document.activeElement===el,await original.elementHandle());
    console.log('PASS legacy TechBase return restores selected material page and focus',w,h);
    await nav.getByRole('button',{name:'Каталог',exact:true}).click();
   }
   for(const label of ['Isuzu','N series','Доочистка выхлопа','Блок управления DEF (DCU)','Датчик NOx №1','Диагностика'])await (await systemChoice(p,label)).click();
   await (await systemChoice(p,heading)).click();
   assert.deepEqual(await nav.getByRole('button').allTextContents(),['Каталог','Isuzu','N series','Доочистка выхлопа','Блок управления DEF (DCU)','Датчик NOx №1','Диагностика']);
   const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
   await reader.getByRole('heading',{name:heading,exact:true}).waitFor();
   assert.equal(await reader.getByRole('button',{name:'Параметры',exact:true}).isDisabled(),true);
   assert.equal(await reader.getByRole('button',{name:'Расположение',exact:true}).isDisabled(),true);
   assert.ok(await reader.getByText('Подтверждённых данных пока нет: расположение, параметры.').isVisible());
   assert.equal(await reader.locator('[data-location-coverage]').getAttribute('data-location-coverage'),'unconfirmed');
   assert.equal(await reader.locator('[data-diagram-coverage]').getAttribute('data-diagram-coverage'),'functional');
   await reader.getByRole('button',{name:'Схема',exact:true}).click();
   await reader.getByRole('figure').waitFor();
   assert.ok(await reader.getByText('Функциональная карта. Трасса и распиновка не подтверждены.').isVisible());
   assert.ok(reads.includes(path));
   assert.equal(await reader.locator('a[href^=http]').count(),0);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   if(process.env.QA_SHOTS&&(w===390||w===1440))await reader.screenshot({path:resolve(process.env.QA_SHOTS,'techbase-navigation-'+w+'.png')});
   await reader.getByRole('button',{name:'К списку раздела'}).click();
   await step(heading).waitFor();
   assert.ok(await step(heading).evaluate(e=>e===document.activeElement),'back restores current card focus');
   await nav.getByRole('button',{name:'N series',exact:true}).click();
   await step('Доочистка выхлопа').waitFor();
   assert.equal(await step(heading).count(),0);
   await nav.getByRole('button',{name:'Каталог',exact:true}).click();
   for(const label of ['ВЗЭП','ДЧ8167-1','Пневматические тормоза / индикация','Диагностика'])await (await systemChoice(p,label)).click();
   await (await systemChoice(p,mazTitle)).click();
   await reader.getByRole('heading',{name:mazTitle,exact:true}).waitFor();
   const tab=reader.getByRole('button',{name:'Параметры',exact:true});
   const params=reader.getByRole('region',{name:'Подтверждённые характеристики'});
   assert.equal(await tab.isEnabled(),true);
   assert.equal(await params.count(),0,'overview remains compact');
   await tab.click();
   for(const val of ['24 В','до 0,25 Вт'])await params.getByText(val,{exact:true}).waitFor();
   assert.ok(await params.getByText(/не диапазон для измерения/).isVisible());
   assert.equal(await params.locator('a').count(),0);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   if(process.env.QA_SHOTS&&(w===390||w===1440))await reader.screenshot({path:resolve(process.env.QA_SHOTS,'techbase-maz-parameters-'+w+'.png')});
   await reader.getByRole('link',{name:'Открыть отдельной страницей'}).click();
   await p.getByRole('region',{name:'Подтверждённые характеристики'}).getByText('24 В',{exact:true}).waitFor();
   assert.ok(reads.includes(mazPath));
   console.log(`PASS ${w}×${h}: exact MAZ r1 parameters in catalogue and direct reader, no Isuzu fallback`);
   assert.deepEqual(errors,[]);
   console.log(`PASS ${w}×${h}: ordinary route → exact named levels → full card + diagram → same branch`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
