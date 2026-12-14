import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';

const base='http://customer-desk-status.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const cars=[{id:id(7011),kind:'truck',brand:'DAF',model:'XF105',year:2015},{id:id(7012),kind:'truck',brand:'Volvo',model:'FH',year:2018}];
for(let i=3;i<=7;i++)cars.push({id:id(7010+i),kind:'truck',brand:'DAF',model:'XF105',year:2015});
const orders=[
 {id:id(701),number:840701,service:'electric',status:'working',address:'Учебный адрес A',description:'Учебная заявка A',vehicle:cars[0]},
 {id:id(702),number:840702,service:'tow',status:'accepted',address:'Учебный адрес B',description:'Учебная заявка B',vehicle:cars[1]},
];
const views=[[900,700],[1440,900],[1536,864],[320,568],[390,844],[568,320]];
const screenshots=process.env.QA_SHOTS;
if(screenshots)await fs.mkdir(screenshots,{recursive:true});
async function open(width,height,role='owner',fault=null,freshCookies=false){
 let state=fault||'empty',ws,ordersReads=0,hold=null;
 const wide=width>=900,ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(wide?{}:{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],serviceReads=[],fleetReads=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(fresh=>{
  if(!fresh)localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-owner-location');
  window.qaGpsCalls=0;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_yes,no){window.qaGpsCalls++;queueMicrotask(()=>no({code:1,message:'Permission denied (fixture)'}));}}});
 },freshCookies);
 await ctx.routeWebSocket('**/ws?*',socket=>{ws=socket;});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:id(role==='owner'?1:2),name:'Учебный пользователь',roles:role==='owner'?['client']:['driver'],owner_id:role==='owner'?null:id(1)});
  if(a==='/api/orders'){ordersReads++;if(hold)await hold.promise;if(state==='bad')return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой списка'}});return ok(state==='active'?[{...orders[0],vehicle_id:cars[0].id}]:state==='completed'?[{...orders[0],status:'completed',vehicle_id:cars[0].id}]:[]);}
  if(a.startsWith('/api/orders/'))return ok(orders.find(o=>o.id===a.split('/').at(-1))??{});
  if(a==='/api/fleet'){
   fleetReads.push(a);
   return fault==='fleet-retry'&&fleetReads.length===1?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({cars,pending:[]});
  }
  if(a==='/api/fleet/rules')return ok({allow:{repair:true,tow:true,service:true,consult:true,insurance:true,inspection:true,shop:true}});
  if(a==='/api/vehicles')return ok(cars);
  if(a==='/api/services'){serviceReads.push(u.searchParams.toString());return ok([]);}
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 return {orderCount:()=>ordersReads, setState:next=>{state=next;},
  hold:()=>{let go;const promise=new Promise(resolve=>{go=resolve;});hold={promise};return ()=>{hold=null;go();};},
  transition:async (next)=>{
   state=next;
   if(!ws)await page.waitForTimeout(100);
   assert.ok(ws,'initial fixture WebSocket');
   const done=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders');
   ws.send(JSON.stringify({type:'order',orderId:orders[0].id}));
   await done;
  },page,ctx,writes,errors,serviceReads,fleetReads,wide,shot:label=>screenshots&&[390,1440].includes(width)?page.screenshot({path:screenshots+'/'+width+'-'+label+'.png',fullPage:true,animations:'disabled'}):Promise.resolve()};
}



try{for(const role of ['owner','driver'])for(const [w,h] of [[1440,900],[1024,768],[390,844],[320,568]]){
 const q=await open(w,h,role,'bad'),p=q.page,main=p.locator('main');
 const pc=w>=900, failure=main.getByText(pc?'Не удалось обновить заявки.':'Не удалось обновить заявки',{exact:true});
 const retry=main.getByRole('button',{name:pc?'Повторить загрузку заявок':'Повторить',exact:true});
 const action=main.getByRole('link',{name:pc?'Вызвать специалиста':'Новая заявка на сервис',exact:true});
 const empty=main.getByText(/(?:Нет активных заявок|Активных заявок (?:сейчас )?нет)/i).first();
 const active=main.locator('a[href="#/order/'+orders[0].id+'"]').first();
 try{
   await p.goto(base+'/#/');
   await failure.waitFor();await retry.waitFor();assert.equal(await retry.count(),1);
   assert.equal(await empty.count(),0);assert.equal(await active.count(),0);
   if(pc)assert.equal(await main.getByText('Пока неизвестно, есть ли активные заявки.',{exact:false}).count(),1);
   await q.transition('empty');await empty.waitFor();await action.waitFor();
   if(screenshots)await p.screenshot({path:screenshots+'/'+role+'-'+w+'-empty.png',fullPage:true});
   const before=await action.evaluate(e=>{e.focus();window.__deskFirstHelp=e;return window.scrollY;});
   await q.transition('active');await active.waitFor();
   assert(await action.evaluate(e=>e===window.__deskFirstHelp&&document.activeElement===e),'no replacement or lost keyboard focus');
   if(pc)assert.equal(await p.evaluate(()=>window.scrollY),before);
   if(screenshots)await p.screenshot({path:screenshots+'/'+role+'-'+w+'-active.png',fullPage:true});
   await q.transition('bad');await failure.waitFor();await retry.waitFor();
   if(pc){
     assert.equal(await active.count(),0,'no action on unconfirmed snapshot');
     assert.equal(await main.getByText('Последний статус не подтверждён.',{exact:false}).count(),1);
   }
   await q.transition('completed');await empty.waitFor();assert.equal(await active.count(),0);
   await q.transition('bad');await failure.waitFor();
   assert.equal(await empty.count(),0);assert.equal(await retry.count(),1);
   if(screenshots)await p.screenshot({path:screenshots+'/'+role+'-'+w+'-error.png',fullPage:true});
   const seen=q.orderCount();q.setState('active');
   if(pc){
     const release=q.hold();
     try{
       await retry.focus();await retry.press('Enter');
       await main.getByRole('button',{name:'Проверяем заявки…',exact:true}).waitFor();
       await p.keyboard.press('Enter');await p.waitForTimeout(100);
       assert.equal(q.orderCount(),seen+1,'repeat cannot start a second request');
     }finally{release();}
   }else await retry.click();
   await active.waitFor();assert.equal(await failure.count(),0);
   if(pc)assert(await action.evaluate(e=>document.activeElement===e),'restore focus after explicit recovery');
   assert.deepEqual(q.errors,[]);assert.deepEqual(q.writes,[]);
   console.log('PASS customer desk',role,w,h,'cold error, current transition, stale active/empty, retry and focus');
 }finally{await q.ctx.close();}
 }
 for(const role of ['owner','driver'])for(const [w,h] of [[320,568],[390,844],[568,320]]){
  const q=await open(w,h,role,null,true),p=q.page;
  try{
   await p.goto(base+'/#/');
   const action=p.locator('main').getByRole('link',{name:'Новая заявка на сервис',exact:true});
   const notice=p.locator('footer.site-footer > .banner');
   await action.waitFor();await notice.waitFor();
   const geometry=()=>action.evaluate(e=>{
    const a=e.getBoundingClientRect(),b=document.querySelector('footer.site-footer > .banner').getBoundingClientRect();
    const cx=(a.left+a.right)/2,cy=(a.top+a.bottom)/2,hit=document.elementFromPoint(cx,cy);
    return {visible:cy>=0&&cy<innerHeight,clickable:!!hit&&e.contains(hit),
     overlap:Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top))};
   });
   const first=await geometry();
   if(first.visible)assert.equal(first.clickable,true,'visible service action is not covered on entry');
   await action.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
   const scrolled=await geometry();
   assert.ok(scrolled.visible&&scrolled.clickable&&scrolled.overlap===0,JSON.stringify(scrolled));
   if(screenshots)await p.screenshot({path:screenshots+'/'+role+'-'+w+'-request-with-notice.png'});
   await action.tap();await p.waitForURL(/#\/sos(?:\?|$)/);
   assert.equal(await p.evaluate(()=>localStorage.getItem('traksos.cookie')),null);
   await p.goto(base+'/#/orders/history');
   const menuTab=p.locator('.tabbar a[href="#/menu"]');
   await notice.waitFor();await menuTab.waitFor();
   const menuClear=await menuTab.evaluate(e=>{
    const a=e.getBoundingClientRect(),el=document.elementFromPoint((a.left+a.right)/2,(a.top+a.bottom)/2);
    return !!el&&e.contains(el);
   });
   assert.equal(menuClear,true,'cookie notice must not cover the bottom menu on order history');
   await menuTab.tap();await p.waitForURL(/#\/menu$/);
   await p.goto(base+'/#/');
   const dismiss=notice.getByRole('button',{name:'Понятно',exact:true});
   await dismiss.click();await notice.waitFor({state:'detached'});
   await p.reload();await action.waitFor();assert.equal(await notice.count(),0);
   assert.deepEqual(q.errors,[]);assert.deepEqual(q.writes,[]);
   console.log('PASS mobile cookie notice and service route',role,w,h);
  }finally{await q.ctx.close();}
 }
}finally{await browser.close();}
