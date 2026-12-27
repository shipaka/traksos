import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {resolve,extname} from 'node:path';
// Built web bundle with a route-fulfilled origin and no access to a real server.
const base='http://admin-readonly-test.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const mimes={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
async function common(r){
 const path=new URL(r.request().url()).pathname;
 if(!path.startsWith('/api/')){
  const file=resolve(root,path==='/'?'index.html':'.'+path);
  if(!file.startsWith(root+'/'))return r.abort();
  try{return await r.fulfill({path:file,contentType:mimes[extname(file)]});}
  catch{return r.fulfill({status:404,body:'Not found'});}
 }
 const ok=json=>r.fulfill({json});
 if(path==='/api/health')return ok({ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown'});
 if(path==='/api/me')return ok({id:'qa-admin',roles:['admin'],name:'Учебный администратор'});
 return ok(/(?:legal|offers|notifications|incoming)/.test(path)?[]:{});
}
const out=process.env.QA_LOG;
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id=n=>'d613e000-5d26-4b46-b5aa-'+String(n).padStart(12,'0'),t='2026-12-12T12:00:00Z';
const queue=[{id:id(101),number:8101,is_sos:true,status:'searching',address:'Учебный проспект',client_name:'Учебный клиент',service:'master',created_at:t,events:[],active_total:7}];
const stage={id:id(11),number:8111,stage_no:1,status:'working',client_name:'Учебный клиент',client_id:id(7),performer_id:id(8),performer_name:'Учебный мастер',vehicle_id:id(9),reason:'Учебный осмотр',service:'master',created_at:t};
const caseRow={id:id(11),number:8111,client_name:'Учебный клиент',vehicle_brand:'Учебная Scania',vehicle_plate:'QA8111',opened_at:t,has_active:true};
const book={id:id(12),number:8112,stage_no:2,center_name:'Учебная СТО',status:'requested',when_day:'2026-12-18',when_time:'10:00',need:'Учебная запись'};
const detail={root_id:id(11),case_number:'Учебная заявка №8111',multi:true,stages:[stage],bookings:[book],vehicle:{id:id(9),brand:'Scania',model:'R450',plate:'QA8111',owner_id:id(7)}};
const describe=p=>p.evaluate(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return {tag:e?.tagName,text:e?.textContent?.trim().slice(0,82),aria:e?.getAttribute('aria-label'),visible:!!(r&&e?.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2))),y:r?.top};});
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])for(const surface of ['dispatch','cases']){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:w===1440?'no-preference':'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);let demandFail=true,liveFail=false,demandGate=null;
  const writes=[],errors=[],reads={demand:0,live:0};p.on('pageerror',e=>errors.push(e.message));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-admin');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    const ok=json=>r.fulfill({json}),bad=()=>r.fulfill({status:503,json:{error:'Временная учебная ошибка'}});
    if(a==='/api/admin/live'){reads.live++;return liveFail?bad():ok(queue);}
    if(a==='/api/admin/demand'){reads.demand++;if(demandGate)await demandGate;return demandFail?bad():ok({incidents:[],unresolvedNoPerformer:{total:1,items:[{...queue[0],id:id(102),number:8102,status:'no_performer',review_state:'investigating'}]}});}
    if(a==='/api/admin/settings')return ok({dispatch:{auctionMinutes:10,sosAuctionSeconds:60,offerFloor:0.75,offerCeil:1.5,ringSeconds:15,priorityFirst:false}});
    if(a==='/api/admin/cases')return ok({items:[caseRow],hasMore:false,nextBefore:null});
    if(a==='/api/admin/cases/'+id(11))return ok(detail);
    if(a.includes('/vehicle-history'))return ok({items:[],hasMore:false,nextBefore:null});
    return common(r,'admin');
   });
   await p.goto(base+'/#/admin/section/'+surface);
   if(surface==='dispatch'){
    const panel=p.locator('.dispatcher-desk'),live=panel.getByRole('link',{name:'Открыть заявку №8101',exact:true});
    const history=panel.getByRole('link',{name:'Открыть заявку №8102',exact:true});
    const retry=panel.getByRole('button',{name:'Повторить запросы к серверу',exact:true});
    await retry.waitFor();await live.waitFor();
    await panel.getByText('Получено 1 из 7 активных заявок.',{exact:false}).waitFor({state:'visible'});
    assert.match(await panel.getByRole('button',{name:/Все полученные/}).innerText(),/1/);
    let search=panel.getByRole('searchbox');
    await search.fill('нет матчей');await panel.getByText('По фильтру: 0 из 1 полученных.').waitFor();
    await panel.getByRole('button',{name:'Сбросить поиск'}).press('Enter');await live.waitFor();
    assert.equal(await search.inputValue(),'');
    const historyState=panel.locator('[data-refresh-status="dispatch-demand"]');
    const focused=el=>el.evaluate(e=>document.activeElement===e);
    const heldRetry=async()=>{
      let release;demandGate=new Promise(r=>{release=r;});
      await retry.focus();await p.keyboard.press('Enter');
      await historyState.getByText('Обновляем историю…',{exact:true}).waitFor();
      assert.ok(await focused(historyState),'focus stays in history during the read');
      return ()=>{release();demandGate=null;};
    };
    const prior={...reads};let release=await heldRetry();release();
    await retry.waitFor();assert.ok(await focused(retry),'repeat failure preserves the retry focus');
    release=await heldRetry();demandFail=false;release();
    await history.waitFor();assert.ok(await focused(historyState),'success restores the history status focus');
    assert.ok((await describe(p)).visible,'the restored status receives pointer at its center');
    await p.keyboard.press('Tab');assert.ok(await focused(history),'next Tab reaches the first restored history row');
    assert.equal(reads.demand,prior.demand+2);assert.equal(reads.live,prior.live);
    if(out&&[320,568,1440].includes(w))await p.screenshot({path:out+'/demand-tab-'+w+'.jpg',type:'jpeg',quality:24});
    demandFail=true;
    await panel.getByRole('button',{name:'Обновить данные'}).press('Enter');await retry.waitFor();await live.waitFor();
    release=await heldRetry();await search.focus();demandFail=false;release();
    await history.waitFor();assert.ok(await focused(search),'history success does not steal focus');
    liveFail=true;await panel.getByRole('button',{name:'Обновить данные'}).press('Enter');await retry.waitFor();assert.equal(await live.count(),0);await history.waitFor();assert.ok(await history.isVisible());
    liveFail=false;await retry.focus();await p.keyboard.press('Enter');await live.waitFor();
    console.log('LIVE_ONLY',w,h,JSON.stringify(await describe(p)));
    assert.ok(await history.isVisible());assert.ok(await panel.getByText(/Получено 1 из 7/).isVisible());
    console.log('PASS dispatch count, search, partial failures and independent reads',w,h);
   }else{
    const opener=p.getByRole('button',{name:'Открыть заявку №8111',exact:true}),d=p.getByRole('dialog',{name:'Подробности заявки'});
    await opener.waitFor();await opener.press('Enter');
    const order=d.getByRole('button',{name:/Этап 1 · заказ №8111/}),booking=d.getByRole('button',{name:/Этап 2 · СТО · запись №8112/});
    const back=d.getByRole('button',{name:/Вернуться к обращению/});
    const enter=async(trigger,title,method)=>{
      await trigger.evaluate(e=>e.scrollIntoView({block:'end'}));
      if(method==='pointer')await trigger.click();else await trigger.press('Enter');
      const heading=d.getByRole('heading',{name:title,exact:true});
      await heading.waitFor();
      const fits=loc=>loc.evaluate(e=>{
        const r=e.getBoundingClientRect(),body=e.closest('.case-detail-body').getBoundingClientRect();
        return r.top>=body.top-1&&r.bottom<=body.bottom+1&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      });
      assert.equal(await d.locator('.case-detail-body').evaluate(e=>e.scrollTop),0,'enter the new pane at the top');
      assert.ok(await fits(heading)&&await fits(back),'heading and return both visible: '+title+' '+w+'×'+h);
      assert.ok(await heading.evaluate(e=>document.activeElement===e),'announce the identity of the newly opened pane');
      await p.keyboard.press('Tab');assert.ok(await back.evaluate(e=>document.activeElement===e));
    };
    await enter(order,'Рабочая заявка №8111','keyboard');
    if(out&&[320,568,1440].includes(w))await p.screenshot({path:out+'/nested-'+w+'.jpg',type:'jpeg',quality:24});
    await back.press('Enter');await order.waitFor();assert.ok(await order.evaluate(e=>document.activeElement===e));
    await enter(booking,'Запись СТО №8112','pointer');
    assert.equal(await d.getByRole('link',{name:/Открыть полную запись/}).getAttribute('href'),'#/booking/'+id(12));
    await p.keyboard.press('Escape');await booking.waitFor();assert.ok(await booking.evaluate(e=>document.activeElement===e));
    await order.press('Enter');
    const vehicle=d.getByRole('button',{name:/Автомобиль и история ТС/});
    await vehicle.press('Enter');
    await d.getByRole('heading',{name:'Карточка автомобиля'}).waitFor();
    // Escape leaves exactly one drill level, then returns to the registry.
    await p.keyboard.press('Escape');
    await d.getByRole('heading',{name:'Рабочая заявка №8111'}).waitFor();
    assert.ok(await vehicle.evaluate(e=>document.activeElement===e),'Escape restores the vehicle opener at the previous level');
    assert.equal(await order.count(),0,'the overview must not be visible after only one Escape');
    await p.keyboard.press('Escape');
    await order.waitFor();assert.ok(await order.evaluate(e=>document.activeElement===e));
    await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
    assert.ok(await opener.evaluate(e=>document.activeElement===e));
    console.log('PASS direct nested order/STO return and registry focus',w,h);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  }catch(e){console.error('GROUP_FAIL',surface,w,h,e.message,(await p.locator('body').innerText()).slice(-1800));process.exitCode=1;}
  finally{await c.close();}
 }
} finally{await b.close();}
