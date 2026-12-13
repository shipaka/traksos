import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const base='http://mini-garage-filter-fixture.invalid',dist=resolve(process.env.QA_WEB_DIST??'web/dist');
const out=process.env.QA_LOG, legacy=process.env.QA_BASELINE==='1';
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-mini-filter';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp'};
const row={id:'11111111-1111-4111-8111-111111111111',brand:'Mercedes-Benz',model:'Actros 1851 LS GigaSpace 4x2 Euro VI · учебная модификация кабины',plate:'А001АА78'};
const trailer={id:'22222222-2222-4222-8222-222222222222',brand:'Учебный полуприцеп',model:'Точное длинное имя модели',plate:'Р002АА78',archived_at:'2026-01-01T10:00:00Z'};
const unknown='33333333-3333-4333-8333-333333333333';
if(out)await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const expected=v=>[v.brand,v.model,v.plate].join(' · ');
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const seen=[],writes=[],errors=[];
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-mini-filter');localStorage.setItem('traksos.mode','owner');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
   const u=new URL(r.request().url()),a=u.pathname,j=json=>r.fulfill({json});
   if(u.origin!==base)return r.abort();
   if(a==='/api/auth/realtime-ticket'&&r.request().method()==='POST')return j({ticket:'fixture-only'});
   if(r.request().method()!=='GET'){writes.push(a);return r.abort();}
   if(!a.startsWith('/api/')){
    const p=resolve(dist,a==='/'?'index.html':'.'+a);if(!p.startsWith(dist+'/'))return r.abort();
    return r.fulfill({path:p,contentType:mime[extname(p)]}).catch(()=>r.fulfill({status:404,body:''}));
   }
   if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:revision});
   if(a==='/api/me')return j({id:'mini-qa',roles:['owner','client'],name:'Учебный участник'});
   if(a==='/api/me/mini-garage')return j({items:[row]});
   if(a==='/api/me/mini-trailers')return j({items:[trailer]});
   if(a==='/api/me/mini-subscription')return r.fulfill({contentType:'application/json',body:'null'});
   if(a==='/api/me/mini-reports'){seen.push(u.search);return j({items:[],next:null});}
   return j([]);
  });
  const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
  await p.goto(base+'/#/mini-diagnostic/'+row.id);
  const field=p.getByRole('combobox',{name:'Техника из гаража',exact:true});
  const summary=p.locator('.mini-garage-selection');
  const empty=p.getByText('Пока нет синхронизированных записей.',{exact:true});
  await empty.waitFor();await field.waitFor();
  const geo=await field.evaluate(e=>{const b=e.getBoundingClientRect();return {width:b.width,right:b.right,scroll:document.documentElement.scrollWidth,viewport:innerWidth};});
  assert.equal(await field.inputValue(),row.id);assert.ok(geo.right<=geo.viewport&&geo.scroll===geo.viewport,JSON.stringify(geo));
  if(out){await field.scrollIntoViewIfNeeded();await p.screenshot({path:out+'/mini-'+w+'.png'});}
  if(legacy){assert.equal(await summary.count(),0);console.log(JSON.stringify({w,geo,confirmedFullLabel:false}));continue;}
  assert.equal(await summary.innerText(),'Выбрано: '+expected(row));
  assert.ok(await summary.evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return [...r.getClientRects()].every(x=>x.left>=0&&x.right<=innerWidth);}));
  await field.selectOption('trailer-'+trailer.id);await empty.waitFor();
  assert.equal(await summary.innerText(),'Выбрано: Прицеп · '+expected(trailer)+' (архив)');
  assert.ok(seen.some(s=>new URLSearchParams(s).get('vehicleId')===row.id));assert.ok(seen.some(s=>new URLSearchParams(s).get('trailerId')===trailer.id));
  await field.selectOption('');await empty.waitFor();assert.equal(await summary.count(),0);assert.ok(seen.includes(''));
  await p.reload();await empty.waitFor();
  const before=seen.length;
  await p.goto(base+'/#/mini-diagnostic/'+unknown);
  await p.getByText('Эта техника недоступна.',{exact:false}).waitFor();assert.equal(await summary.count(),0);
  assert.equal(seen.length,before,'Unknown selection must not query an unfiltered or guessed history');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({w,geo,confirmedFullLabel:true,exactScope:true,unknownFailsClosed:true}));
 }finally{await c.close();}
}}finally{await browser.close();}
