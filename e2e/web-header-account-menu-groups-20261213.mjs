import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const baseline=process.env.QA_MENU_BASELINE==='1';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
const result=[];
async function run(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
 const metrics={role,width,height,writes,errors};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
  await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','fixture-account-menu');},mode);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id,name:'Учебный пользователь',phone:'+79000000011',roles:[roleKey],owner_id:role==='driver'?'test-owner':null,
    ...(role==='master'||role==='tow'?{performer:{kind:role,availability:'offline'}}:{})});
   if(a==='/api/notifications/unread-count')return ok({count:0});
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const click=loc=>touch?loc.tap():loc.press('Enter');
  const menu=page.locator('header details.account-menu'),open=menu.locator(':scope > summary');
  const panel=menu.locator('nav[aria-label="Все разделы кабинета"]');
  const group=k=>panel.locator('details[data-group="'+k+'"]');
  const groupSummary=k=>group(k).locator(':scope > summary');
  const sh=async name=>shots&&((role==='admin'&&[320,1440].includes(width))||(role==='driver'&&width===390))?page.screenshot({path:shots+'/'+role+'-'+width+'-'+name+'.png'}):undefined;
  await page.goto(base+'/#/profile');
  await open.waitFor();
  await click(open);await panel.waitFor();
  metrics.links=await panel.locator('a').evaluateAll(a=>a.map(x=>x.getAttribute('href')).sort());
  assert.equal(new Set(metrics.links).size,metrics.links.length,'same destination appeared twice');
  assert.ok(metrics.links.includes('#/offer/privacy')&&metrics.links.includes('#/profile'));
  assert.equal(metrics.links.includes('#/admin/section/dispatch'),role==='admin');
  assert.equal(metrics.links.includes('#/fleet'),role==='owner');
  assert.equal(metrics.links.includes('#/work/docs'),role==='master'||role==='tow');
  if(baseline){await sh('before');result.push(metrics);return;}
  assert.ok(await panel.evaluate(e=>e.classList.contains('web-cabinet-menu')));
  assert.equal(await panel.locator('details[open]').count(),0);
  assert.equal(await panel.locator('a:visible').count(),0);
  assert.ok(await panel.getByRole('button',{name:'Выйти из аккаунта'}).isVisible());
  const info=await panel.evaluate(e=>{const r=e.getBoundingClientRect();return {w:r.width,h:r.height,right:r.right,left:r.left,viewport:innerWidth,sections:[...e.querySelectorAll('summary')].map(x=>{const r=x.getBoundingClientRect();return [r.height,x.innerText.replace(/⌄/g,'').trim()]})}});
  assert.ok(info.left>=0&&info.right<=info.viewport+1,JSON.stringify(info));
  assert.ok(info.sections.every(([height,label])=>height>=44&&label));
  metrics.groups=info.sections.map(x=>x[1]);
  await sh('collapsed');
  if(role==='admin'){
   await click(groupSummary('orders'));await group('orders').getByRole('link',{name:'Распределение заявок',exact:true}).waitFor();
   assert.equal(await group('people').locator('a:visible').count(),0);
   await click(groupSummary('people'));await group('people').getByRole('link',{name:'Пользователи',exact:true}).waitFor();
   await page.waitForFunction(()=>document.querySelectorAll('nav.web-cabinet-menu > details[open]').length===1);
   assert.equal(await group('orders').locator('a:visible').count(),0);
  }else{
   assert.equal(await group('orders').count(),0);
   assert.equal(await group('people').count(),0);
  }
  await click(groupSummary('settings'));
  const current=group('settings').locator('a[aria-current="page"]');
  await current.waitFor();assert.equal(await current.getAttribute('href'),'#/profile');
  if(!touch){
   await page.keyboard.press('Tab');assert.ok(await group('settings').evaluate(e=>e.contains(document.activeElement)));
  }
  await click(groupSummary('documents'));
  const privacy=group('documents').getByRole('link',{name:'Политика персональных данных',exact:true});
  await privacy.waitFor();assert.equal(await current.isVisible(),false);
  assert.equal(await panel.locator('details[open]').count(),1);
  assert.ok(await group('documents').locator('.web-cabinet-menu-arrow').evaluate(el=>getComputedStyle(el).transitionProperty==='none'),'reduced-motion supported');
  await sh('expanded');
  await click(privacy);await page.waitForURL('**/#/offer/privacy');
  await page.waitForFunction(()=>!!document.querySelector('.web-cabinet-menu a[href="#/offer/privacy"][aria-current="page"]'));
  assert.equal(await menu.evaluate(e=>e.open),false);
  await click(open);await panel.waitFor();assert.equal(await panel.locator('details[open]').count(),0);
  if(!touch){
   await groupSummary('guidance').press('Enter');
   await page.keyboard.press('Escape');
   assert.equal(await menu.evaluate(e=>e.open),false);
   assert.ok(await open.evaluate(e=>document.activeElement===e));
  }else{
   const focus=page.locator('header .logo').first();
   await focus.tap({trial:true});
   const box=await focus.boundingBox();await page.touchscreen.tap(box.x+box.width/2,box.y+box.height/2);
   assert.equal(await menu.evaluate(e=>e.open),false);
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  result.push(metrics);console.log('PASS header menu',role,width,height,info.sections.length);
 }catch(e){console.error('Failed',role,width,height,metrics,String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}finally{await ctx.close();}
}
try{
 for(const role of Object.keys(roles))for(const [w,h] of [[1440,900],[390,844]])await run(role,w,h);
 for(const [w,h] of [[320,568],[568,320]])await run('admin',w,h);
}finally{
 if(process.env.QA_METRICS)await fs.writeFile(process.env.QA_METRICS,JSON.stringify(result,null,2));
 await browser.close();
}
