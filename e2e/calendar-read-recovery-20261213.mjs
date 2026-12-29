import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const fake='http://work-calendar-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-calendar-read';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const slots=[[320,568],[390,844],[568,320],[1440,900]];
const day='2026-12-13';
async function run(role,[width,height]){
 const performer=role!=='client';
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
 ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage();page.setDefaultTimeout(16000);
 const errors=[],reads=[],writes=[];page.on('pageerror',e=>errors.push(String(e)));
 let socket=null,phase='fail',held=null,release;
 let releaseIntercept=null;
 const intercepted=()=>new Promise((resolve,reject)=>{
  assert.equal(releaseIntercept,null,'wait for only one calendar interception at a time');
  const timeout=setTimeout(()=>{releaseIntercept=null;reject(new Error('Calendar API was not intercepted'));},16000);
  timeout.unref();
  releaseIntercept=record=>{clearTimeout(timeout);resolve(record);};
 });
 const pause=()=>{held=new Promise(resolve=>{release=resolve;});const finish=release;return()=>{held=null;finish();};};
 let nextLabel='active';
 const route=performer?'#/work/jobs/calendar/'+day:'#/orders/calendar/'+day;
 const path='/api/'+(performer?'performer':'client')+'/calendar';
 await c.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role!=='client'?'performer':'client');localStorage.setItem('traksos.token','qa-calendar');},role);
 await c.routeWebSocket('**/ws?*',s=>{socket=s});
 await c.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==fake)return r.abort();
  if(req.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(req.method()!=='GET'){writes.push(p);return r.abort();}
  if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(p==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:[role],...(performer?{performer:{kind:role,id:'qa-performer',active:true}}:{})}});
  if(p===path){
   // Playwright's browser request event can precede this callback.
   // Snapshot the response and its gate before notifying the scenario.
   const current=phase,gate=held;
   const record={ordinal:reads.length+1,phase:current,url:u.search};
   reads.push(record);
   const report=releaseIntercept;releaseIntercept=null;report?.(record);
   if(gate)await gate;
   if(current==='fail')
    return r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
   const from=u.searchParams.get('from'),to=u.searchParams.get('to');
   if(current==='malformed')return r.fulfill({json:{timezone:'Europe/Moscow',from,to,truncated:false}});
   if(current==='wrong-period')return r.fulfill({json:{timezone:'Europe/Moscow',from,to:from,truncated:false,items:[]}});
   if(current==='empty'||current==='partial-empty')return r.fulfill({json:{timezone:'Europe/Moscow',from,to,truncated:current==='partial-empty',items:[]}});
   const slot={id:'qa-calendar-1204',kind:'roadside',number:83301,service:'electric',day:from,brand:'Scania',model:'R450 Super',
     starts_at:from+'T20:45:00Z',ends_at:from+'T22:15:00Z',order_id:'79010000-0000-4000-8000-000000000033',
     confirmation:nextLabel==='cancelled'?'cancelled':'confirmed'};
   return r.fulfill({json:{timezone:'Europe/Moscow',from,to,truncated:false,items:[slot]}});
  }
  if(p.startsWith('/api/'))return r.fulfill({json:[]});
  const file=resolve(root,p==='/'?'index.html':'.'+p);
  if(!file.startsWith(root+'/'))return r.abort();
  try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
 });
 const region=page.getByRole('region',{name:'Календарь заявок'});
 const retry=region.getByRole('button',{name:'Повторить загрузку календаря'});
 const refresh=region.getByRole('button',{name:'Обновить календарь'});
 const empty=region.getByText('На этот период записей нет',{exact:true});
 const alert=region.getByRole('alert');
 const rows=region.locator('a[href="#/order/79010000-0000-4000-8000-000000000033"]');
 const row=rows.first();
 const overnight=region.getByText('Продолжение с предыдущего дня',{exact:true});
 const weekRows=async()=>{
  await row.waitFor();
  await overnight.waitFor();
  assert.equal(await rows.count(),2);
  assert.equal(await rows.nth(1).getByText('Продолжение с предыдущего дня',{exact:true}).count(),1);
  assert.equal(await row.getByText('Продолжение с предыдущего дня',{exact:true}).count(),0);
 };
 const shot=(name)=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'-'+name+'.png'}):Promise.resolve();
 const focus=()=>page.evaluate(()=>{
  const e=document.activeElement,r=e?.getBoundingClientRect(),hit=r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return {tag:e?.tagName,text:e===document.body?'':e?.textContent?.trim().slice(0,100),hit:!!hit&&e?.contains(hit),y:Math.round(r?.y||0)};
 });

 const calendarRequest=r=>new URL(r.url()).pathname===path;
 const nextRequest=(from,to)=>page.waitForRequest(r=>{
   const u=new URL(r.url());return u.pathname===path&&u.searchParams.get('from')===from&&u.searchParams.get('to')===to;
 });
 const sameFocus=loc=>loc.evaluate(el=>document.activeElement===el);
 const dayButton=region.getByRole('button',{name:'День',exact:true});
 const weekButton=region.getByRole('button',{name:'Неделя',exact:true});
 try {
  await page.goto(fake+'/'+route);await retry.waitFor();
  const openedDeadline=Date.now()+3500;
  while(!socket&&Date.now()<openedDeadline)await new Promise(r=>setTimeout(r,25));
  assert.ok(socket);assert.equal(reads.length,1);assert.equal(await empty.count(),0);
  phase='ok';const start=reads.length;const done=pause();
  const [,firstGet]=await Promise.all([retry.press('Enter'),intercepted()]);
  assert.equal(firstGet.phase,'ok');
  assert.equal(await sameFocus(retry),true);assert.equal(await retry.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');await page.keyboard.press('Space');await shot('retry-pending');
  assert.equal(reads.length,start+1);
  done();await weekRows();assert.equal(await sameFocus(refresh),true);
  assert.match(await row.innerText(),/23:45.*01:15/);
  await page.keyboard.press('Tab');assert.equal(await sameFocus(row),true);assert.equal((await focus()).hit,true);
  await shot('retry-settled');
  const oldSocket=socket,oldCount=reads.length;nextLabel='cancelled';
  await oldSocket.close({code:1012,reason:'Изолированный перезапуск'});
  await row.getByText('Отменено',{exact:true}).waitFor();await rows.nth(1).getByText('Отменено',{exact:true}).waitFor();assert.notEqual(socket,oldSocket);assert.equal(reads.length,oldCount+1);
  await shot('after-reconnect');
  phase='malformed';await refresh.press('Enter');await alert.waitFor();assert.equal(await empty.count(),0);
  assert.equal(await sameFocus(retry),true);
  phase='wrong-period';let responded=page.waitForResponse(calendarRequest);await retry.press('Enter');await responded;
  await alert.waitFor();assert.equal(await empty.count(),0);
  phase='partial-empty';await retry.press('Enter');
  await region.getByText('В загруженной части записей нет. Проверьте историю или сузьте период.',{exact:true}).waitFor();
  assert.equal(await empty.count(),0);assert.equal(await alert.count(),0);
  phase='empty';await refresh.press('Enter');await empty.waitFor();assert.equal(await alert.count(),0);
  await shot('confirmed-empty');
  phase='ok';const begin=reads.length;const unhold=pause();
  await Promise.all([refresh.press('Enter'),intercepted()]);await page.keyboard.press('Enter');
  await weekButton.focus();assert.equal(await sameFocus(weekButton),true);unhold();await row.waitFor();
  assert.equal(reads.length,begin+1);assert.equal(await sameFocus(weekButton),true);

  // The pending week request cannot overwrite the selected day once it resolves.
  phase='fail';const finishOld=pause();
  const [,outdated]=await Promise.all([refresh.press('Enter'),intercepted()]);
  assert.equal(outdated.phase,'fail');
  assert.equal(new URLSearchParams(outdated.url).get('to'),'2026-12-19');
  held=null;phase='ok';
  const selected=nextRequest(day,day);
  await dayButton.press('Enter');await selected;await page.waitForURL(u=>u.hash.endsWith('/day'));await row.waitFor();
  responded=page.waitForResponse(r=>calendarRequest(r)&&r.status()===503&&new URL(r.url()).search===outdated.url);
  finishOld();await responded;
  assert.equal(await alert.count(),0);assert.equal(await rows.count(),1);assert.equal(await overnight.count(),0);
  assert.equal(await dayButton.getAttribute('aria-pressed'),'true');
  const originalWeek=nextRequest(day,'2026-12-19');
  await weekButton.press('Enter');await originalWeek;await weekRows();
  assert.equal(await weekButton.getAttribute('aria-pressed'),'true');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('CALENDAR PASS',role,width,height,reads.length);
 }catch(error){console.error(JSON.stringify({role,width,error:String(error),url:page.url(),reads,focus:await focus()}));throw error;}
 finally{if(held){held=null;release?.();}await c.close();}
}
try{for(const dims of slots)await Promise.all(['client','master','tow'].map(r=>run(r,dims)));}finally{await b.close();}
