import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const base='http://archive-keyboard-return.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-archive-keyboard';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const rows=Array.from({length:28},(_,i)=>({id:'79010000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
 number:9500+i,service:'electric',description:'Учебный архив '+i,created_at:new Date(Date.UTC(2026,11,1,i)).toISOString(),status:'completed',payment_method:'cash'}));
const linkedConsult={...rows[0],id:'79020000-0000-4000-8000-000000000001',number:96010,service:'consult',description:'Учебная связанная консультация'};
const bookingRecord=(id,number,name)=>({id,number,status:'closed',statusName:'Закрыта',center:{name,address:'Учебный проезд'},
 needName:'Электрика',vehicle:{id:'79020000-0000-4000-8000-000000000004',brand:'КамАЗ',model:'54901',plate:'Учебная машина'},
 whenDay:'2026-12-01',whenTime:'14:20',arrival:'self',works:[],notes:[],reviewStars:null,paymentStatus:'awaiting_payment'});
const looseBooking=bookingRecord('79020000-0000-4000-8000-000000000002',96011,'Учебная отдельная рембаза');
const linkedBooking={...bookingRecord('79020000-0000-4000-8000-000000000003',96012,'Учебная связанная рембаза'),fromOrderId:linkedConsult.id};
const targetId=rows[13].id;
const targetHref='#/order/'+targetId;
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const who of ['driver','owner'])for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 const writes=[],errors=[],p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 let missing=false,bookingArchive=false,allowClaims=null,arrived=null,pendingClaims=null;
 const bookingDetailReads=[];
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
  if(a==='/api/orders')return ok(bookingArchive?[...rows,linkedConsult]:missing?rows.filter(row=>row.id!==targetId):rows);
  if(a==='/api/bookings')return ok(bookingArchive?[looseBooking,linkedBooking]:[]);
  if(a.startsWith('/api/bookings/')){
   const record=bookingArchive?[looseBooking,linkedBooking].find(x=>a==='/api/bookings/'+x.id):null;
   if(record){bookingDetailReads.push(record.id);return ok(record);}
   return r.fulfill({status:404,json:{error:'fixture_wrong_booking'}});
  }
  if(a==='/api/orders/'+targetId)return ok({...rows[13],you:'client',createdAt:rows[13].created_at,paymentMethod:'cash',isSos:false,events:[],estimate:{zoneName:'Учебная зона',hour:null},actions:[],money:{callOut:0,work:0,discount:0,clientFee:0,total:0}});
  if(a==='/api/warranty-claims'){
    if(pendingClaims){arrived();await pendingClaims;if(p.isClosed())return;}
    return ok([{id:'qa-only',number:1,orderNumber:9500,status:'reviewing'}]);
  }
  return ok([]);
 });
 const target=p.locator('a[href="'+targetHref+'"]');

 const claims=p.getByText('Претензия №1 · заявка №9500',{exact:true});
 const tab=p.getByRole('tab',{name:'История',exact:true});
 const route=()=>p.waitForURL(u=>u.hash==='#/orders/history');
 const focusIs=loc=>loc.evaluate(el=>document.activeElement===el);
 const shot=n=>process.env.QA_SHOTS?p.screenshot({path:process.env.QA_SHOTS+'/'+who+'-'+width+'-'+n+'.png'}):Promise.resolve();
 const offset=height===320?170:190;
 const move=()=>target.evaluate((a,y)=>window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-y,behavior:'instant'}),offset);
 const at=()=>p.waitForFunction(([h,y])=>{const a=document.querySelector('a[href="'+h+'"]');return a&&Math.abs(a.getBoundingClientRect().top-y)<6;},[targetHref,offset]);
 const open=async keyboard=>{
   await move();await at();
   if(keyboard)await target.press('Enter');
   else{
     const point=await target.evaluate(a=>{const r=a.getBoundingClientRect();return {x:r.left+r.width/2,y:r.top+r.height/2};});
     await p.mouse.click(point.x,point.y);
   }
   await p.waitForURL(u=>u.hash===targetHref);
   await p.getByRole('heading',{name:/№9513.*Электрик/}).waitFor();
   await p.waitForFunction(()=>history.scrollRestoration==='auto');
 };
 const back=async()=>{await p.goBack();await route();};
 await p.goto(base+'/#/orders/history');await target.waitFor();await claims.waitFor();
 await p.waitForFunction(()=>history.scrollRestoration==='manual');
 const next=await target.evaluate(a=>{const links=[...a.closest('main').querySelectorAll('a[href^="#/order/"]')];return links[links.indexOf(a)+1]?.getAttribute('href');});
 assert.ok(next);

 await open(true);await back();await target.waitFor();
 await p.waitForFunction(h=>document.activeElement?.getAttribute('href')===h,targetHref);await at();await shot('keyboard-restored');
 await p.keyboard.press('Tab');assert.equal(await focusIs(p.locator('a[href="'+next+'"]')),true);
 await p.waitForFunction(()=>{const e=document.activeElement,r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
 await open(false);await back();await target.waitFor();await at();assert.equal(await focusIs(target),false);

 await open(true);
 const claimsRequested=new Promise(res=>{arrived=res;pendingClaims=new Promise(ok=>allowClaims=ok);});
 await back();await claimsRequested;await tab.focus();
 allowClaims();pendingClaims=null;await claims.waitFor();
 await p.waitForFunction(()=>history.state?.traksosArchiveKeyboardReturn20261213===null);
 assert.equal(await focusIs(tab),true);

 await open(true);missing=true;await back();
 await p.waitForFunction(()=>document.activeElement?.getAttribute('role')==='tab'&&document.activeElement.textContent==='История');
 assert.equal(await focusIs(tab),true);assert.equal(await target.count(),0);
 await p.waitForFunction(()=>{
   const t=document.activeElement,r=t.getBoundingClientRect(),rail=t.closest('[role="tablist"]').getBoundingClientRect();
   return r.left>=rail.left-1&&r.right<=rail.right+1&&t.contains(document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2));
 });
 await shot('removed-row-fallback');
 // Intent is consumed once and doesn't refocus the tab on reload.
 await p.reload();await claims.waitFor();
 assert.equal(await focusIs(tab),false);
 // Fresh detail document: the explicit Back fallback must target the archive.
 missing=false;
 await p.goto(base+'/'+targetHref);
 await p.getByRole('heading',{name:/№9513.*Электрик/}).waitFor();
 await p.reload();
 await p.getByRole('heading',{name:/№9513.*Электрик/}).waitFor();
 const archiveFallback=p.locator('main a.note[href="#/orders/history"]').filter({hasText:'← Назад'});
 await archiveFallback.waitFor();await archiveFallback.click();await route();
 await target.waitFor();assert.equal(await target.count(),1);
 console.log('PASS closed service request fallback after reload',who,width,height);
 // A filtered archive is still the person's working list after an ordinary Back.
 assert.deepEqual(await p.evaluate(()=>({secure:isSecureContext,uuid:typeof crypto.randomUUID,random:typeof crypto.getRandomValues})),{secure:false,uuid:'undefined',random:'function'});
 const filters=p.locator('details').filter({has:p.locator('summary').filter({hasText:/^Фильтры истории(?: · применены)?$/})});
 const archiveSelect=(panel,label)=>panel.locator('label').filter({has:p.getByText(label,{exact:true})}).locator('select');
 await filters.locator('summary').click();
 await filters.getByRole('searchbox').fill('9513');
 await archiveSelect(filters,'Тип работы').selectOption('order');
 await archiveSelect(filters,'Результат работы').selectOption('finished');
 await p.getByText('Задач в загруженной истории: 1',{exact:true}).waitFor();
 assert.equal(await p.locator('a[href^="#/order/"]').filter({hasText:'Учебный архив'}).count(),1);
 await target.press('Enter');await p.waitForURL(u=>u.hash===targetHref);
 await p.getByRole('heading',{name:/№9513.*Электрик/}).waitFor();
 await back();await target.waitFor();
 await p.getByText('Задач в загруженной истории: 1',{exact:true}).waitFor();
 assert.match(await p.evaluate(()=>history.state?.traksosArchiveFiltersReturn20270101??''),/^[0-9a-f]{32}$/);
 const returnedFilters=p.locator('details').filter({has:p.locator('summary').filter({hasText:/^Фильтры истории · применены$/})});
 assert.equal(await returnedFilters.evaluate(el=>el.open),true);
 assert.equal(await returnedFilters.getByRole('searchbox').inputValue(),'9513');
 assert.equal(await archiveSelect(returnedFilters,'Тип работы').inputValue(),'order');
 assert.equal(await archiveSelect(returnedFilters,'Результат работы').inputValue(),'finished');
 assert.equal(await p.locator('a[href^="#/order/"]').filter({hasText:'Учебный архив'}).count(),1);
 await p.waitForFunction(h=>document.activeElement?.getAttribute('href')===h,targetHref);
 await returnedFilters.getByRole('button',{name:'Сбросить фильтры',exact:true}).click();
 await p.locator('a[href^="#/order/"]').filter({hasText:'Учебный архив'}).nth(27).waitFor();
 console.log('PASS client archive filters and focus retained after Back',who,width,height);
 // Separate fixture phase: two closed bookings, one attached to a visible consultation.
 bookingArchive=true;await p.reload();await claims.waitFor();
 const bookingLink=record=>p.locator('main a[href="#/booking/'+record.id+'"]');
 await bookingLink(looseBooking).waitFor();await bookingLink(linkedBooking).waitFor();
 const consultLink=p.locator('main a[href="#/order/'+linkedConsult.id+'"]');
 for(const record of [looseBooking,linkedBooking]){
   const own=bookingLink(record),other=bookingLink(record===looseBooking?linkedBooking:looseBooking);
   const detailHref='#/booking/'+record.id;
   const panel=p.locator('details').filter({has:p.locator('summary').filter({hasText:/^Фильтры истории(?: · применены)?$/})});
   await panel.locator('summary').click();
   await panel.getByRole('searchbox').fill(String(record.number));
   await archiveSelect(panel,'Тип работы').selectOption('booking');
   await archiveSelect(panel,'Результат работы').selectOption('finished');
   await p.getByText('Задач в загруженной истории: 1',{exact:true}).waitFor();
   assert.equal(await own.count(),1);assert.equal(await other.count(),0);
   assert.equal(await consultLink.count(),record===linkedBooking?1:0);
   await own.press('Enter');await p.waitForURL(u=>u.hash===detailHref);
   await p.getByRole('heading',{name:'Ремонт на рембазе',exact:true}).waitFor();
   await p.getByText('№'+record.number+' · Электрика',{exact:true}).waitFor();
   assert.match(await p.locator('main').innerText(),new RegExp(record.center.name));
   await back();await own.waitFor();
   await p.getByText('Задач в загруженной истории: 1',{exact:true}).waitFor();
   assert.equal(await panel.evaluate(el=>el.open),true);
   assert.equal(await panel.getByRole('searchbox').inputValue(),String(record.number));
   assert.equal(await archiveSelect(panel,'Тип работы').inputValue(),'booking');
   assert.equal(await archiveSelect(panel,'Результат работы').inputValue(),'finished');
   assert.equal(await own.count(),1);assert.equal(await other.count(),0);
   assert.equal(await consultLink.count(),record===linkedBooking?1:0);
   await p.waitForFunction(h=>document.activeElement?.getAttribute('href')===h,detailHref);
   // A fresh history visit (not Back to the stored entry) may not inherit its filters.
   await p.getByRole('tab',{name:/^Сейчас(?: · \d+)?$/}).click();
   await p.waitForURL(u=>u.hash==='#/orders');
   await tab.click();await route();
   await bookingLink(looseBooking).waitFor();await bookingLink(linkedBooking).waitFor();
   assert.equal(await p.getByText('Фильтры истории · применены',{exact:true}).count(),0);
   await panel.locator('summary').click();
   assert.equal(await panel.getByRole('searchbox').inputValue(),'');
   assert.equal(await archiveSelect(panel,'Тип работы').inputValue(),'all');
   assert.equal(await archiveSelect(panel,'Результат работы').inputValue(),'all');
   await panel.locator('summary').click();
   console.log('PASS filtered booking Back and fresh visit',record===linkedBooking?'linked consultation':'loose',who,width,height);
 }
 assert.deepEqual(bookingDetailReads,[looseBooking.id,linkedBooking.id]);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS archive keyboard, pointer, delayed claims and deleted row',who,width,height);
 }catch(e){console.error(who,width,height,await p.evaluate(()=>({hash:location.hash,focused:document.activeElement?.outerHTML.slice(0,160),scrollY})));throw e;}
 finally{allowClaims?.();await c.close();}
}}finally{await b.close();}
