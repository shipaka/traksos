import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const base=process.env.QA_ARCHIVE_HISTORY_ONLY==='1'?'http://archive-anchor-test.invalid':'http://127.0.0.1:38032',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const rows=Array.from({length:28},(_,i)=>({id:'79010000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
 number:9500+i,service:'electric',description:'Учебный архив '+i,created_at:new Date(Date.UTC(2026,11,1,i)).toISOString(),status:'completed',payment_method:'cash'}));
const targetId=rows[13].id;
const targetHref='#/order/'+targetId;
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const who of ['driver','owner'])for(const [width,height] of [[390,900],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 const writes=[],errors=[],p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 let claimsDown=false,hold=false,observe,finish;const pending=new Promise(r=>observe=r),held=new Promise(r=>finish=r);
 try{
 await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-archive');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-'+who,name:'Учебный клиент',roles:who==='driver'?['client','driver']:['client'],owner_id:who==='driver'?'qa-owner':null});
  if(a==='/api/orders')return ok(rows);
  if(a==='/api/orders/'+targetId)return r.fulfill({status:404,json:{error:'Учебная карточка'}});
  if(a==='/api/warranty-claims'){
    if(hold){hold=false;observe();await held;if(p.isClosed())return;}
    if(claimsDown)return r.fulfill({status:503,json:{error:'Временная учебная ошибка'}}).catch(e=>{if(!/Target.*closed|Invalid InterceptionId/i.test(String(e)))throw e;});
    return ok([{id:'qa-only',number:1,orderNumber:9500,status:'reviewing'}]);
  }
  return ok([]);
 });
 const target=p.locator('a[href="'+targetHref+'"]');
 const retry=p.getByRole('button',{name:'Повторить загрузку претензий'});
 const move=async top=>target.evaluate((a,y)=>window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-y,behavior:'instant'}),top);
 const at=async top=>p.waitForFunction(([h,y])=>{const a=document.querySelector('a[href="'+h+'"]');return a&&Math.abs(a.getBoundingClientRect().top-y)<6;},[targetHref,top]);
 const saved=async expected=>p.waitForFunction(([href,want])=>{
   const token=history.state?.traksosArchiveEntry20261211;
   const data=token?JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token]:history.state?.traksosArchiveReturn20261211;
   return data&&Math.abs(data.y-scrollY)<2&&(data.href===href)===want;
 },[targetHref,expected]);
 await p.goto(base+'/#/orders/history');await target.waitFor();
 await p.getByText('Претензия №1 · заявка №9500',{exact:true}).waitFor();await move(190);await at(190);
 assert.equal(await p.evaluate(()=>history.scrollRestoration),'manual');
 const hit=await target.evaluate(a=>{const r=a.getBoundingClientRect(),x=r.left+r.width/2,y=r.top+r.height/2;return {x,y,ok:a.contains(document.elementFromPoint(x,y))};});
 assert.ok(hit.ok);await p.mouse.click(hit.x,hit.y);await p.waitForURL(u=>u.hash===targetHref);
 await p.waitForFunction(()=>history.scrollRestoration==='auto');
 await p.goBack();await target.waitFor();await at(190);
 claimsDown=true;await p.reload();await retry.waitFor();await at(190);
 hold=true;await retry.click();await pending;
 // Hard reload before a debounced scroll-save can fire.
 const wanted=await target.evaluate(a=>{
   window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-320,behavior:'instant'});
   return a.getBoundingClientRect().top;
 });
 assert.ok(Math.abs(wanted-320)<6);
 await p.reload({waitUntil:'domcontentloaded'});await retry.waitFor();await at(wanted);await saved(true);
 // If the person intentionally leaves that row, persist a different anchor.
 await move(-500);await saved(false);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS CAL-01 prior detail, claims retry F5 and scrolled-away fallback',who,width);
 }finally{finish();await c.close();}
}}finally{await b.close();}
