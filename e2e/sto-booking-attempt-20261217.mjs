import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
async function run(role,width,height,{reopen=false,legacy=false,stale=false}={}){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const receipts=[];let backendOld=legacy,created=0;const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
 const metrics={role,width,height,writes,errors};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
  await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','fixture-account-menu');},mode);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()==='POST'&&(a.endsWith('/book')||a.endsWith('/book-attempt'))){
     writes.push({path:a,payload:q.postDataJSON(),key:q.headers()['idempotency-key']??null});
     if(backendOld&&a.endsWith('/book-attempt'))
       return r.fulfill({status:404,json:{error:'unknown_route',message:'Учебный маршрут недоступен'}});
     if(!created)created++;
     if(writes.length===1)return r.fulfill({status:503,json:{error:'fixture-lost-response',message:'Учебный ответ потерян'}});
     return ok({id:'11111111-2222-4333-8444-000000000033'});
   } if(q.method()!=='GET')return r.abort();
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id,name:'Учебный пользователь',phone:'+79000000011',roles:[roleKey],owner_id:role==='driver'?'test-owner':null,
    ...(role==='master'||role==='tow'?{performer:{kind:role,availability:'offline'}}:{})});
   if(a==='/api/notifications/unread-count')return ok({count:0});
   if(a.endsWith('/book-receipt')){
     receipts.push(q.headers()['idempotency-key']??null);
     return ok({version:1,booking:created?{id:'11111111-2222-4333-8444-000000000033'}:null});
   }
   if(a.startsWith("/api/services/"))return ok({name:"Учебная СТО",address:"Учебный адрес",closedToday:false,
     ...(backendOld?{}:{bookingAttemptVersion:1}),staff:{electric:"own"}});
   if(a==="/api/vehicles")return ok([{id,brand:"КамАЗ",model:"54901",plate:"Учебный №10"}]);
   if(a==="/api/me/mini-trailers")return ok({items:[]});
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const route=base+'/#/services/'+id+'/book?need=electric';
  const submit=page.getByRole('button',{name:'Отправить запрос'});
  await page.goto(route);
  await page.getByText('Учебный №10',{exact:true}).waitFor();
  await page.getByPlaceholder('Что беспокоит').fill('Синтетическое намерение');
  if(stale)backendOld=true; // cached detail is new, actual server has rolled back.
  await submit.click();
  await page.getByText(stale?'Учебный маршрут недоступен':'Учебный ответ потерян',{exact:true}).waitFor();
  assert.equal(writes.length,1);
  assert(writes[0].path.endsWith(legacy?'/book':'/book-attempt'));
  if(legacy)assert.equal(writes[0].key,null);else assert.match(writes[0].key,/^[0-9a-f-]{36}$/i);
  const retry=page.getByRole('button',{name:'Повторить отправку',exact:true});
  await retry.waitFor();
  if(legacy){
   assert.equal(await retry.isDisabled(),true);
   backendOld=false;
   await page.reload();await retry.waitFor();
   assert.equal(await retry.isDisabled(),true);
   assert.equal(await page.getByRole('button',{name:'Проверить отправку'}).count(),0);
   await page.getByRole('button',{name:'После проверки начать новую запись'}).waitFor();
   const dialog=page.waitForEvent('dialog').then(d=>d.accept());
   await Promise.all([dialog,page.getByRole('button',{name:'После проверки начать новую запись'}).click()]);
   assert.equal(writes.length,1);
   assert.deepEqual(receipts,[]);
  }else if(stale){
   assert.equal(created,0);
   backendOld=false;
   await page.reload();
   await page.getByRole('button',{name:'Проверить отправку'}).click();
   await page.getByText(/Запись пока не найдена/).waitFor();
   await page.getByPlaceholder('Что беспокоит').fill('Синтетическое намерение');
   const p=page.waitForResponse(r=>r.url().endsWith('/book-attempt')&&r.status()===200);
   await retry.click();await p;
   assert.deepEqual(writes[0],writes[1]);
   assert.equal(created,1);
  }else if(reopen){
   backendOld=true;await page.reload();await retry.waitFor();
   assert.equal(await retry.isDisabled(),true);
   assert.equal(await page.getByRole('button',{name:'Проверить отправку'}).count(),0);
   backendOld=false;await page.reload();
   await page.getByRole('button',{name:'Проверить отправку'}).click();
   await page.waitForURL(/booking\/11111111-2222-4333-8444-000000000033/);
   assert.equal(writes.length,1);
   assert.deepEqual(receipts,[writes[0].key]);
  }else{
   const comments=page.getByPlaceholder('Что беспокоит');
   assert.equal(await comments.inputValue(),'Синтетическое намерение');
   await comments.fill('Новые поля');await retry.click();
   await page.getByText('Поля изменились. Сначала проверьте результат предыдущей отправки.').waitFor();
   assert.equal(writes.length,1);
   await comments.fill('Синтетическое намерение');
   const p=page.waitForResponse(r=>r.url().endsWith('/book-attempt')&&r.status()===200);
   await retry.click();await p;
   assert.equal(writes.length,2);
   assert.deepEqual(writes[0],writes[1]);
   await page.waitForURL(/booking\/11111111-2222-4333-8444-000000000033/);
  }
  assert.deepEqual(errors,[]);
  console.log(role,width,height,'same key or read-only recovery, legacy/rollback cannot blindly retry',reopen,legacy,stale);
 }catch(e){console.error('Failed',role,width,height,metrics,String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}finally{await ctx.close();}
}

// One same-ID client journey: entirely intercepted mock responses. The
// previous retry/rollback cases above remain unchanged and independent.
async function linkedJourney(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const stationId='11111111-2222-4333-8444-000000000061',vehicleId='11111111-2222-4333-8444-000000000062',
   bookingId='11111111-2222-4333-8444-000000000063',number=96003;
 const station={id:stationId,name:'Учебный сервис маршрута',address:'Учебный проезд',hours:'08:00–21:00',
   distanceKm:null,load:0,lat:null,lng:null,brands:['КамАЗ'],staff:{electric:'own'},conditions:[],accepts:[],
   rating:4.7,reviews:1,verification:'approved',popularity:'new',closedToday:false,openNow:true,
   knowsBrand:null,bookingAttemptVersion:1};
 const vehicle={id:vehicleId,brand:'КамАЗ',model:'54901',plate:'Учебный маршрут №62'};
 const other={...station,id:'11111111-2222-4333-8444-000000000064',name:'Другая учебная СТО'};
 const writes=[],receipts=[],detailReads=[],listReads=[],unexpectedWrites=[],errors=[];
 let committed=null,closed=false;
 const record=()=>({id:bookingId,number,status:closed?'closed':'new',
   statusName:closed?'Закрыта':'Запрос отправлен',center:{name:station.name,address:station.address},
   needName:'Электрика',vehicle,whenDay:committed.payload.day,whenTime:committed.payload.time,
   arrival:committed.payload.arrival,works:[],notes:[],reviewStars:null,
   ...(closed?{paymentStatus:'awaiting_payment'}:{})});
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.addInitScript(({mode,role})=>{
   localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',mode);
   localStorage.setItem('traksos.token','fixture-linked-journey');
   localStorage.setItem('traksos.svcsearch.v2:qa-linked-'+role,JSON.stringify({place:'center',radius:0,sort:'near'}));
   Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
     getCurrentPosition(_success,fail){fail({code:1,message:'Fixture deliberately has no physical location'});}
   }});
  },{mode,role});
  // No connection is made to any WebSocket server; all network requests below
  // are completed from local build assets or invented objects, never continued.
  await ctx.routeWebSocket('**/*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({status,json});
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
   if(q.method()==='POST'&&a==='/api/services/'+stationId+'/book-attempt'){
    writes.push({key:q.headers()['idempotency-key']??null,payload:q.postDataJSON()});
    if(writes.length!==1)return j({error:'unexpected_duplicate'},409);
    committed=writes[0];
    return j({error:'fixture-lost-response',message:'Учебный ответ потерян'},503);
   }
   if(q.method()!=='GET'){unexpectedWrites.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return j({id:'qa-linked-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:[roleKey],
    owner_id:role==='driver'?'qa-linked-fleet':null});
   if(a==='/api/notifications/unread-count')return j({count:0});
   if(a==='/api/services')return j([station,other]);
   if(a==='/api/services/'+stationId)return j({...station,reviews:[]});
   if(a==='/api/services/'+stationId+'/book-receipt'){
    const key=q.headers()['idempotency-key']??null;receipts.push(key);
    return j({version:1,booking:committed&&key===committed.key?{id:bookingId}:null});
   }
   if(a==='/api/vehicles')return j([vehicle]);
   if(a==='/api/me/mini-trailers')return j({items:[]});
   if(a==='/api/bookings'){
    listReads.push({created:!!committed,closed});return j(committed?[record()]:[]);
   }
   if(a==='/api/bookings/'+bookingId){
    detailReads.push({created:!!committed,closed});
    return committed?j(record()):j({error:'fixture_not_created'},404);
   }
   if(a.startsWith('/api/bookings/')||a.startsWith('/api/services/'))return j({error:'fixture_wrong_identity'},404);
   if(a.startsWith('/api/'))return j([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const href='#/booking/'+bookingId;
  await page.goto(base+'/#/services');
  await page.getByRole('heading',{name:'Найти рембазу',exact:true}).waitFor();
  await page.getByRole('button',{name:'Электрика',exact:true}).click();
  const serviceLink=page.locator('a[href^="#/services/'+stationId+'?"]');
  await serviceLink.waitFor();assert.equal(await serviceLink.count(),1);
  await serviceLink.click();
  await page.getByRole('heading',{name:station.name,exact:true}).waitFor();
  await page.getByRole('link',{name:'Записаться',exact:true}).click();
  await page.getByRole('heading',{name:'Запись в сервис',exact:true}).waitFor();
  await page.getByRole('button',{name:'Электрика',exact:true}).and(page.locator('[aria-pressed="true"]')).waitFor();
  await page.getByText(vehicle.plate,{exact:true}).waitFor();
  const vehicleButton=page.getByRole('button').filter({hasText:vehicle.plate});
  await vehicleButton.click();assert.equal(await vehicleButton.getAttribute('aria-pressed'),'true');
  const day=page.locator('input[type=date]');const tomorrow=page.getByRole('button',{name:'Завтра',exact:true});
  await tomorrow.click();const selectedDay=await day.inputValue();
  const note='Учебная заявка без реальной отправки';
  await page.getByPlaceholder('Что беспокоит').fill(note);
  await page.getByRole('button',{name:'Своим ходом',exact:true}).click();
  await page.getByPlaceholder('Например, 14:00').fill('14:20');
  await page.getByRole('button',{name:'Отправить запрос',exact:true}).click();
  await page.getByText('Учебный ответ потерян',{exact:true}).waitFor();
  assert.equal(writes.length,1);assert.match(writes[0].key,/^[0-9a-f-]{36}$/i);
  assert.equal(writes[0].payload.vehicleId,vehicleId);assert.equal(writes[0].payload.need,'electric');
  assert.equal(writes[0].payload.day,selectedDay);assert.equal(writes[0].payload.arrival,'self');
  assert.equal(writes[0].payload.time,'14:20');
  assert.equal(writes[0].payload.comment,note);
  await page.getByRole('button',{name:'Проверить отправку',exact:true}).click();
  await page.waitForURL(u=>u.hash===href);
  assert.deepEqual(receipts,[writes[0].key]);assert.equal(writes.length,1);
  const detail=async statusName=>{
   await page.getByRole('heading',{name:'Ремонт на рембазе',exact:true}).waitFor();
   await page.getByText('№'+number+' · Электрика',{exact:true}).waitFor();
   await page.locator('main .pill').filter({hasText:new RegExp('^'+statusName+'$')}).waitFor();
   assert.match(await page.locator('main').innerText(),/Учебный сервис маршрута/);
   assert.match(await page.locator('main').innerText(),/Учебный маршрут №62/);
  };
  await detail('Запрос отправлен');
  async function historyFromMenu(){
   const account=page.locator('header.top .account-menu');
   const menu=account.locator(':scope > summary');await menu.waitFor({state:'visible'});
   if(await account.getAttribute('open')===null)await menu.click();
   const group=account.locator('details.web-cabinet-menu-group[data-group="history"]');
   const link=group.locator('a[href="#/orders/history"]');await link.waitFor({state:'attached'});
   assert.equal(await link.count(),1);
   if(await group.getAttribute('open')===null)await group.locator(':scope > summary').click();
   await link.click();await page.waitForURL(u=>u.hash==='#/orders/history');
  }
  const exactRow=page.locator('main a[href="'+href+'"]');
  await historyFromMenu();
  await page.getByText('Здесь появятся прошлые задачи:',{exact:false}).waitFor();assert.equal(await exactRow.count(),0);
  await page.getByRole('tab',{name:/^Сейчас(?: · \d+)?$/}).click();
  await page.waitForURL(u=>u.hash==='#/orders');
  await exactRow.waitFor();assert.equal(await exactRow.count(),1);
  assert.match(await exactRow.innerText(),/№96003/);assert.match(await exactRow.innerText(),/Учебный маршрут №62/);
  assert.match(await exactRow.innerText(),/Запрос отправлен/);
  await exactRow.click();await page.waitForURL(u=>u.hash===href);await detail('Запрос отправлен');
  await historyFromMenu();await page.getByRole('tab',{name:/^Сейчас(?: · \d+)?$/}).click();await exactRow.waitFor();
  // Ordinary reload reads an invented changed state; no completion action or
  // payment is sent. Verify that only this same receipt's row moves sections.
  closed=true;await page.reload();
  await page.getByText('Открытых записей на СТО сейчас нет.',{exact:false}).waitFor();
  assert.equal(await exactRow.count(),0);
  await page.getByRole('tab',{name:'История',exact:true}).click();await exactRow.waitFor();
  assert.equal(await exactRow.count(),1);assert.match(await exactRow.innerText(),/№96003/);
  assert.match(await exactRow.innerText(),/Закрыта/);
  await exactRow.click();await page.waitForURL(u=>u.hash===href);await detail('Закрыта');
  await page.locator('.banner').getByText('Работы подтверждены',{exact:true}).waitFor();
  await page.getByText('Платёж ожидает подтверждения в TrakSOS.',{exact:false}).waitFor();
  // Reload creates a fresh document; Back then uses the explicit fallback route.
  await page.reload();await detail('Закрыта');
  const fallbackBack=page.locator('main a.note[href="#/orders/history"]').filter({hasText:'← Заявки'});
  await fallbackBack.waitFor();await fallbackBack.click();
  await page.waitForURL(u=>u.hash==='#/orders/history');
  await exactRow.waitFor();assert.equal(await exactRow.count(),1);
  assert.match(await exactRow.innerText(),/Закрыта/);
  assert.ok(listReads.some(x=>x.created&&!x.closed)&&listReads.some(x=>x.closed));
  assert.ok(detailReads.some(x=>x.created&&!x.closed)&&detailReads.some(x=>x.closed));
  assert.equal(writes.length,1);assert.deepEqual(receipts,[writes[0].key]);
  assert.deepEqual(unexpectedWrites,[]);assert.deepEqual(errors,[]);
  console.log('PASS linked synthetic STO receipt, current and archive',role,width,height);
 }finally{await ctx.close();}
}

try{
 if(process.env.ROLE){
  for(const [w,h] of JSON.parse(process.env.VIEWS))await run(process.env.ROLE,w,h,{reopen:process.env.REOPEN==='1',legacy:process.env.LEGACY==='1',stale:process.env.STALE==='1'});
 }else{
  for(const role of ['owner','driver']){
   await run(role,390,844);
   await run(role,1440,900,{reopen:true});
  }
  await run('owner',390,844,{legacy:true});
  await run('owner',390,844,{stale:true});
  for(const role of ['owner','driver']){
   await linkedJourney(role,390,844);
   await linkedJourney(role,1440,900);
  }
 }
}finally{await browser.close();}
