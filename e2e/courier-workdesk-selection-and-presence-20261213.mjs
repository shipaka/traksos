import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://courier-desk.invalid',root=resolve('web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const res=[];
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const card=(n,stage)=>({id:id(n),shopOrderId:id(n+1000),orderNumber:n,status:stage,items:[{productId:id(n+2000),name:'Учебный фильтр '+n,qty:2}],deliveryAddress:'Учебная улица, дом '+n,codeAttemptsRemaining:5,updatedAt:'2026-12-13T10:00:00Z'});
const A=card(5501,'assigned'),B={...card(5502,'code_verified'),deliveryAddress:A.deliveryAddress},C={...card(5503,'picked_up'),deliveryAddress:null};
async function run(width,height,phone=false){
 const wide=width>=900,ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(phone?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 let rows=[A,B,C],presenceFail=true,holdPresence=null,presenceReadStarted=false,holdJobs=null;
 const waitFor=async test=>{for(let i=0;i<100&&!test();i++)await new Promise(r=>setTimeout(r,25));assert.ok(test());};
 const errors=[],writes=[],presenceWrites=[],sockets=[],reads=[],metrics={width,height,phone,wide};
 try{
 p.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','courier');localStorage.setItem('traksos.token','fixture-courier-workdesk-only');});
 await ctx.routeWebSocket('**/ws?*',s=>sockets.push(s));
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()==='PUT'&&a==='/api/courier/presence'){presenceWrites.push(q.postDataJSON());return ok({});}
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-courier',name:'Учебный курьер',roles:['courier']});
  if(a.startsWith('/api/courier/'))reads.push(a);
  if(a==='/api/courier/presence'){
    if(holdPresence){presenceReadStarted=true;await holdPresence;}
    return presenceFail?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({online:true});
  }
  if(a==='/api/courier/jobs/page'){
   if(holdJobs)await holdJobs;
   return ok({view:u.searchParams.get('view'),page:Number(u.searchParams.get('page')),pageSize:30,total:rows.length,totalUnits:rows.length*2,items:rows});
  }
  if(a.startsWith('/api/courier/jobs/'))return ok([A,B,C].find(c=>a.endsWith(c.id)));
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 const section=wide?p.locator('main.courier-pc'):p.locator('main.courier-android');
 const focus=()=>p.evaluate(()=>{let e=document.activeElement;return e===document.body?'BODY':e?.getAttribute('role')||e?.textContent?.trim().slice(0,100);});
 const shot=s=>process.env.QA_SHOTS&&[390,1440,900].includes(width)?p.screenshot({path:process.env.QA_SHOTS+'/'+width+'-'+s+'.png'}):Promise.resolve();
 await p.goto(base+'/#/courier');
 const retry=section.getByRole('button',{name:wide?'Повторить проверку статуса линии':'Повторить',exact:true});
 await retry.waitFor();await p.waitForTimeout(380);await retry.waitFor();await shot('presence-fail');
 await retry.focus();presenceFail=false;await p.keyboard.press('Enter');const sw=section.getByRole('switch');await sw.waitFor();
 await p.waitForFunction(()=>document.querySelector('main [role=switch]')?.getAttribute('aria-checked')==='true');
 await p.waitForFunction(()=>document.activeElement?.getAttribute('role')==='switch');
 metrics.presenceFocus=await focus();
 if(width===390){
   let release;
   presenceReadStarted=false;
   holdPresence=new Promise(r=>{release=r;});
   await sw.click();
   await waitFor(()=>presenceReadStarted);
   assert.deepEqual(presenceWrites,[{online:false}]);
   assert.equal(await p.locator('.toast').filter({hasText:'Вы не на линии'}).count(),0);
   assert.ok(await sw.isDisabled());
   assert.match(await sw.innerText(),/Сверяем статус…/);
   release();holdPresence=null;
   await p.waitForFunction(()=>{const e=document.querySelector('main [role=switch]');return e?.getAttribute('aria-checked')==='true'&&!e.disabled&&e.textContent.includes('На линии');});
   assert.equal(await p.locator('.toast').filter({hasText:'Вы не на линии'}).count(),0);
   console.log('PASS courier presence only displays reconciled result');
 }
 const counters=section.locator(wide?'.courier-pc-stats':'.courier-overview');
 await counters.getByText('6',{exact:true}).waitFor();
 const cards=counters.locator('a');
 assert.equal(await cards.count(),2,'deliveries and parcels are distinct; duplicate fake stop count is gone');
 assert.deepEqual(await cards.locator('strong').allTextContents(),['3','6']);
 assert.deepEqual(await cards.locator('small').allTextContents(),[wide?'Активные рейсы':'Мои доставки','Посылки']);
 assert.equal(await counters.getByText('Остановки',{exact:true}).count(),0);
 if(!wide)await section.getByRole('link',{name:'Другие доставки · 2'}).waitFor();
 await shot('trip-and-parcel-counters');
 if(wide){
  const first=section.getByRole('heading',{name:'Доставка №5501',exact:true});
  await first.waitFor();
  const support=section.getByRole('link',{name:'Поддержка по этой доставке',exact:true});
  const supportPath=id=>'#/support/new?delivery='+encodeURIComponent(id);
  assert.equal(await support.getAttribute('href'),supportPath(A.id));
  const select=section.getByRole('button',{name:'Выбрать доставку 5502',exact:true});
  await select.press('Enter');await section.getByRole('heading',{name:'Доставка №5502',exact:true}).waitFor();
  metrics.selection=await select.evaluate(e=>({label:e.getAttribute('aria-label'),pressed:e.getAttribute('aria-pressed'),current:e.getAttribute('aria-current'),class:e.className}));
  assert.equal(metrics.selection.pressed,'true');
  assert.equal(await support.getAttribute('href'),supportPath(B.id));
  const progress=section.getByRole('list',{name:'Состояние доставки'});
  const step=progress.locator('[aria-current=step]');
  assert.equal(await step.count(),1);
  assert.match(await step.innerText(),/Код проверен/);
  assert.ok(await progress.getByText('Вручено',{exact:true}).isVisible());
  assert.equal(await progress.getByText('Вручено',{exact:true}).evaluate(e=>e.closest('li').classList.contains('done')),false);

  const open=section.getByRole('link',{name:'Продолжить доставку',exact:true});
  metrics.before=await open.getAttribute('href');
  await shot('selected');
  await open.press('Enter');await p.locator('main.courier-detail').getByRole('heading',{name:'Доставка №5502',exact:true}).waitFor();
  await p.evaluate(()=>history.back());await section.getByRole('heading',{name:'Доставка №5502',exact:true}).waitFor();
  metrics.back=await open.getAttribute('href');assert.equal(metrics.back,metrics.before);
  await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Продолжить доставку');
  await select.focus();
  const selected=[...sockets]; if(!selected.length)throw Error('Missing local socket');
  let releaseJobs;
  holdJobs=new Promise(r=>{releaseJobs=r;});
  rows=[A,C];await sockets.at(-1).send(JSON.stringify({type:'shop',shopOrderId:B.shopOrderId}));
  try{
   const generic=section.getByRole('link',{name:'Связаться с поддержкой',exact:true});
   await generic.waitFor();
   assert.equal(await generic.getAttribute('href'),'#/support');
   assert.equal(await support.count(),0,'unconfirmed cached delivery cannot be linked');
  }finally{releaseJobs();holdJobs=null;}
  const removed=section.getByText('Выбранная доставка больше недоступна. Выберите другую доставку.',{exact:true});
  await removed.waitFor();await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Выбранная доставка больше недоступна.'));
  assert.equal(await open.count(),0);assert.equal(await section.getByRole('link',{name:'Открыть доставку',exact:true}).count(),0);
  assert.equal(await support.count(),0,'removed selection must never link the previous delivery');
  assert.equal(await section.locator('button[aria-pressed=true][data-courier-choice]').count(),0);
  await shot('changed');
  await section.getByRole('button',{name:'Выбрать доставку 5503',exact:true}).press('Enter');
  await section.getByRole('heading',{name:'Доставка №5503',exact:true}).waitFor();
  assert.ok((await open.getAttribute('href')).endsWith(C.id));
  assert.equal(await support.getAttribute('href'),supportPath(C.id));
  metrics.visual=await section.evaluate(e=>({viewport:innerWidth,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,images:[...e.querySelectorAll('img')].map(i=>[i.complete,i.naturalWidth]),sizes:[...e.querySelectorAll('.courier-pc-route-line button')].map(b=>[b.getBoundingClientRect().width,b.getBoundingClientRect().height]),cta:(()=>{let b=e.querySelector('.courier-pc-cta'),s=getComputedStyle(b);return [s.color,s.backgroundImage,s.fontSize]})()}));
  assert.equal(metrics.visual.cta[0],'rgb(24, 34, 44)');
 }else{
   const cardOpen=section.getByRole('link',{name:'Открыть доставку',exact:false});
   await cardOpen.waitFor();
   metrics.mobileFirst=await cardOpen.getAttribute('href'); metrics.mobileCta=await cardOpen.evaluate(b=>{let s=getComputedStyle(b);return [s.color,s.backgroundImage,s.fontSize]});
   assert.equal(metrics.mobileCta[0],'rgb(24, 34, 44)');assert.match(metrics.mobileCta[1],/243, 107, 13/);
   metrics.mobileNav=await section.getByRole('link',{name:/Другие доставки/}).getAttribute('href');
   metrics.visual=await section.evaluate(e=>({viewport:innerWidth,overflow:document.documentElement.scrollWidth-document.documentElement.clientWidth,images:[...e.querySelectorAll('img')].map(i=>[i.complete,i.naturalWidth])}));
   await shot('ready');
 }
 if([390,1440].includes(width)){
   presenceFail=true;assert.ok(sockets.length);
   await sockets.at(-1).send(JSON.stringify({type:'courier_presence_changed'}));
   await retry.waitFor();await retry.focus();
   await p.keyboard.press('Enter');await retry.waitFor();assert.equal(await retry.evaluate(e=>document.activeElement===e),true);
   let release;
   presenceReadStarted=false;
   holdPresence=new Promise(r=>{release=r;});
   await p.keyboard.press('Enter');await waitFor(()=>presenceReadStarted);
   const other=wide?section.getByRole('link',{name:'Продолжить доставку',exact:true}):section.getByRole('link',{name:/Другие доставки/});
   await other.focus();presenceFail=false;release();holdPresence=null;
   await p.waitForFunction(()=>document.querySelector('main [role=switch]')?.getAttribute('aria-checked')==='true');
   assert.equal(await other.evaluate(e=>document.activeElement===e),true);
 }
 if(wide){
  await section.getByRole('link',{name:'Поддержка по этой доставке',exact:true}).press('Enter');
  await p.waitForURL(base+'/#/support/new?delivery='+encodeURIComponent(C.id));
 }
 assert.deepEqual(writes,[]);assert.deepEqual(presenceWrites,width===390?[{online:false}]:[]);assert.deepEqual(errors,[]);
 res.push({...metrics,writes,reads,errors});console.log(JSON.stringify({...metrics,writes,errors}));
 }catch(e){console.error(JSON.stringify({...metrics,writes,reads,errors,e:String(e),body:(await p.locator('body').innerText()).slice(0,2800)}));throw e;}
 finally{await ctx.close();}
}
try{for(const dims of [[320,568,true],[390,844,true],[568,320,true],[900,800,true],[1024,768,false],[1440,900,false]])await run(...dims);}finally{if(process.env.QA_METRICS)await fs.writeFile(process.env.QA_METRICS,JSON.stringify(res,null,2));await browser.close();}
