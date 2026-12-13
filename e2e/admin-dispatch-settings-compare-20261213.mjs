import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {setup} from '../server/test/helpers.ts';

const rev=process.env.TRAKSOS_BUILD_REV||'qa32-settings', base='http://127.0.0.1:18558';
const exact='/api/admin/settings/dispatch/compare';
const generic='/api/admin/settings';
const roots=['web/dist','web/public'].map(x=>resolve(x));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const t=await setup();
const a=await t.login('+79990000001'),m=await t.login('+79990000001');
assert.notEqual(a.token,m.token);
const baseline=(await t.api('GET',exact,undefined,a.token)).body.dispatch;
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
const controlled=[];
async function open(account,width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 controlled.push(c);
 const calls=[],writes=[],errors=[];
 let lost=false;
 await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname,method=q.method();
  if(u.origin!==base)return r.abort();
  if(p==='/api/auth/realtime-ticket'&&method==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
  if(p==='/api/me')return r.fulfill({json:{id:account.id,name:'Учебный администратор',roles:['admin']}});
  if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(p===exact || (p===generic&&method==='GET')){
    const body=method==='PUT'?q.postDataJSON():undefined;
    const result=await t.api(method,p,body,account.token);
    calls.push({p,method,body,status:result.status});
    if(lost&&method==='PUT'){lost=false;return r.fulfill({status:503,json:{error:'fixture_response_lost'}});}
    return r.fulfill({status:result.status,json:result.body});
  }
  if(method!=='GET'){writes.push(p);return r.abort();}
  if(p.startsWith('/api/'))return r.fulfill({json:[]});
  for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
   try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
  return r.fulfill({status:404,body:''});
 });
 const page=await c.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
 page.on('dialog',d=>void d.accept());
 const goto=route=>page.goto(base+route,{waitUntil:'domcontentloaded'});
 const dispatch=async()=>{
  await goto('/#/admin/section/dispatch');
  const summary=page.locator('summary').filter({hasText:'Настройки распределения и торгов'});
  await summary.waitFor();if(!(await summary.evaluate(x=>x.parentElement.open)))await summary.click();
  const panel=page.locator('details').filter({has:summary});
  const minutes=panel.getByLabel('Обычная заявка, мин',{exact:true}), seconds=panel.getByLabel('SOS, секунд',{exact:true});
  await minutes.waitFor();
  return {panel,minutes,seconds,save:panel.getByRole('button',{name:'Сохранить',exact:true})};
 };
 return {c,page,calls,writes,errors,goto,dispatch,lose:()=>{lost=true;}};
}
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  await t.app.settings.set('dispatch',{auctionMinutes:baseline.auctionMinutes,sosAuctionSeconds:baseline.sosAuctionSeconds},null);
  const x=await open(a,w,h), y=await open(m,w,h);
  const l=await x.dispatch(),r=await y.dispatch();
  const initMin=Number(await l.minutes.inputValue()),initSec=Number(await r.seconds.inputValue());
  await l.minutes.fill(String(initMin+1));await r.seconds.fill(String(initSec+20));
  await l.save.click();
  await x.page.waitForFunction(()=>!Array.from(document.querySelectorAll('p')).some(e=>e.textContent?.includes('Сверяем настройки распределения')));
  await r.save.click();
  await r.panel.getByText('Сверяем настройки распределения…',{exact:true}).waitFor({state:'hidden'});
  assert.deepEqual(x.calls.find(c=>c.method==='PUT')?.body,{patch:{auctionMinutes:initMin+1},expected:{auctionMinutes:initMin}});
  assert.deepEqual(y.calls.find(c=>c.method==='PUT')?.body,{patch:{sosAuctionSeconds:initSec+20},expected:{sosAuctionSeconds:initSec}});
  const snap=(await t.api('GET',exact,undefined,a.token)).body.dispatch;
  assert.equal(snap.auctionMinutes,initMin+1);assert.equal(snap.sosAuctionSeconds,initSec+20);

  const current=await x.dispatch();
  await current.minutes.fill(String(initMin+2));await r.minutes.fill(String(initMin+3));
  await current.save.click();
  await current.panel.getByText('Сверяем настройки распределения…',{exact:true}).waitFor({state:'hidden'});
  await r.save.click();
  await r.panel.getByText(/Другой администратор изменил/).waitFor();
  assert.ok(await r.save.isDisabled());
  await r.panel.getByRole('button',{name:'Перечитать настройки',exact:true}).click();
  await r.panel.getByText(/в черновике/).waitFor();assert.equal(await r.minutes.inputValue(),String(initMin+3));
  await r.panel.getByRole('button',{name:'Сбросить черновик и продолжить',exact:true}).click();
  assert.equal(await r.minutes.inputValue(),String(initMin+2));
  assert.equal(y.calls.filter(c=>c.method==='PUT').length,2,'no automatic resubmit');

  y.lose();await r.seconds.fill(String(initSec+30));await r.save.click();
  await r.panel.getByText(/Результат сохранения не подтверждён/).waitFor();
  await r.panel.getByRole('button',{name:'Перечитать настройки',exact:true}).click();
  await r.panel.getByText(/в черновике/).waitFor();
  assert.equal(y.calls.filter(c=>c.method==='PUT').length,3,'lost reply does not resubmit update');
  assert.equal((await t.api('GET',exact,undefined,a.token)).body.dispatch.sosAuctionSeconds,initSec+30);
  assert.match(await r.panel.innerText(),/не означает автоназначение/);

  await x.goto('/#/admin/section/settings');
  await x.page.getByRole('button',{name:/Правила.*параметр/}).click();
  await x.page.getByRole('button',{name:/Торги, минут/}).click();
  const field=x.page.getByRole('textbox',{name:'Торги, минут',exact:true});
  await field.waitFor();assert.equal(await field.inputValue(),String(initMin+2));
  await field.fill(String(initMin+10));
  await t.app.settings.set('dispatch',{auctionMinutes:initMin+8},m.id);
  await x.page.getByRole('button',{name:'Сохранить',exact:true}).click();
  await x.page.getByText('Другой администратор изменил время торгов. Ваша правка не применена; перечитайте значение.',{exact:true}).waitFor();
  assert.equal((await t.api('GET',exact,undefined,a.token)).body.dispatch.auctionMinutes,initMin+8);
  assert.deepEqual([...x.errors,...y.errors,...x.writes,...y.writes],[]);
  if(process.env.QA_REVIEW_CAPTURE==='1'&&(w===390||w===1440)){
   await fs.mkdir('shots',{recursive:true});await y.page.screenshot({path:'shots/'+w+'-review.png'});
  }
  await x.c.close();await y.c.close();
  console.log('PASS',w,h,'two editors / disjoint / same field / reread / lost reply / generic editor');
 }
} finally {await Promise.all(controlled.map(c=>c.close()));await b.close();await t.close();}
