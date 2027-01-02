import {verifyOwnerDecision} from './owner-decision-readback.mjs';
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';

const base='http://owner-location-qa.invalid',root=resolve('web/dist');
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
async function open(width,height,role='owner',fault=null){
 const wide=width>=900,ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(wide?{}:{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],serviceReads=[],fleetReads=[],maintenanceReads=[],adminSummaryReads=[],adminLiveReads=[],modQueueReads=[],sockets=[];let socketReady;const ready=new Promise(resolve=>{socketReady=resolve;});
 const reminderReads=[],reminderState={insurance:true,leadDays:[30,7],failInsurance:false,failMaintenance:false};
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(role=>{
  localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role==='admin'?'admin':role==='moderator'?'moderator':'client');localStorage.setItem('traksos.token','fixture-owner-location');
  window.qaGpsCalls=0;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_yes,no){window.qaGpsCalls++;queueMicrotask(()=>no({code:1,message:'Permission denied (fixture)'}));}}});
 },role);
 await ctx.routeWebSocket('**/ws?*',ws=>{sockets.push(ws);socketReady();});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:id(role==='owner'?1:2),name:'Учебный пользователь',roles:role==='admin'?['admin']:role==='moderator'?['moderator']:role==='owner'?['client']:['driver'],owner_id:role==='driver'?id(1):null});
  if(a==='/api/admin/summary'&&fault==='admin-repeat'){
   adminSummaryReads.push(a);
   if(adminSummaryReads.length===2)return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой сводки'}});
   return ok({today:{orders:adminSummaryReads.length===1?73:2,mastersOnline:0,towOnline:0,disputesOpen:0,modOpen:0},money:{awaitingConfirmation:0},coverage:{centers:[]}});
  }
  if(a==='/api/admin/live'&&fault==='admin-repeat'){
   adminLiveReads.push(a);
   if(adminLiveReads.length===2)return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой ленты'}});
   return ok(adminLiveReads.length===1?[{...orders[0],is_sos:true}]:[]);
  }
  if(a==='/api/mod/cases'&&fault==='mod-repeat'){
   modQueueReads.push(u.search);
   if(modQueueReads.length===2)return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой очереди'}});
   return ok({items:modQueueReads.length===1?[{id:id(811),number:811,title:'Учебное обращение',priority:1}]:[]});
  }
  if(a==='/api/mod/cases/'+id(811)&&fault==='mod-repeat')return ok({number:811,title:'Учебное дело',status:'open'});
  if(a==='/api/orders')return ok(fault==='active'?orders:[]);
  if(a.startsWith('/api/orders/'))return ok(orders.find(o=>o.id===a.split('/').at(-1))??{});
  if(a==='/api/fleet'){
   fleetReads.push(a);
   if(fault==='driver-month-amount')return ok({cars:[{...cars[0],driver:{id:id(2),name:'Учебный водитель',phone:null,since:null,monthSpent:1234500}},cars[1]],pending:[],settings:{mode:'approve',allow:{},perOrder:null,perMonth:5000000},company:{}});
   if(fault==='fleet-repeat'&&fleetReads.length===2)return r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}});
   if(fault==='fleet-repeat'&&fleetReads.length>=3)return ok({cars:cars.slice(0,2),pending:[],settings:{mode:'approve',allow:{},perOrder:null,perMonth:null},company:{}});
   return fault==='fleet-retry'&&fleetReads.length===1?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({cars,pending:[],settings:{mode:'approve',allow:{},perOrder:null,perMonth:null},company:{}});
  }
  if(fault==='maintenance'&&/^\/api\/vehicles\/[^/]+\/maintenance-dates$/.test(a)){
   maintenanceReads.push(a);
   if(role!=='owner')return r.fulfill({status:403,json:{error:'forbidden',message:'Учебный запрет'}});
   return ok({items:a.includes(cars[0].id)?[
     {id:'7101',kind:'maintenance',dueOn:'2027-01-02',source:'owner_confirmed'},
     {id:'7102',kind:'inspection',dueOn:'2026-12-30',source:'owner_confirmed'},
   ]:[]});
  }
  if(a==='/api/fleet/maintenance-reminders'&&fault==='maintenance')return ok({leadDays:[]});
  if(fault==='reminder-check'&&a==='/api/insurance-reminders/settings'){
   reminderReads.push(a);
   return reminderState.failInsurance?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({enabled:reminderState.insurance});
  }
  if(fault==='reminder-check'&&a==='/api/fleet/maintenance-reminders'){
   reminderReads.push(a);
   return reminderState.failMaintenance?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({leadDays:reminderState.leadDays});
  }
  if(a==='/api/vehicles')return ok(cars);
  if(a==='/api/services'){serviceReads.push(u.searchParams.toString());return ok([]);}
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 return {page,ctx,writes,errors,serviceReads,fleetReads,maintenanceReads,adminSummaryReads,adminLiveReads,modQueueReads,sockets,ready,wide,reminderReads,reminderState,shot:label=>screenshots&&[390,1440].includes(width)?page.screenshot({path:screenshots+'/'+width+'-'+label+'.png',fullPage:true,animations:'disabled'}):Promise.resolve()};
}
const active=el=>el===document.activeElement;

try{for(const [w,h] of [[900,700],[1440,900],[1536,864]]){
 const {ctx,page:p,writes,errors}=await open(w,h);
 try{
  await p.goto(base+'/#/');
  const pane=p.locator('.approved-pc-fleet-list');
  const cards=pane.locator('a.approved-pc-fleet-vehicle');await cards.first().waitFor();
  const lst=await cards.evaluateAll(xs=>xs.map(el=>el.getAttribute('href')));
  const summary=await p.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Сводка автопарка',exact:true})}).innerText();
  const title=await pane.innerText();const label=await pane.locator('a[href="#/fleet"]').innerText();
  assert.equal(lst.length,5);assert.match(summary,/Машин в автопарке: 7/);
  assert.match(title,/Показано 5 из 7 машин/);
  assert.equal(await pane.locator('a[href="#/fleet"]').count(),1);
  if(screenshots){await pane.scrollIntoViewIfNeeded();await p.screenshot({path:screenshots+'/fleet-'+w+'.png'});}
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS fleet preview: five of seven, single link',w,h);
 }finally{await ctx.close();}
}

 for(const [w,h] of [[900,700],[1440,900]]){
  const fixture=await open(w,h,'owner','fleet-repeat');
  const p=fixture.page;
  try{
   await p.goto(base+'/#/');
   const pane=p.locator('.approved-pc-fleet-list');
   const cards=pane.locator('a.approved-pc-fleet-vehicle');
   const summary=p.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Сводка автопарка',exact:true})});
   await cards.first().waitFor();
   await summary.getByText('7',{exact:true}).waitFor();
   await Promise.race([fixture.ready,p.waitForTimeout(5000).then(()=>{throw Error('fixture websocket not ready');})]);
   fixture.sockets.at(-1).send(JSON.stringify({type:'fleet'}));
   const retry=pane.getByRole('button',{name:'Обновить',exact:true});
   await retry.waitFor();
   assert.equal(await cards.count(),0);
   assert.match(await summary.innerText(),/Машин в автопарке: —/);
   assert.match(await summary.innerText(),/Ждут решения владельца: —/);
   assert.equal(await pane.getByText(/Показано 5 из 7/).count(),0);
   await retry.press('Enter');
   await summary.getByText('2',{exact:true}).waitFor();
   assert.equal(await cards.count(),2);
   assert.deepEqual(fixture.fleetReads,['/api/fleet','/api/fleet','/api/fleet']);
   assert.deepEqual(fixture.writes,[]);assert.deepEqual(fixture.errors,[]);
   console.log('PASS owner fleet preview failure and retry',w,h);
  }finally{await fixture.ctx.close();}
 }
 for(const [w,h] of [[900,700],[1440,900]]){
  const fixture=await open(w,h,'admin','admin-repeat');
  const p=fixture.page;
  try{
   await p.goto(base+'/#/admin');
   const desk=p.locator('main.approved-pc-admin');
   const attention=desk.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Требуют внимания',exact:true})});
   const summary=desk.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Рабочая сводка',exact:true})});
   const urgent=attention.locator('a[href="#/order/'+orders[0].id+'"]');
   await urgent.waitFor();await summary.getByText('73',{exact:true}).waitFor();
   await Promise.race([fixture.ready,p.waitForTimeout(5000).then(()=>{throw Error('fixture websocket not ready');})]);
   fixture.sockets.at(-1).send(JSON.stringify({type:'order'}));
   const summaryRetry=summary.getByRole('button',{name:'Обновить',exact:true});
   const liveRetry=attention.getByRole('button',{name:'Обновить',exact:true});
   await summaryRetry.waitFor();await liveRetry.waitFor();
   assert.equal(await desk.getByText('73',{exact:true}).count(),0);
   assert.equal(await urgent.count(),0);
   assert.equal(await desk.getByText('Пока нет подтверждённых точек',{exact:true}).count(),0);
   assert.equal(await attention.getByText('Срочных заявок в текущей выборке нет.',{exact:true}).count(),0);
   await summaryRetry.press('Enter');await summary.getByText('2',{exact:true}).waitFor();
   await liveRetry.press('Enter');await attention.getByText('Срочных заявок в текущей выборке нет.',{exact:true}).waitFor();
   assert.deepEqual(fixture.adminSummaryReads,['/api/admin/summary','/api/admin/summary','/api/admin/summary']);
   assert.deepEqual(fixture.adminLiveReads,['/api/admin/live','/api/admin/live','/api/admin/live']);
   assert.deepEqual(fixture.writes,[]);assert.deepEqual(fixture.errors,[]);
   console.log('PASS admin desktop summary and live read failure/retry',w,h);
  }finally{await fixture.ctx.close();}
 }
 for(const [w,h] of [[900,700],[1440,900]]){
  const fixture=await open(w,h,'moderator','mod-repeat');
  const p=fixture.page;
  try{
   await p.goto(base+'/#/moderation');
   const desk=p.locator('main.approved-pc-moderator');
   const queue=desk.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Очередь обращений',exact:true})});
   const card=desk.locator('.approved-pc-case');
   await queue.getByText('Учебное обращение',{exact:true}).waitFor();
   await card.getByText('Учебное дело',{exact:true}).waitFor();
   await Promise.race([fixture.ready,p.waitForTimeout(5000).then(()=>{throw Error('fixture websocket not ready');})]);
   fixture.sockets.at(-1).send(JSON.stringify({type:'mod_case'}));
   const retry=queue.getByRole('button',{name:'Обновить',exact:true});
   await retry.waitFor();
   assert.equal(await queue.getByText('Учебное обращение',{exact:true}).count(),0);
   assert.equal(await card.count(),0);
   assert.equal(await queue.getByText('Открытых дел в очереди нет.',{exact:true}).count(),0);
   await retry.press('Enter');
   await queue.getByText('Открытых дел в очереди нет.',{exact:true}).waitFor();
   assert.equal(await card.count(),0);
   assert.deepEqual(fixture.modQueueReads,['?kind=dispute','?kind=dispute','?kind=dispute']);
   assert.deepEqual(fixture.writes,[]);assert.deepEqual(fixture.errors,[]);
   console.log('PASS moderator desktop queue failed read and retry',w,h);
  }finally{await fixture.ctx.close();}
 }
 // Month-spent belongs to the driver's limit, not paid sums of a vehicle.
 for(const [w,h] of [[390,844],[1440,900]]){
  const owner=await open(w,h,'owner','driver-month-amount');
  try{
   const p=owner.page;
   await p.goto(base+'/#/fleet');
   const row=car=>p.locator('article.fleet-mobile-car').filter({has:p.locator('a[href="#/garage/'+car.id+'"]')});
   const assigned=row(cars[0]), unassigned=row(cars[1]);
   await assigned.getByText(/По заявкам водителя за месяц: 12\s*345/).waitFor();
   await assigned.getByText('Учитываются заявки в работе и предварительные суммы; это не сумма оплат машины.',{exact:true}).waitFor();
   await unassigned.getByText('Водитель не назначен',{exact:true}).waitFor();
   assert.equal(await unassigned.getByText(/По заявкам водителя/).count(),0);
   assert.equal(await unassigned.getByText(/это не сумма оплат машины/).count(),0);
   assert.equal(await assigned.getByText(/^За месяц /).count(),0);
   assert.deepEqual(owner.writes,[]);assert.deepEqual(owner.errors,[]);
   await owner.shot('fleet-driver-month-limit');
   console.log('PASS fleet driver month limit is not vehicle payments',w,h);
  }finally{await owner.ctx.close();}
 }
 // Existing settings are mounted before their details are opened. An external
 // change must be discoverable by a read-only recheck without losing a draft.
 for(const [w,h] of [[320,568],[390,844],[1440,900]]){
  const owner=await open(w,h,'owner','reminder-check');
  try{
   const p=owner.page, insurancePath='/api/insurance-reminders/settings', maintenancePath='/api/fleet/maintenance-reminders';
   const reads=path=>owner.reminderReads.filter(x=>x===path).length;
   await p.clock.setFixedTime(new Date('2027-01-02T09:00:00Z'));
   await p.goto(base+'/#/fleet');
   const details=label=>p.locator('details.fleet-mobile-settings').filter({has:p.locator('summary').filter({hasText:label})});
   const insurance=details('Напоминания о страховке'), maintenance=details('Сроки ТО и техосмотра');
   await insurance.locator('summary').click();
   const checkbox=insurance.getByRole('checkbox',{name:'Получать напоминания'});
   await checkbox.waitFor();assert.equal(await checkbox.isChecked(),true);
   const insuranceRead=insurance.getByText(/Последняя сверка:/);await insuranceRead.waitFor();
   const beforeRead=await insuranceRead.innerText();
   await insurance.getByText(/её сохранение не подтверждает доставку/).waitFor();
   await insurance.locator('summary').click();
   owner.reminderState.insurance=false; // other signed-in device updated the setting
   await insurance.locator('summary').click();
   assert.equal(await checkbox.isChecked(),true);assert.equal(reads(insurancePath),1);
   owner.reminderState.failInsurance=true;
   await insurance.getByRole('button',{name:'Сверить настройку страховки'}).click();
   await insurance.getByText('Не удалось загрузить настройку.',{exact:true}).waitFor();
   assert.equal(await checkbox.count(),0);assert.equal(await insurance.getByText(/Последняя сверка:/).count(),0);
   owner.reminderState.failInsurance=false;
   await p.clock.setFixedTime(new Date('2027-01-02T09:05:00Z'));
   await insurance.getByRole('button',{name:'Обновить настройку'}).click();
   await checkbox.waitFor();assert.equal(await checkbox.isChecked(),false);
   assert.notEqual(await insuranceRead.innerText(),beforeRead);assert.equal(reads(insurancePath),3);
   await maintenance.locator('summary').click();
   const draft=maintenance.getByLabel(/^За сколько дней напоминать/);
   await draft.waitFor();assert.equal(await draft.inputValue(),'30, 7');
   await maintenance.getByText('На момент сверки: за 30 дн., за 7 дн.',{exact:true}).waitFor();
   await draft.fill('5, 0');
   owner.reminderState.leadDays=[14];owner.reminderState.failMaintenance=true;
   await maintenance.getByRole('button',{name:'Сверить сроки напоминаний'}).click();
   await maintenance.getByText('Не удалось получить данные.',{exact:true}).waitFor();
   await maintenance.getByText('Несохранённый черновик: 5, 0. Сначала сверьте настройку.',{exact:true}).waitFor();
   assert.equal(await maintenance.getByText(/На момент сверки:/).count(),0);
   assert.equal(await maintenance.getByRole('button',{name:'Сохранить настройки'}).count(),0);
   owner.reminderState.failMaintenance=false;
   await maintenance.getByRole('button',{name:'Обновить данные'}).click();
   await maintenance.getByText('На момент сверки: за 14 дн.',{exact:true}).waitFor();
   assert.equal(await draft.inputValue(),'5, 0');
   await maintenance.getByRole('button',{name:'Отменить изменение'}).click();
   assert.equal(await draft.inputValue(),'14');assert.equal(reads(maintenancePath),3);
   assert.deepEqual(owner.writes,[]);assert.deepEqual(owner.errors,[]);
   await owner.shot('fleet-reminder-recheck');
   console.log('PASS fleet reminder refresh, uncertain read and retained draft',w,h);
  }finally{await owner.ctx.close();}
 }
 // Real compiled account shell: fixed instant lies on the Moscow calendar date
 // 31 December regardless of the browser host timezone.
 for(const [w,h] of [[390,844],[1440,900]]){
  const owner=await open(w,h,'owner','maintenance');
  try{
   const p=owner.page;
   await p.clock.setFixedTime(new Date('2026-12-30T21:15:00Z'));
   await p.goto(base+'/#/fleet');
   const show=async car=>{
    const row=p.locator('article.fleet-mobile-car').filter({has:p.locator('a[href="#/garage/'+car.id+'"]')});
    await row.getByRole('button',{name:'Характеристики, ремонты, запчасти'}).click();
    const card=row.getByRole('region',{name:'Карточка '+car.brand+' '+car.model,exact:true});
    await card.getByText('Плановое обслуживание',{exact:true}).waitFor();
    return card;
   };
   const first=await show(cars[0]);
   const to=first.getByLabel('Следующее ТО',{exact:true}).locator('xpath=ancestor::form');
   const inspection=first.getByLabel('Следующий техосмотр',{exact:true}).locator('xpath=ancestor::form');
   await to.getByText(/02\.01\.2027.*До срока: 2 дн\. \(МСК\).*Источник: подтверждено владельцем/).waitFor();
   await inspection.getByText(/30\.12\.2026.*Просрочено на 1 дн\. \(МСК\).*Источник: подтверждено владельцем/).waitFor();
   const blank=await show(cars[1]);
   const blankTo=blank.getByLabel('Следующее ТО',{exact:true}).locator('xpath=ancestor::form');
   await blankTo.getByText(/Срок неизвестен/).waitFor();
   assert.equal(await blank.getByText(/Источник: подтверждено владельцем/).count(),0);
   assert.deepEqual(owner.maintenanceReads,cars.slice(0,2).map(car=>'/api/vehicles/'+car.id+'/maintenance-dates'));
   assert.deepEqual(owner.errors,[]);assert.deepEqual(owner.writes,[]);
  }finally{await owner.ctx.close();}
  const driver=await open(w,h,'driver','maintenance');
  try{
   await driver.page.goto(base+'/#/fleet');
   await driver.page.getByText('Парком управляет владелец',{exact:true}).waitFor();
   assert.equal(await driver.page.getByLabel('Следующее ТО',{exact:true}).count(),0);
   assert.deepEqual(driver.maintenanceReads,[]);
   assert.deepEqual(driver.errors,[]);assert.deepEqual(driver.writes,[]);
  }finally{await driver.ctx.close();}
  console.log('PASS Moscow maintenance countdown, confirmed source, unknown dates and driver scope',w,h);
 }
 for(const [width,height] of [[320,568],[390,844],[1440,900]]) await verifyOwnerDecision({open,base,id,width,height});
}finally{await browser.close();}
