import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://guest-return-test.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png','.webmanifest':'application/manifest+json'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:width===1440?'no-preference':'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 try{
 await c.addInitScript(()=>{
   localStorage.setItem('traksos.cookie','1');
   window.addEventListener('hashchange',e=>{
    if(!window.qaHoldPartnerReturn||location.hash!=='#/')return;
    window.qaHoldPartnerReturn=false;e.stopImmediatePropagation();
    window.qaReleasePartnerReturn=()=>window.dispatchEvent(new HashChangeEvent('hashchange',{oldURL:e.oldURL,newURL:e.newURL}));
   },true);
 });
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:revision}});
  if(a==='/api/offers/current/privacy')return r.fulfill({status:200,contentType:'application/json',body:'null'});
  return r.fulfill({json:{}});
 });
 const visibleFocus=async l=>{
  // The root shell can be remounted on route change, so resolve the
  // locator afresh instead of polling a handle to an obsolete DOM node.
  for(let i=0;i<60;i++){
   if(await l.evaluate(e=>{
    const r=e.getBoundingClientRect();
    return e===document.activeElement&&r.top>=0&&r.bottom<=innerHeight+1;
   }))return;
   await p.evaluate(()=>new Promise(r=>requestAnimationFrame(r)));
  }
  assert.fail('the current control did not regain visible focus');
 };
 const policy=p.getByRole('link',{name:'Персональные данные',exact:true});
 const login=p.getByRole('link',{name:'Войти',exact:true}).or(p.getByRole('button',{name:'Войти',exact:true}));
 const dialog=p.getByRole('dialog',{name:'Вход по номеру телефона'});
 await p.goto(base+'/#/');
 const sourceSelector=width>=900?[
   '.owner20-alert[href="#/explore/sos"]','.owner20-feature-tech[href="#/explore/tech"]','.owner20-feature-parts[href="#/explore/parts"]',
 ]:[
   '.public-guest-sos[href="#/explore/sos"]','.public-track-techbase[href="#/explore/tech"]','.public-track-parts[href="#/explore/parts"]',
 ];
 for(const [i,selector] of sourceSelector.entries()){
  const source=p.locator('#public-home '+selector);await source.waitFor();await source.press('Enter');
  if(i===1){await p.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();await p.goBack();await source.waitFor();await visibleFocus(source);}
  else {await dialog.waitFor();await p.goBack();await dialog.waitFor({state:'hidden'});await visibleFocus(source);}
  if(i===0){await p.goForward();await dialog.waitFor();await p.goBack();await dialog.waitFor({state:'hidden'});await visibleFocus(source);}
 }
 console.log('PASS home SOS, TechBase and Parts restore source after Back or Escape',width,height);
 const partnerDetails=p.locator('#public-home .owner20-topnav details:has(a[href="#/join"])');
 const joinOpener=width>=900?partnerDetails.locator('summary'):p.getByRole('button',{name:'Хотим работать',exact:true});
 const partnerDialog=p.getByRole('dialog',{name:'Работать с TrakSOS',exact:true});
 for(const close of ['Escape','Back','button']){
  await joinOpener.waitFor();
  if(width<900||!await partnerDetails.evaluate(el=>el.open))await joinOpener.press('Enter');
  if(width>=900)await partnerDetails.getByRole('link',{name:'Хотим работать',exact:true}).press('Enter');
  await partnerDialog.waitFor();await partnerDialog.getByRole('button',{name:'Закрыть окно'}).waitFor();
  if(close==='Escape')await p.keyboard.press('Escape');
  else if(close==='Back')await p.goBack();
  else await partnerDialog.getByRole('button',{name:'Закрыть окно'}).press('Enter');
  await partnerDialog.waitFor({state:'hidden'});await visibleFocus(joinOpener);
 }
 await p.goto(base+'/#/join');await p.reload();await partnerDialog.waitFor();
 if(width===568)await p.evaluate(()=>{window.qaHoldPartnerReturn=true;});
 await p.keyboard.press('Escape');
 if(width===568){
  await p.waitForFunction(()=>typeof window.qaReleasePartnerReturn==='function');
  assert.equal(await partnerDialog.isVisible(),true,'routed partner overlay must stay until return route commits');
  await p.evaluate(()=>window.qaReleasePartnerReturn());
 }
 await partnerDialog.waitFor({state:'hidden'});await joinOpener.waitFor();
 if(width>=900)assert.equal(await partnerDetails.evaluate(el=>el.open),false,'direct entry must not open the partner menu');
 assert.equal(await joinOpener.evaluate(e=>e===document.activeElement),false,'direct entry has no remembered opener');
 console.log('PASS partner signup Escape, Back, close and direct entry without submission',width,height);
 await policy.focus();await p.keyboard.press('Enter');
 await p.getByText('Документ пока не опубликован',{exact:true}).waitFor();
 for(let i=0;i<2;i++){
  await p.goBack();await policy.waitFor();await visibleFocus(policy);
  if(i===0){await p.goForward();await p.getByText('Документ пока не опубликован',{exact:true}).waitFor();}
 }
 await p.keyboard.press('Tab');assert.ok(await p.getByRole('link',{name:'Правила площадки',exact:true}).last().evaluate(e=>e===document.activeElement));
 console.log('PASS footer privacy Back, Forward and next Tab',width,height);
 for(const close of ['Escape','button','deep']){
  if(close==='deep')await p.goto(base+'/#/login');
  else {await login.press('Enter');}
  await dialog.waitFor();
  await dialog.getByRole('button',{name:'Закрыть окно'}).waitFor();
  if(close==='Escape'||close==='deep')await p.keyboard.press('Escape');
  else await dialog.getByRole('button',{name:'Закрыть окно'}).press('Enter');
  await dialog.waitFor({state:'hidden'});await login.waitFor();await visibleFocus(login);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS sign-in Escape, close and direct-entry fallback',width,height);
 }finally{await c.close();}
}}finally{await b.close();}
