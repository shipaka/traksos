import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://work-level-fixture.invalid', rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const path='/api/performer/standing';
const l=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const capture=process.env.QA_LEVEL_SHOTS;if(capture)await fs.mkdir(capture,{recursive:true});
let failures=0;
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 await Promise.all(['master','tow'].map(async role=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const sockets=[],reads=[],writes=[],errors=[];
 const metrics={role,width,height,reads,writes,errors};let mode='initial-fail',wait=null;
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.token','fixture-level');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:[role],performer:{id:'qa-performer',active:true,kind:role}});
   if(a===path){
    const current=mode;reads.push(current);
    if(wait)await wait.p;
    if(current==='initial-fail'||current==='duplicate-503'||current==='network-failed')return r.fulfill({status:503,json:{error:'Временная учебная ошибка'}});
    const data={level:current==='new-rating'?'best':'verified',jobs:current==='new-rating'?61:21,rating:current==='new-rating'?4.92:4.63,drops:0,lostDisputes:0,toBest:null,thresholds:{newbieJobs:10,bestJobs:50,bestRating:4.7,minHintCases:20,windowDays:90},accuracy:{counted:false,cases:0,value:null,norm:null,strongIn:[]}};
    if(current==='no-thresholds')delete data.thresholds;
    if(current==='no-accuracy')delete data.accuracy;
    return ok(data);
   }
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const reply=()=>p.waitForResponse(r=>new URL(r.url()).pathname===path);
  const retry=p.getByRole('button',{name:'Повторить загрузку уровня'});
  const header=p.getByRole('heading',{name:'Мой уровень',exact:true});
  const focus=()=>p.evaluate(()=>{const el=document.activeElement;return el===document.body?'BODY':el?.innerText?.slice(0,100);});
  const shot=async label=>{if(capture&&[320,568,1440].includes(width))await p.screenshot({path:resolve(capture,role+'-'+width+'-'+label+'.png')});};
  const sameFocus=loc=>loc.evaluate(el=>document.activeElement===el);
  const refreshed=p.getByRole('button',{name:'Обновить уровень',exact:true});
  const oldRating=p.getByText('★ 4.63',{exact:true}),newRating=p.getByText('★ 4.92',{exact:true});
  const error=p.getByRole('alert').filter({hasText:'Не удалось загрузить уровень.'});
  await p.goto(base+'/#/work/me/level');await header.waitFor();await retry.waitFor();await retry.focus();
  for(let i=0;i<80&&sockets.length===0;i++)await p.waitForTimeout(25);
  assert.equal(sockets.length,1);assert.deepEqual(reads,['initial-fail']);
  mode='manual-200';wait=l();const first=p.waitForRequest(r=>new URL(r.url()).pathname===path);
  await retry.press('Enter');await first;
  assert.equal(await retry.getAttribute('aria-disabled'),'true');assert.equal(await sameFocus(retry),true);
  mode='duplicate-503';await p.keyboard.press('Enter');await p.keyboard.press('Space');await p.waitForTimeout(120);
  assert.deepEqual(reads,['initial-fail','manual-200']);
  const old=reply();wait.go();wait=null;assert.equal((await old).status(),200);
  await oldRating.waitFor();assert.equal(await sameFocus(refreshed),true);
  await p.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return !!r&&e?.matches('button[aria-disabled="false"]')&&e.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));});
  assert.equal(await p.getByText(/точность не рассчитана/).count(),1);
  assert.equal(await p.getByText(/вы на уровне нормы/).count(),0);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await shot('confirmed');
  const ws=sockets.at(-1),start=reads.length;
  mode='new-rating';wait=l();const started=p.waitForRequest(r=>new URL(r.url()).pathname===path);
  await ws.close({code:1012,reason:'Изолированный перезапуск'});await started;
  assert.notEqual(sockets.at(-1),ws);
  for(let i=0;i<80&&reads.length===start;i++)await p.waitForTimeout(25);
  assert.equal(reads.length,start+1);
  await p.getByText('Сверяем уровень. Показаны последние полученные данные.',{exact:true}).waitFor();await oldRating.waitFor();
  await shot('pending');
  const live=reply();wait.go();wait=null;assert.equal((await live).status(),200);await newRating.waitFor();
  assert.equal(await oldRating.count(),0);assert.equal(await sameFocus(refreshed),true);
  for(const broken of ['no-thresholds','no-accuracy']){
   mode=broken;const response=reply();await refreshed.press('Enter');assert.equal((await response).status(),200);
   await error.waitFor();await retry.waitFor();assert.equal(await newRating.count(),0);
   assert.equal(await p.getByText('Не удалось открыть раздел',{exact:true}).count(),0);
   assert.equal(await sameFocus(retry),true);
   mode='normal';await retry.press('Enter');await oldRating.waitFor();
  }
  mode='network-failed';const outbound=reply();
  await sockets.at(-1).close({code:1012,reason:'Отказ фонового чтения'});
  assert.equal((await outbound).status(),503);await error.waitFor();assert.equal(await oldRating.count(),0);
  await shot('unconfirmed');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS level read/retry, anchored focus, reconnect and invalid response',role,width,height);
 }catch(e){failures++;metrics.error=String(e);metrics.body=(await p.locator('body').innerText()).slice(0,950);console.error(JSON.stringify(metrics));}
 await c.close();
 }));
}
await browser.close();
assert.equal(failures,0,'standing read failures');
