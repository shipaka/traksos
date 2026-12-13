import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const base='http://qa-garage-overview.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-garage-insurance-read';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const tr=(id,brand,model)=>({id,brand,model,year:2022,plate:id==='a'?'А101ВА78':'В202АА78',kind:'truck'});
const cars=[tr('a','Volvo','FH'),tr('b','Scania','R')];
const policy={id:'isolated-insurer-case',kind:'insurance',vehicle_id:'a',status:'open',insurance_stage:'offers_sent'};
const latch=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};
async function run([width,height],role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 let summaryMode='partial',summaryHold=null;
 const summaryReads=[],writes=[],errors=[];
 const requestAt=(name)=>q=>new URL(q.url()).pathname===name;
 const sample=()=>page.evaluate(()=>{
  const a=document.activeElement,r=a?.getBoundingClientRect();
  return {tag:a?.tagName,text:a===document.body?'':a?.textContent?.trim().slice(0,105),hit:!!r&&a?.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),y:Math.round(r?.y||0)};
 });
 const shot=s=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'-'+s+'.png'}):Promise.resolve();
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','qa-overview');});
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&p==='/api/auth/realtime-ticket'){return r.fulfill({json:{ticket:'qa-only'}});}
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   const ok=json=>r.fulfill({json});
   const fail=()=>r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
   if(p==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
   if(p==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-owner':null});
   if(p==='/api/vehicles')return ok(cars);
   if(p==='/api/vehicle-service-requests'){
    const mode=summaryMode;summaryReads.push(mode);
    if(mode==='fail')return fail();
    if(mode==='delayed'&&summaryHold)await summaryHold.promise;
    if(mode==='partial')return ok({items:[policy]});
    if(mode==='bad-row')return ok([{...policy,id:{wrong:'text'}}]);
    return ok(mode==='loaded'||mode==='delayed'?[policy]:[]);
   }
   if(p==='/api/me/mini-trailers')return ok({items:[{id:'safe',brand:'Krone',model:'Cool Liner',plate:'С808КА78',year:2020,archived_at:null,revision:1,truck_id:null,truck_label:null}]});
   if(/^\/api\/vehicles\/[^/]+\/history$/.test(p))return ok({summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],page:1,nextPage:null});
   if(p.startsWith('/api/'))return ok([]);
   const f=resolve(root,p==='/'?'index.html':'.'+p);
   if(!f.startsWith(root+'/'))return r.abort();
   try{await fs.access(f);return r.fulfill({path:f,contentType:types[extname(f)]});}catch{return r.fulfill({status:404,body:''});}
  });

  const main=page.locator('main.client-garage-page');
  const retry=main.getByRole('button',{name:'Повторить загрузку страховых заявок',exact:true});
  const field=main.getByRole('searchbox',{name:'Найти машину'});
  const section=main.locator('#garage-trailers-section');
  const error=main.getByText('Не удалось загрузить активные страховые заявки',{exact:true});
  const active=main.getByRole('region',{name:'Активные страховые заявки',exact:true});
  const summary=active.getByRole('heading',{name:'Активные страховые заявки',exact:true});
  const card=active.getByRole('link',{name:/Открыть заявку и предложения/});
  const keyboard=loc=>loc.evaluate(e=>document.activeElement===e);
  async function visibleFocus(loc){
   const el=await loc.elementHandle();
   try{await page.waitForFunction(e=>{
     const r=e.getBoundingClientRect();return e===document.activeElement&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   },el);}
   finally{await el?.dispose();}
  }
  async function checkContrast(color){
   await page.waitForFunction(c=>getComputedStyle(document.querySelector('.insurance-garage-offers-action')).backgroundColor===c,color);
   const v=await card.evaluate(e=>{
    const css=getComputedStyle(e);
    const rgb=s=>s.match(/[0-9]+/g).slice(0,3).map(Number);
    const l=x=>x.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const fg=l(rgb(css.color)),bg=l(rgb(css.backgroundColor));
    return {ratio:(Math.max(fg,bg)+.05)/(Math.min(fg,bg)+.05),image:css.backgroundImage,h:e.getBoundingClientRect().height,outline:css.outlineStyle};
   });
   assert.equal(v.image,'none');assert.ok(v.ratio>=4.5);assert.ok(v.h>=44);
   return v;
  }
  await page.goto(base+'/#/garage');await error.waitFor();
  await field.waitFor();await section.locator('#garage-trailer-safe').waitFor();
  assert.equal(await main.locator('#garage-vehicle-a').count(),1);
  assert.equal(await main.locator('#garage-vehicle-b').count(),1);
  assert.equal(await active.count(),0);await shot('isolated-error');

  summaryMode='bad-row';let req=page.waitForRequest(requestAt('/api/vehicle-service-requests'));
  await retry.press('Enter');await req;await error.waitFor();
  assert.equal(await keyboard(retry),true);
  summaryMode='fail';req=page.waitForRequest(requestAt('/api/vehicle-service-requests'));
  await retry.press('Enter');await req;await error.waitFor();assert.equal(await keyboard(retry),true);

  const before=summaryReads.length;summaryHold=latch();summaryMode='delayed';
  req=page.waitForRequest(requestAt('/api/vehicle-service-requests'));
  await retry.press('Enter');await req;await visibleFocus(retry);
  assert.equal(await retry.getAttribute('aria-disabled'),'true');await page.keyboard.press('Enter');
  assert.equal(summaryReads.length,before+1);
  await shot('retry-visible');
  summaryHold.release();summaryHold=null;
  await card.waitFor();await visibleFocus(summary);
  assert.equal(await card.getAttribute('href'),'#/insurance/request/isolated-insurer-case');
  await page.keyboard.press('Tab');await visibleFocus(card);
  await page.mouse.move(0,0);
  assert.notEqual((await checkContrast('rgb(250, 139, 57)')).outline,'none');
  await shot('focused-offer');

  if(width>=900){
   await card.hover();await checkContrast('rgb(255, 161, 85)');
   await page.mouse.down();await checkContrast('rgb(242, 123, 47)');
   await page.mouse.move(0,0);await page.mouse.up();
   assert.ok(page.url().endsWith('#/garage'));
  }

  summaryMode='fail';await page.reload();await retry.waitFor();await field.waitFor();
  summaryHold=latch();summaryMode='delayed';req=page.waitForRequest(requestAt('/api/vehicle-service-requests'));
  await retry.press('Enter');await req;await field.focus();
  summaryHold.release();summaryHold=null;await card.waitFor();
  assert.equal(await keyboard(field),true);
  summaryMode='fail';await page.reload();await retry.waitFor();
  summaryMode='empty';await retry.press('Enter');await active.getByText('Активных страховых заявок нет.',{exact:true}).waitFor();
  await visibleFocus(summary);await section.waitFor();assert.equal(await error.count(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS garage insurance summary isolation retry and CTA',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,error:String(e),url:page.url(),summaryReads,focus:await sample(),body:(await page.locator('body').innerText()).slice(0,1500)}));throw e;}
 finally{summaryHold?.release();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['owner','driver'].map(role=>run(dims,role)));}finally{await browser.close();}
