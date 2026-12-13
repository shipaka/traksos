import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {resolve,extname} from 'node:path';
const base='http://admin-drill-test.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webp':'image/webp','.webmanifest':'application/manifest+json'};
async function common(r){
 const a=new URL(r.request().url()).pathname;
 if(a.startsWith('/api/')){
   const json=a==='/api/health'?{ok:true,sandbox:true,buildRevision:revision}:a==='/api/me'?{id:'qa-admin',roles:['admin'],name:'Учебный администратор'}:{};
   return r.fulfill({json});
 }
 const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
 try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
}
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id=n=>'d613e000-5d26-4b46-b5aa-'+String(n).padStart(12,'0'),t='2026-12-12T12:00:00Z';
const stage={id:id(11),number:8111,stage_no:1,status:'working',client_name:'Учебный клиент',client_id:id(7),performer_id:id(8),performer_name:'Учебный мастер',vehicle_id:id(9),reason:'Учебный осмотр',service:'master',created_at:t};
const caseRow={id:id(11),number:8111,client_name:'Учебный клиент',vehicle_brand:'Учебная Scania',vehicle_plate:'QA8111',opened_at:t,has_active:true};
const book={id:id(12),number:8112,stage_no:2,center_name:'Учебная СТО',status:'requested',when_day:'2026-12-18',when_time:'10:00',need:'Учебная запись'};
const detail={root_id:id(11),case_number:'Учебная заявка №8111',multi:true,stages:[stage],bookings:[book],vehicle:{id:id(9),brand:'Scania',model:'R450',plate:'QA8111',owner_id:id(7)}};
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:w===1440?'no-preference':'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  const writes=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-admin');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    const ok=json=>r.fulfill({json});
    if(a==='/api/admin/cases')return ok({items:[caseRow],hasMore:false,nextBefore:null});
    if(a==='/api/admin/cases/'+id(11))return ok(detail);
    if(a.includes('/vehicle-history'))return ok({items:[],hasMore:false,nextBefore:null});
    return common(r);
   });
   await p.goto(base+'/#/admin/section/cases');
    const opener=p.getByRole('button',{name:'Открыть заявку №8111',exact:true}),d=p.getByRole('dialog',{name:'Подробности заявки'});
    await opener.waitFor();await opener.press('Enter');
    const order=d.getByRole('button',{name:/Этап 1 · заказ №8111/}),booking=d.getByRole('button',{name:/Этап 2 · СТО · запись №8112/});
    const back=d.getByRole('button',{name:/Вернуться к обращению/});
    await order.press('Enter');await d.getByRole('heading',{name:'Рабочая заявка №8111'}).waitFor();
    await back.press('Enter');await order.waitFor();assert.ok(await order.evaluate(e=>document.activeElement===e));
    await booking.press('Enter');await d.getByRole('heading',{name:'Запись СТО №8112'}).waitFor();
    assert.equal(await d.getByRole('link',{name:/Открыть полную запись/}).getAttribute('href'),'#/booking/'+id(12));
    await p.keyboard.press('Escape');await booking.waitFor();assert.ok(await booking.evaluate(e=>document.activeElement===e));
    await order.press('Enter');
    const vehicle=d.getByRole('button',{name:/Автомобиль и история ТС/});
    const owner=d.getByRole('button',{name:/Владелец · открыть профиль/});
    await vehicle.press('Enter');await d.getByRole('heading',{name:'Карточка автомобиля'}).waitFor();
    await owner.press('Enter');
    const nestedBack=d.getByRole('button',{name:/На предыдущий экран/});
    await nestedBack.waitFor();await nestedBack.press('Enter');await owner.waitFor();
    assert.ok(await owner.evaluate(e=>document.activeElement===e));
    await p.keyboard.press('Escape');await vehicle.waitFor();
    assert.ok(await vehicle.evaluate(e=>document.activeElement===e));
    await p.keyboard.press('Escape');await order.waitFor();
    assert.ok(await order.evaluate(e=>document.activeElement===e));
    await p.keyboard.press('Escape');await d.waitFor({state:'hidden'});
    assert.ok(await opener.evaluate(e=>document.activeElement===e));
    console.log('PASS nested order → vehicle → owner and one-level return',w,h);
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  }catch(e){console.error('GROUP_FAIL',w,h,e.message,(await p.locator('body').innerText()).slice(-1800));process.exitCode=1;}
  finally{await c.close();}
 }
} finally{await b.close();}
