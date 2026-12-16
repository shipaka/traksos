import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://mini-section-test.invalid', root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const id='a5250000-0000-4000-8000-000000000001', trailer='a5250000-0000-4000-8000-000000000002',date='2026-12-01T10:00:00Z';
const report={id:'fixture',observed_at:date,received_at:date,garage_vehicle_id:id,payload:{blockLabel:'Блок A · учебный',details:['Локальная учебная сводка'],maker:'Scania',model:'R450',vehicle:'TRUCK',format:'J1939_DM1',origin:'TRAKSOS',route:'TRUCK_PORT',outcome:'PARTIAL',kind:'OFFLINE_IMPORT',apkVersion:2}};
const payload={subscription:{accountId:'qa-mini',expiresAt:Date.now()+1e8,active:true,hasKey:false},
 reports:{items:[report],next:null},vehicles:{items:[{id,brand:'Scania',model:'R450',plate:'QA-EXACT'}]},
 trailers:{items:[{id:trailer,brand:'Krone',model:'SD',plate:'QA-TRAILER'}]}};
const endpoints={'/api/me/mini-subscription':'subscription','/api/me/mini-reports':'reports','/api/me/mini-garage':'vehicles','/api/me/mini-trailers':'trailers'};
const names={subscription:'Повторить загрузку подписки',vehicles:'Повторить загрузку машин',trailers:'Повторить загрузку прицепов',reports:'Повторить загрузку истории'};
const exe=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||process.env.QA_CHROMIUM;
const browser=await chromium.launch(exe?{executablePath:exe}:{});
const focused=loc=>loc.evaluate(e=>document.activeElement===e);
const focusedVisible=loc=>loc.evaluate(e=>{
 const r=e.getBoundingClientRect();
 return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
});
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  const writes=[],errors=[],reportFilters=[],fail={subscription:true,reports:true,vehicles:true,trailers:true},read={},hold={};
  let reportFault=null;
  try{
   p.on('pageerror',e=>errors.push(e.message));
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-mini');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(!a.startsWith('/api/')){
     const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
     try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
    }
    const ok=json=>r.fulfill({json});
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
    if(a==='/api/me')return ok({id:'qa-mini',roles:['client'],name:'Учебный клиент'});
    const key=endpoints[a];
    if(key){
     read[key]=(read[key]??0)+1;
     if(key==='reports')reportFilters.push(u.searchParams.get('vehicleId'));
     if(hold[key])await hold[key].promise;
     if(key==='reports'&&reportFault==='denied')return r.fulfill({status:403,json:{error:'fixture_access_denied'}});
     if(key==='reports'&&reportFault==='missing')return r.fulfill({status:404,json:{error:'fixture_vehicle_missing'}});
     if(key==='reports'&&reportFault==='malformed')return ok({items:null,next:null});
     if(fail[key])return r.fulfill({status:503,json:{error:'Временная учебная ошибка'}});
     return ok(payload[key]);
    }
    if(a==='/api/me/mini-shared-reports')return ok({items:[],next:null});
    return ok(/(?:legal|offers|notifications|incoming)/.test(a)?[]:{});
   });
   await p.goto(base+'/#/mini-diagnostic');
   const main=p.locator('main'),history=p.getByRole('region',{name:'История диагностик',exact:true});
   const filter=history.getByLabel('Техника из гаража'),heading=history.getByRole('heading',{name:'История диагностик',exact:true});
   const subscription=main.getByRole('heading',{name:'Подписка',exact:true});
   const keyButton=main.getByRole('button',{name:'Получить ключ',exact:true});
   for(const kind of ['reports','subscription','vehicles','trailers']){
    const retry=main.getByRole('button',{name:names[kind],exact:true});await retry.waitFor();
    const snapshot={...read};
    const start=async()=>{
     let release;
     hold[kind]={promise:new Promise(r=>{release=r;}),release:()=>release()};
     await retry.focus();await p.keyboard.press('Enter');
     await retry.locator('xpath=self::*[@aria-disabled="true"]').waitFor();
     assert.ok(await focused(retry),'keep the same retry button during the read: '+kind);
     await p.keyboard.press('Enter');
     return ()=>{hold[kind].release();delete hold[kind];};
    };
    let release=await start();release();
    await retry.locator('xpath=self::*[@aria-disabled="false"]').waitFor();
    assert.ok(await focusedVisible(retry),'repeat failure preserves visible focus: '+kind);

    release=await start();
    // In one case per viewport prove the response yields to the user's new target.
    const move=kind==='trailers'&&(w===390||w===1440);
    if(move)await subscription.focus();
    fail[kind]=false;release();
    await retry.waitFor({state:'hidden'});
    const target=move?subscription:kind==='reports'?heading:kind==='subscription'?subscription:filter;
    assert.ok(await focusedVisible(target),'successful read should focus the right section: '+kind);
    assert.deepEqual(read,{...snapshot,[kind]:snapshot[kind]+2},'no redraw should reread another section');
    if(kind==='subscription'){
     // No activation or secret retrieval; only visual acceptance.
     assert.ok(await keyButton.isEnabled());
     assert.ok((await keyButton.boundingBox()).height>=44);
     await p.keyboard.press('Tab');
     await keyButton.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     assert.ok(await focusedVisible(keyButton));
     assert.ok(await keyButton.evaluate(e=>e.matches(':focus-visible')));
     const contrast=()=>keyButton.evaluate(el=>{
      const c=getComputedStyle(el);
      const luminance=rgb=>rgb.match(/[\d.]+/g).slice(0,3).map(Number).map(v=>v/255)
       .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      if(c.backgroundImage!=='none'||!c.backgroundColor.startsWith('rgb('))return 0;
      const [dark,light]=[luminance(c.color),luminance(c.backgroundColor)].sort((a,b)=>a-b);
      return (light+.05)/(dark+.05);
     });
     assert.ok(await contrast()>=4.5,'focus text contrast');
     if(w===1440){await keyButton.hover();assert.ok(await contrast()>=4.5,'hover text contrast');}

    }
    if(process.env.QA_MINI_SHOTS&&kind==='subscription'&&[320,1440].includes(w))
     await p.screenshot({path:process.env.QA_MINI_SHOTS+'/mini-key-'+w+'.jpg',type:'jpeg',quality:24});
    console.log('PASS Mini independent read retry',kind,w,h);
   }
   assert.equal(await filter.inputValue(),'');
   const reportRequest=q=>new URL(q.url()).pathname==='/api/me/mini-reports';
   const selectedRead=p.waitForRequest(reportRequest);
   await filter.selectOption(id);await selectedRead;
   const refresh=main.getByRole('button',{name:'Обновить подписку и мои диагностики',exact:true});
   await refresh.locator('xpath=self::*[not(@disabled)]').waitFor();
   const reportCount=read.reports;
   const gate=kind=>{let release;hold[kind]={promise:new Promise(done=>{release=done;}),release:()=>release()};};
   gate('vehicles');gate('trailers');
   const garageReads=Promise.all(['mini-garage','mini-trailers'].map(endpoint=>p.waitForRequest(q=>new URL(q.url()).pathname==='/api/me/'+endpoint)));
   await refresh.click();await garageReads;
   await history.getByText('Проверяем технику из гаража…').waitFor();
   assert.equal(read.reports,reportCount,'no report read before garage confirmation');
   const vehicleResponse=p.waitForResponse(q=>new URL(q.url()).pathname==='/api/me/mini-garage');
   hold.vehicles.release();delete hold.vehicles;await vehicleResponse;
   await history.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
   assert.equal(read.reports,reportCount,'no report read while trailer request is still pending');
   payload.reports.next={beforeAt:date,beforeId:id};
   const finalRead=p.waitForResponse(q=>new URL(q.url()).pathname==='/api/me/mini-reports');
   hold.trailers.release();delete hold.trailers;await finalRead;
   await refresh.locator('xpath=self::*[not(@disabled)]').waitFor();
   assert.equal(read.reports,reportCount+1,'exactly one explicit refresh of selected report history');
   assert.equal(reportFilters.at(-1),id,'preserve selected truck');
   assert.equal(await filter.inputValue(),id);
   console.log('PASS QA24H-01-15 single scoped history read',w,h);
   const row=history.getByText(/Блок A · учебный/);
   await row.waitFor();
   const more=history.getByRole('button',{name:'Ещё мои диагностики',exact:true});
   const retryPage=history.getByRole('button',{name:'Повторить загрузку моих диагностик',exact:true});
   const retryReports=history.getByRole('button',{name:names.reports,exact:true});
   const stale=history.getByText('Последний полученный список. Актуальность не подтверждена.',{exact:true});
   const response=status=>p.waitForResponse(r=>reportRequest(r.request())&&r.status()===status);
   fail.reports=true;
   const pageUnavailable=response(503);
   await more.press('Enter');await pageUnavailable;await retryPage.waitFor();
   assert.ok(await row.isVisible(),'same-scope 503 while paging may retain the prior confirmed page');
   fail.reports=false;reportFault='denied';
   const denied=response(403);
   await retryPage.press('Enter');await denied;
   await row.waitFor({state:'detached'});
   await history.getByRole('alert').getByText('Не удалось загрузить историю диагностик').waitFor();
   assert.equal(await retryPage.count(),0,'a denied page cannot be retried using the prior cursor');
   assert.equal(await stale.count(),0,'access refusal removes the previous private list');
   assert.equal(await filter.inputValue(),id);
   reportFault=null;fail.reports=true;
   const unavailable=response(503);
   await retryReports.press('Enter');await unavailable;
   await retryReports.locator('xpath=self::*[@aria-disabled="false"]').waitFor();
   assert.equal(await row.count(),0,'later 503 must not bring back results cleared by 403');
   assert.equal(await stale.count(),0);
   fail.reports=false;await retryReports.press('Enter');await row.waitFor();
   reportFault='missing';
   const missing=response(404);
   await more.press('Enter');await missing;await row.waitFor({state:'detached'});
   reportFault=null;await retryReports.press('Enter');await row.waitFor();
   reportFault='malformed';
   const malformed=response(200);
   await more.press('Enter');await malformed;await row.waitFor({state:'detached'});
   assert.equal(await history.getByText('Пока нет синхронизированных записей.',{exact:true}).count(),0);
   assert.equal(await stale.count(),0);
   assert.equal(reportFilters.at(-1),id,'failure does not silently broaden the history scope');
   console.log('PASS Mini history fails closed on denied/malformed read, retains confirmed page on 503 only',w,h);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  }finally{for(const pending of Object.values(hold))pending.release();await c.close();}
 }
}finally{await browser.close();}
