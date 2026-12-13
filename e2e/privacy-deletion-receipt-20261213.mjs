import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://privacy-receipt.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-privacy-only';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const deferred=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) await Promise.all(['owner','driver'].map(async who=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 let requested=false,readFail=true,holdRead=false,entered,release,applyCancel=true,refusal=false;
 let dialogs=[false];const methods=[],bad=[],errors=[];let reads=0;
 p.on('pageerror',e=>errors.push(e.message));
 p.on('dialog',d=>dialogs.shift()?d.accept():d.dismiss());
 const clear={deleteRequestedAt:null,deleteAt:null,graceDays:30};
 const pending={deleteRequestedAt:'2026-12-13T10:00:00Z',deleteAt:'2027-01-12T10:00:00Z',graceDays:30};
 try{
 await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-privacy-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(a==='/api/me/delete'&&['POST','DELETE'].includes(q.method())){
   methods.push(q.method());
   if(q.method()==='POST'&&refusal)return r.fulfill({status:409,json:{error:'active_orders',message:'Сначала завершите действующие заявки'}});
   if(q.method()==='POST')requested=true;
   else if(applyCancel)requested=false;
   return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный ответ потерян'}});
  }
  if(q.method()!=='GET'){bad.push(a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:'qa-privacy-'+who,name:'Учебный участник',roles:who==='owner'?['client']:['client','driver'],owner_id:who==='driver'?'qa-fleet':null});
  if(a==='/api/me/privacy'){
   reads++;if(holdRead){holdRead=false;entered.go();await release.p;}
   return readFail?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебная связь недоступна'}}):ok(requested?pending:clear);
  }
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
 });
 const heading=p.getByText('Удалить аккаунт и данные',{exact:true});
 const retry=p.getByRole('button',{name:'Попробовать снова',exact:true});
 const remove=p.getByRole('button',{name:'Удалить аккаунт',exact:true});
 const cancel=p.getByRole('button',{name:'Не удалять',exact:true});
 const fact=p.getByText(/^Запрос принят /);
 const arm=()=>{holdRead=true;entered=deferred();release=deferred();};
 const arrived=()=>Promise.race([entered.p,p.waitForTimeout(7000).then(()=>{throw Error('privacy status read not reached')})]);
 const focuses=x=>x.evaluate(e=>document.activeElement===e);
 const noToast=async()=>assert.equal(await p.getByText('Учебный ответ потерян',{exact:true}).count(),0);
 await p.goto(base+'/#/privacy');await retry.waitFor();assert.equal(await remove.count(),0);
 readFail=false;await retry.press('Enter');await remove.waitFor();
 assert.equal(await focuses(heading),true);assert.equal(reads,2);
 await remove.press('Enter');assert.deepEqual(methods,[]);
 // Preserve both explicit confirmations, and hold the readback so we can
 // see the truthful pending state before server confirmation.
 dialogs=[true,true];arm();readFail=true;
 await Promise.all([remove.press('Enter'),arrived()]);
 await p.getByText('Сверяем результат…',{exact:true}).waitFor();assert.equal(await cancel.count(),0);
 await noToast();release.go();await retry.waitFor();
 assert.equal(await focuses(retry),true);assert.equal(await remove.count(),0);
 readFail=false;await retry.press('Enter');await fact.waitFor();
 assert.equal(await focuses(heading),true);assert.deepEqual(methods,['POST']);await noToast();

 applyCancel=false;arm();
 await Promise.all([cancel.press('Enter'),arrived()]);
 assert.equal(await fact.count(),0);release.go();
 const verify=p.getByRole('button',{name:'Проверить статус без повтора'});
 await verify.waitFor();assert.equal(await cancel.isDisabled(),true);
 assert.deepEqual(methods,['POST','DELETE']);
 requested=false;await verify.press('Enter');
 await p.getByText('Запрос на удаление отменён.',{exact:true}).waitFor();
 assert.equal(await focuses(heading),true);assert.equal(await remove.isEnabled(),true);
 assert.deepEqual(methods,['POST','DELETE']);await noToast();
 if(who==='driver')assert.equal(await p.getByText(/Вы водитель: машины и заказы/).count(),1);
 refusal=true;dialogs=[true,true];await remove.press('Enter');
 await p.getByText('Сначала завершите действующие заявки',{exact:true}).waitFor();
 assert.equal(await remove.isEnabled(),true);
 assert.equal(await fact.count(),0);assert.deepEqual(methods,['POST','DELETE','POST']);
 assert.deepEqual(bad,[]);assert.deepEqual(errors,[]);
 console.log('PASS privacy exact readback, double confirmation and keyboard focus',who,width,height);
 }catch(e){if(!p.isClosed())console.error(who,width,methods,reads,errors,await p.locator('body').innerText().then(s=>s.slice(-660)));throw e;}
 finally{release?.go();await c.close();}
}));}finally{await browser.close();}
