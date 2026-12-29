import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const fake='http://client-calendar-filter.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const slots=[[320,568],[390,844],[568,320],[1440,900]];
const day='2026-12-13';
async function run(role,[width,height]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
 ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage();page.setDefaultTimeout(7500);
 let phase='partial';const errors=[],reads=[],writes=[];page.on('pageerror',e=>errors.push(String(e)));
 const path='/api/client/calendar';
 await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','qa-calendar-filter');});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),p=u.pathname;
  if(u.origin!==fake)return r.abort();
  if(req.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(req.method()!=='GET'){writes.push(p);return r.abort();}
  if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(p==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-fleet':null}});
  if(p===path){
   const from=u.searchParams.get('from'),to=u.searchParams.get('to');
   reads.push({from,to,query:u.search});
   const roadside={id:'road-fixture',kind:'roadside',number:83301,service:'electric',day:from,brand:'Scania',model:'R450 Super',
     starts_at:from+'T20:45:00Z',ends_at:from+'T22:15:00Z',order_id:'79010000-0000-4000-8000-000000000033',confirmation:'confirmed'};
   const service={id:'service-fixture',kind:'service',number:833010,service:'electric',day:from,brand:'Volvo',model:'FH',confirmed_time:null,requested_time:'10:00',confirmation:'pending'};
   const due={id:'inspection-fixture',vehicle_id:'qa-volvo',kind:'inspection',day:from,brand:'Volvo',model:'FH',source:'owner_confirmed'};
   const maint={id:'maint-fixture',vehicle_id:'qa-scania',kind:'maintenance',day:to,brand:'Scania',model:'R450 Super',source:'owner_confirmed'};
   return r.fulfill({json:{timezone:'Europe/Moscow',from,to,truncated:phase==='partial',items:[roadside,service],
     maintenanceDates:{items:[due,maint],truncated:false}}});
  }
  if(p==='/api/orders/79010000-0000-4000-8000-000000000033')return r.fulfill({status:503,json:{error:'Временный учебный отказ карточки'}});
  if(p.startsWith('/api/'))return r.fulfill({json:[]});
  const file=resolve(root,p==='/'?'index.html':'.'+p);
  if(!file.startsWith(root+'/'))return r.abort();
  try{return await r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
 });
 const region=page.getByRole('region',{name:'Календарь заявок'}), disclosure=region.locator('summary').filter({hasText:'Фильтры календаря'});
 const query=region.getByRole('searchbox',{name:'Номер или автомобиль'}),kind=region.getByLabel('Тип записи',{exact:true}),state=region.getByLabel('Состояние записи',{exact:true});
 const road=region.locator('a[href="#/order/79010000-0000-4000-8000-000000000033"]'),station=region.locator('a[href="#/booking/service-fixture"]');
 const inspection=region.locator('a[href="#/garage/qa-volvo"]'),maintenance=region.locator('a[href="#/garage/qa-scania"]');
 const count=n=>region.getByText('Найдено в загруженных записях: '+n+' из 4.',{exact:true});
 const show=async (...rows)=>{for(const r of rows)await r.first().waitFor();};
 const hide=async (...rows)=>{for(const r of rows)assert.equal(await r.count(),0);};
 try{
  await page.goto(fake+'/#/orders/calendar/'+day);await show(road,station,inspection,maintenance);
  assert.equal(await road.count(),2,'one actual booking is displayed on both Moscow dates');
  assert.equal(await road.filter({hasText:'Продолжение с предыдущего дня'}).count(),1);
  assert.equal(await query.isVisible(),false);await disclosure.press('Enter');await query.waitFor();
  await query.focus(); await page.keyboard.press('Tab');
  await page.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return e?.id==='calendar-filter-kind-control'&&r&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
  await page.keyboard.press('Tab');
  await page.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return e?.id==='calendar-filter-status-control'&&r&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
  await query.fill('№ 083301');await count(1).waitFor();await show(road);assert.equal(await road.count(),2);await hide(station,inspection,maintenance);
  // A real navigation and Back restore the exact filtered entry, including
  // the second (overnight) row and open disclosure, without saving search text.
  const second=road.nth(1);
  const originalDay=await second.getAttribute('data-calendar-day');
  await second.press('Enter');
  await page.waitForURL(u=>u.hash==='#/order/79010000-0000-4000-8000-000000000033');
  await region.waitFor({state:'hidden'});
  await page.evaluate(()=>history.back());
  await page.waitForURL(u=>u.hash==='#/orders/calendar/'+day);
  await count(1).waitFor();await query.waitFor();await show(road);
  assert.equal(await query.inputValue(),'№ 083301');
  assert.equal(await road.count(),2);
  assert.equal(await second.getAttribute('data-calendar-day'),originalDay);
  await page.waitForFunction(()=>document.activeElement?.getAttribute('data-calendar-day')=== '2026-12-14');
  assert.equal(await second.evaluate(e=>document.activeElement===e),true);
  await hide(station,inspection,maintenance);
  assert.equal(await page.evaluate(()=>JSON.stringify(history.state??{}).includes('№ 083301')),false);
  assert.doesNotMatch(page.url(),/083301/);
  const requests=reads.length;
  await query.fill('vOLVo fh');await count(2).waitFor();await show(station,inspection);await hide(road,maintenance);
  await kind.selectOption('inspection');await state.selectOption('planned');await count(1).waitFor();await show(inspection);await hide(station,road,maintenance);
  await state.selectOption('pending');await count(0).waitFor();await hide(road,station,inspection,maintenance);
  await region.getByText(/В загруженной части совпадений нет/).waitFor();assert.doesNotMatch(page.url(),/vOLVo/i);
  assert.equal(reads.length,requests);assert.equal(await page.evaluate(()=>JSON.stringify(localStorage).toLowerCase().includes('volvo')),false);
  if(process.env.QA_SHOTS){await fs.mkdir(process.env.QA_SHOTS,{recursive:true});await state.scrollIntoViewIfNeeded();await page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'.png'});}
  phase='complete';await region.getByRole('button',{name:'Обновить календарь',exact:true}).press('Enter');
  await region.getByText(/В выбранном периоде совпадений нет/).waitFor();
  assert.equal(await query.inputValue(),'vOLVo fh');
  await region.getByRole('button',{name:'Сбросить фильтры',exact:true}).press('Enter');
  await show(road,station,inspection,maintenance);
  assert.equal(await query.evaluate(e=>document.activeElement===e),true);
  assert.equal(await query.inputValue(),'');assert.equal(await kind.inputValue(),'all');assert.equal(await state.inputValue(),'all');
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS client calendar filters',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,error:String(e),body:(await page.locator('body').innerText()).slice(0,3200),reads,writes,errors}));throw e;}
 finally{await c.close();}
}
try{for(const dims of slots)await Promise.all(['client','driver'].map(role=>run(role,dims)));}
finally{await b.close();}
