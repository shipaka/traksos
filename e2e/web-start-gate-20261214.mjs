import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';

const rev='8914d6d37866c0046891f668f1d61be5629235f7';
const origin='https://traksos-start-qa.invalid';
const dist=resolve('web/dist');
const html=(await fs.readFile('web/index.html','utf-8')).replaceAll('%BUILD%',rev.slice(0,8));
const asset=await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],
  jsx:'automatic',outfile:'startup-app.js',write:false,minify:true,define:{'process.env.NODE_ENV':'"production"',
    '__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
  external:['/*.webp','/*.png','/*.svg','/*.jpg','/*.jpeg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const js=asset.outputFiles.find(x=>x.path.endsWith('.js')).text;
const css=asset.outputFiles.find(x=>x.path.endsWith('.css')).text;
const mime={'.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const deferred=()=>{let go;const promise=new Promise(resolve=>{go=resolve});return {promise,go};};
const tester=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const screenshots=process.env.QA_SHOTS;
if(screenshots)await fs.mkdir(screenshots,{recursive:true});

async function run(width,height,scenario){
 const mobile=width<900;
 const ctx=await tester.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const javascript=deferred(),firstHealth=deferred(),me=deferred(),stylesheet=deferred(),updateHealth=deferred();
 let assetFailure=scenario==='asset-module'||scenario==='asset-style';
 const traces=[],errors=[],writes=[];
 let revCalls=0,mode=scenario==='fail'?'fail':scenario==='stale'?'stale':'ok';
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.addInitScript(protectedRoute=>{
    localStorage.setItem('traksos.cookie','1');
    if(protectedRoute){localStorage.setItem('traksos.token','startup-fixture-only');localStorage.setItem('traksos.mode','client');}
  },scenario==='protected');
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==origin)return r.abort();
    const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
    if(a==='/')return r.fulfill({contentType:'text/html',body:html});
    if(a==='/app.css'){
      if(scenario==='slow-style')await stylesheet.promise;
      if(scenario==='asset-style'&&assetFailure)return r.fulfill({status:503,body:'Unavailable'});
      return r.fulfill({contentType:'text/css',body:css});
    }
    if(a==='/app.js'){
      await javascript.promise;
      if(scenario==='asset-module'&&assetFailure)return r.fulfill({status:503,body:'Unavailable'});
      return r.fulfill({contentType:'application/javascript',body:js});
    }
    if(a==='/api/health'){
      if(++revCalls===1)await firstHealth.promise;
      if(scenario==='stale'&&revCalls>1){
       await updateHealth.promise;return r.fulfill({status:503,json:{error:'fixture_only'}});
      }
      if(mode==='fail')return r.fulfill({status:503,json:{error:'fixture_only'}});
      return ok({ok:true,sandbox:true,buildRevision:mode==='stale'?'a'.repeat(40):rev});
    }
    if(a==='/api/me'){await me.promise;return ok({id:'11111111-2222-4333-8444-000000000001',name:'Учебный владелец',roles:['client']});}
    if(a==='/api/notifications/unread-count')return ok({count:0});
    if(a.startsWith('/api/')){traces.push(a);return ok([]);}
    const f=resolve(dist,'.'+a);if(!f.startsWith(dist+'/'))return r.abort();
    return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const shell=page.locator('.traksos-web-start');
  const assertShell=async(text)=>{
   await shell.getByText(text,{exact:true}).waitFor();
   assert.equal(await page.locator('.guest-home,.approved-pc,.client-orders-page,[role="dialog"]').count(),0);
   assert.equal(await shell.evaluate(e=>document.documentElement.scrollWidth>window.innerWidth),false);
  };
  const route=scenario==='protected'?'/#/orders':assetFailure?'/#/login':'/';
  await page.goto(origin+route,{waitUntil:'commit'});
  if(scenario==='slow-style'){
   await assertShell('Загружаем TrakSOS…');
   await page.waitForFunction(()=>performance.getEntriesByName('first-contentful-paint').length===1);
   assert.equal(revCalls,0);
   assert.equal(await page.evaluate(()=>performance.getEntriesByType('resource').some(e=>new URL(e.name).pathname==='/app.css')),false);
   if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-css-pending.png'});
   stylesheet.go();javascript.go();firstHealth.go();
   await page.locator('.guest-home').first().waitFor();assert.equal(revCalls,1);
   console.log('PASS startup',width,height,scenario);
   return;
  }
  if(assetFailure){
   javascript.go();
   const retry=page.getByRole('button',{name:'Повторить загрузку'});
   await retry.waitFor();await page.getByRole('alert').getByText(/Не удалось загрузить сайт/).waitFor();
   assert.equal(await page.getByText('Загружаем TrakSOS…').isVisible(),false);
   assert.equal(revCalls,0);
   if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-'+scenario+'.png'});
   await page.keyboard.press('Tab');assert(await retry.evaluate(e=>document.activeElement===e));
   assetFailure=false;firstHealth.go();
   await page.keyboard.press('Enter');
   const login=page.locator('main.auth-desktop-layout').filter({has:page.getByRole('heading',{name:'Вход по номеру телефона',exact:true})});
   await login.locator('input[type=tel]').waitFor({state:'visible'});
   await login.locator('input[type=password]').waitFor({state:'visible'});
   assert.equal(await login.locator('input[type=tel]').isEnabled(),true);
   assert.equal(new URL(page.url()).hash,'#/login');
   assert.equal(revCalls,1);assert.deepEqual(writes,[]);
   console.log('PASS startup',width,height,scenario);
   return;
  }
  await assertShell('Загружаем TrakSOS…');
  assert.equal(revCalls,0,'static public shell paints before JS response');
  assert.equal(await shell.locator('a:visible,button:visible,input:visible').count(),0);
  javascript.go();
  await assertShell('Проверяем версию сайта…');
  if(screenshots&&scenario==='guest')await page.screenshot({path:screenshots+'/'+width+'-checking.png'});
  firstHealth.go();
  if(scenario==='stale'){
   await page.getByRole('heading',{name:'На сайте вышла новая версия'}).waitFor();
   assert.equal(await page.locator('.guest-home,.approved-pc,.client-orders-page').count(),0);
   const retry=page.locator('button.traksos-start-action');
   await page.keyboard.press('Tab');assert(await retry.evaluate(e=>document.activeElement===e));
   await page.keyboard.press('Enter');
   await page.getByRole('button',{name:'Проверяем обновление…'}).waitFor();
   await page.keyboard.press('Enter');assert.equal(revCalls,2);
   updateHealth.go();
   await page.getByRole('alert').getByText(/Не удалось проверить обновление/).waitFor();
   assert(await retry.evaluate(e=>document.activeElement===e));
   if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-stale-failure.png'});
   await page.keyboard.press('Enter');await page.waitForFunction(()=>document.querySelector('button.traksos-start-action')?.textContent==='Загрузить актуальный интерфейс');
   assert.equal(revCalls,3);assert(await retry.evaluate(e=>document.activeElement===e));
  }else if(scenario==='fail'){
   const retry=page.getByRole('button',{name:'Повторить проверку версии'}),title='Версия интерфейса не проверена';
   await assertShell(title);
   await retry.focus();await retry.press('Enter');
   await retry.waitFor();assert(await retry.evaluate(e=>document.activeElement===e));
   assert.equal(revCalls,2);
   if(screenshots)await page.screenshot({path:screenshots+'/'+width+'-retry.png'});
   mode='ok';await retry.press('Enter');
   await page.locator('.guest-home').first().waitFor();
   assert.equal(revCalls,3);
  }else if(scenario==='protected'){
   await assertShell('Проверяем вход…');
   assert.equal(traces.includes('/api/orders'),false);
   me.go();await page.locator('.client-orders-page').waitFor();
   assert.equal(await shell.count(),0);
  }else{
   await page.locator('.guest-home').first().waitFor();
   assert.equal(await shell.count(),0);assert.equal(revCalls,1);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS startup',width,height,scenario);
 }finally{javascript.go();firstHealth.go();me.go();stylesheet.go();updateHealth.go();await ctx.close();}
}
try{for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]])
 for(const scenario of (process.env.QA_SCENE??'guest,fail,stale,protected,slow-style,asset-style,asset-module').split(','))await run(w,h,scenario);
}finally{await tester.close();}
