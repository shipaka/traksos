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
 }
}finally{await browser.close();}
