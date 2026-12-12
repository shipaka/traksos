import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({ticket:issueSandboxTicket('service',process.env.SANDBOX_SHARED_SECRET)})});
assert.ok(auth.ok);const {token}=await auth.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const audience of ['performer','privacy']){
 const legal=await fetch(base+'/api/offers/current/'+audience,{headers}).then(r=>r.json());
 if(legal?.id)assert.ok((await fetch(base+'/api/offers/'+legal.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const stored=await fetch(base+'/api/base',{headers}).then(r=>r.json());assert.ok(stored.center?.id);
const id=n=>'e6130000-0000-4000-8000-'+String(n).padStart(12,'0');
const row=(number,status,model)=>({id:id(number),number,status,statusName:'Учебный этап',createdAt:'2026-12-11T09:00:00Z',whenDay:'2026-12-12',whenTime:'12:00',vehicle:{brand:'Scania',model,year:2022},client:{name:'Учебный клиент'},needName:'Электрика',arrival:'self'});
const repair=row(6006,'in_work','Ремонт А'),selected={...row(6007,'waiting_part','Ремонт Б'),statusName:'Ждём запчасть'};
const disputed=row(6008,'disputed','Спор В'),incoming={...row(6005,'new','Входящая'),statusName:'Новый запрос',vehicle:{brand:'DAF',model:'XF105',year:2015}};
const unknownPhoto={...row(6010,'new','Модель без фото'),statusName:'Новый запрос'};
const expected={...row(6009,'expected','Приезд'),statusName:'Ожидается',acceptTime:'17:45'};
const unknownTime={...row(6011,'expected','Без времени'),statusName:'Ожидается',whenDay:'2026-12-13',acceptTime:'25:99'};
const full={...row(6012,'in_work','Учебная машина'),notes:[{at:'2026-12-11T09:00:00Z',text:'Исходная заметка'}],
 history:[],works:['Электрика'],notesPublic:false};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const until=async(fn)=>{for(let i=0;i<150&&!fn();i++)await new Promise(r=>setTimeout(r,50));assert.ok(fn(),'expected fixture transition');};
try{for(const [w,h] of [[320,568],[390,844],[568,320],[900,700],[1024,768],[1280,800],[1440,900]]){
 const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block',
  ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
 const sockets=[],errs=[],writes=[];let fullRead=0,fullStatus='in_work',failFull=false,holdFull=false,releaseFull;let availability=false,moved=false,arrivalMoved=false,arrivalMissing=false,held=null,readCount=0,detailFail=false,detailCount=0;
 await c.addInitScript(token=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');},token);
 await c.routeWebSocket('**/ws?*',ws=>sockets.push(ws));
 await c.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url());if(url.origin!==base)return r.abort();
  if(req.method()==='POST'&&url.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(url.pathname==='/api/base/availability'&&req.method()==='PUT'){
   availability=req.postDataJSON().paused;writes.push(availability);return r.fulfill({json:{paused:availability}});
  }
  if(req.method()!=='GET'){writes.push(url.pathname);return r.abort();}
  if(url.pathname==='/api/base/availability'){
   if(held){const gate=held;held=null;await new Promise(resolve=>gate.release=resolve);}
   return r.fulfill({json:{paused:availability,verification:'approved',hours:'08:00–20:00'}});
  }
  const second=moved?{...selected,status:'ready'}:selected;
  if(url.pathname==='/api/base'){readCount++;return r.fulfill({json:{...stored,groups:{requests:arrivalMoved?[unknownPhoto]:[incoming,unknownPhoto],expected:arrivalMoved&&!arrivalMissing?[expected,unknownTime,{...incoming,status:'expected',statusName:'Ожидается',acceptTime:'16:45'}]:[expected,unknownTime],repair:moved?[repair]:[repair,second],ready:moved?[second,disputed]:[disputed],done:[]}}});}
  if(url.pathname==='/api/bookings/'+full.id){
   fullRead++;
   if(holdFull)await new Promise(resolve=>{releaseFull=resolve;});
   return failFull?r.fulfill({status:503,json:{error:'Учебный 503 карточки'}}):r.fulfill({json:{...full,status:fullStatus}});
  }
  if(url.pathname.startsWith('/api/bookings/')){
   const record=[repair,second,disputed,incoming,unknownPhoto,expected,unknownTime].find(b=>'/api/bookings/'+b.id===url.pathname);
   if(record){detailCount++;return detailFail? r.fulfill({status:503,json:{error:'Учебная ошибка чтения'}}):r.fulfill({json:record});}
  }
  return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errs.push(e.message));await p.goto(base+'/#/base');
 const status=(st)=>p.getByRole('button',{name:new RegExp('Статус · '+st)});
 const homeLink=p.locator('a[href="#/base/me"]').filter({hasText:'Настройки графика и приёма'}).first();
 await status('Приём разрешён').click();
 await p.getByRole('button',{name:'Приостановить приём',exact:true}).press('Enter');
 await p.getByText('Приём приостановлен. Статус подтверждён сервером.',{exact:true}).waitFor();
 assert.ok(await status('Приём приостановлен').evaluate(e=>e===document.activeElement));
 await status('Приём приостановлен').click();const gate={release:null};held=gate;
 await p.getByRole('button',{name:'Разрешить новые записи',exact:true}).press('Enter');
 await until(()=>typeof gate.release==='function');await homeLink.focus();gate.release();
 await p.getByText('Приём разрешён. Статус подтверждён сервером.',{exact:true}).waitFor();
 assert.ok(await homeLink.evaluate(e=>e===document.activeElement),'background confirmation must not steal focus');
 if(w>=900){
  // QA24H-02-21: only a confirmed valid acceptance time is shown as a time.
  const arrival=p.getByRole('link',{name:/Scania Приезд/}).first();
  await arrival.getByText('Электрика · 12 декабря · 17:45',{exact:true}).waitFor();
  assert.equal(await arrival.getAttribute('href'),'#/base/car/'+expected.id);
  const noTime=p.getByRole('link',{name:/Scania Без времени/}).first();
  await noTime.getByText('Электрика · 13 декабря · Время уточняется',{exact:true}).waitFor();
  assert.doesNotMatch(await noTime.innerText(),/25:99|12:00/);
  await p.getByRole('button',{name:/Scania Ремонт Б/}).first().click();
  await p.getByRole('heading',{name:/Ремонт №6007/}).waitFor();
  // QA24H-02-22/23: part wait remains inside the repair stage, and each action is honest.
  const preview=p.locator('.approved-pc-service-case');
  const stages=preview.locator('.approved-pc-stage-steps');
  await stages.locator('[aria-current="step"]').filter({hasText:'Ждём запчасть'}).waitFor();
  assert.equal(await stages.locator('.done').count(),4);
  assert.equal(await stages.locator('.current').count(),1);
  const actions=preview.locator('.approved-pc-case-actions');
  assert.equal(await actions.getByRole('link').count(),1);
  assert.equal(await actions.getByRole('link',{name:'Открыть карточку ремонта',exact:true}).getAttribute('href'),'#/base/car/'+selected.id);

  const queueTabs=p.getByRole('tablist',{name:'Очереди СТО'});
  assert.equal(await queueTabs.locator('[tabindex="0"]').count(),1);
  const caseTabs=preview.getByRole('tablist',{name:'Разделы выбранного ремонта'});
  assert.equal(await caseTabs.locator('[tabindex="0"]').count(),1);
  const workTab=caseTabs.getByRole('tab',{name:'Работа',exact:true});
  await workTab.press('ArrowRight');await caseTabs.getByRole('tab',{name:'Клиент и ТС',exact:true}).press('ArrowRight');
  const bill=caseTabs.getByRole('tab',{name:'Смета',exact:true});
  assert.equal(await bill.getAttribute('aria-selected'),'true');
  assert.ok(await bill.evaluate(e=>e===document.activeElement));
  detailFail=true;const lastDetail=detailCount;await sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:selected.id}));
  await until(()=>detailCount>lastDetail);
  const retryDetail=preview.getByRole('button',{name:'Повторить чтение',exact:true});
  await retryDetail.waitFor();assert.match(await preview.innerText(),/краткий снимок ремонта/);
  assert.equal(await bill.getAttribute('aria-selected'),'true');
  detailFail=false;await retryDetail.press('Enter');await retryDetail.waitFor({state:'hidden'});
  assert.equal(await bill.getAttribute('aria-selected'),'true');
  await bill.press('Home');assert.ok(await workTab.evaluate(e=>e===document.activeElement));
  console.log('PASS exact STO detail 503 and keyboard tabs',w,h);
  const repairTab=p.getByRole('tab',{name:/^В ремонте/}).first();
  await repairTab.focus();
  const prior=readCount;moved=true;await until(()=>sockets.length>0);
  await sockets.at(-1).send(JSON.stringify({type:'booking'}));await until(()=>readCount>prior);
  await p.getByText('Выбранная запись №6007 теперь в разделе «Выдача и расчёт».',{exact:true}).waitFor();
  assert.equal(await p.getByRole('heading',{name:/Ремонт №6006/}).count(),0);
  assert.equal(await p.getByRole('link',{name:/Открыть выбранную запись/}).getAttribute('href'),'#/base/car/'+selected.id);
  // QA24H-107-02: a background move never steals focus; an explicit move does.
  assert.ok(await repairTab.evaluate(e=>e===document.activeElement));
  const jump=p.getByRole('button',{name:'Перейти в раздел «Выдача и расчёт»',exact:true});
  await jump.focus();await jump.press('Enter');
  const newHeading=p.getByRole('heading',{name:/Ремонт №6007/});
  await newHeading.waitFor();
  assert.ok(await newHeading.evaluate(e=>{
   const b=e.getBoundingClientRect(),s=getComputedStyle(e);
   return e===document.activeElement&&e.matches(':focus-visible')&&s.outlineStyle!=='none'&&b.top>=0&&b.bottom<=innerHeight;
  }),'keyboard jump focuses the visible exact case heading');
  await p.keyboard.press('Tab');
  assert.ok(await preview.getByRole('tab',{name:'Работа',exact:true}).evaluate(e=>e===document.activeElement),'Tab continues in the case');
  const filter=p.getByRole('group',{name:'Состояние выдачи и расчёта'});
  assert.equal(await filter.getByRole('button',{name:'Все · 2',exact:true}).getAttribute('aria-pressed'),'true');
  await filter.getByRole('button',{name:'Ждёт расчёта · 0',exact:true}).click();
  await p.getByText('В выбранном состоянии выдачи заявок нет.',{exact:true}).waitFor();
  await p.getByRole('button',{name:'Показать все заявки выдачи и расчёта',exact:true}).first().click();
  assert.equal(await filter.getByRole('button',{name:'Все · 2',exact:true}).getAttribute('aria-pressed'),'true');
 }
 await p.getByRole(w>=900?'tab':'button',{name:/^Входящие/}).first().click();
 await p.getByText(/^Новый запрос · №6005 · поступил/).waitFor();
 if(w>=900){
  // QA24H-100-01: no broken normal words with a real photo or with the fallback.
  const normal=p.getByRole('button',{name:/DAF XF105 2015/}).first();
  const fallback=p.getByRole('button',{name:/Модель без фото/}).first();
  await normal.locator('img').waitFor();
  await fallback.locator('.trak-vehicle-no-photo-thumb').waitFor();
  for(const row of [normal,fallback]){
   const fit=await row.evaluate(el=>{
    const box=el.getBoundingClientRect(),copy=el.querySelector('.approved-pc-row-copy'),badge=el.querySelector('em');
    const lines=n=>{const r=document.createRange();r.selectNodeContents(n);return [...r.getClientRects()];};
    const work=lines(copy.querySelector('small')),title=lines(copy.querySelector('strong'));
    const status=badge.getBoundingClientRect();
    return {work:work.length,title:title.length,inBounds:[...work,...title,status].every(r=>r.left>=box.left&&r.right<=box.right+.5),badge:badge.textContent};
   });
   assert.equal(fit.work,1,'ordinary work label fits on one line');
   if(row===normal)assert.ok(fit.title<=2,'normal vehicle name uses at most two lines');
   assert.ok(fit.inBounds,'row title, work and status stay visible');
   assert.equal(fit.badge,'Новый запрос');
  }
  await fallback.press('Enter');
  await p.getByText(/^Новый запрос · №6010 · поступил/).waitFor();
  await normal.press('Enter');
  await p.getByText(/^Новый запрос · №6005 · поступил/).waitFor();
  // QA24H-107-01: expected is a visible bucket, not a missing selection.
  const beforeArrival=readCount;
  arrivalMoved=true;
  await sockets.at(-1).send(JSON.stringify({type:'booking'}));await until(()=>readCount>beforeArrival);
  await p.getByText('Выбранная запись №6005 теперь в разделе «Ожидаем приезд».',{exact:true}).waitFor();
  const expectedCard=p.getByRole('link',{name:/DAF XF105 2015/}).filter({hasText:'16:45'});
  const exactLink=p.getByRole('link',{name:/Открыть выбранную запись/});
  assert.equal(await exactLink.getAttribute('href'),'#/base/car/'+incoming.id);
  assert.equal(await expectedCard.getAttribute('href'),await exactLink.getAttribute('href'));
  const minContrast=()=>exactLink.evaluate(el=>{
   const s=getComputedStyle(el);
   const rgb=value=>value.match(/[\d.]+/g).slice(0,3).map(Number);
   const brightness=Number(s.filter.match(/brightness\(([^)]+)\)/)?.[1]??1);
   const luminance=triplet=>triplet.map(value=>Math.min(255,value*brightness)/255)
    .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
    .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
   const stops=(s.backgroundImage.match(/rgb\([^)]*\)/g)??[]).map(x=>luminance(rgb(x)));
   if(stops.length!==2)return 0;
   const text=luminance(rgb(s.color));
   // The two orange stops are channel-wise ordered; neither nor their
   // intermediates may drop below the contrast of the darker stop.
   return (Math.min(...stops)+.05)/(text+.05);
  });
  assert.ok(await minContrast()>=4.5,'moved booking action has readable contrast');
  await exactLink.hover();
  assert.ok(await minContrast()>=4.5,'moved booking action keeps contrast on hover');
  await p.mouse.move(2,2);
  assert.equal(await p.getByRole('button',{name:/Перейти в раздел «Ожидаем приезд»/}).count(),0,'there is no invented tab');
  if(process.env.STO_QA_SHOTS&&[900,1440].includes(w)){
   await exactLink.scrollIntoViewIfNeeded();
   await p.screenshot({type:'jpeg',quality:22,path:process.env.STO_QA_SHOTS+'/sto-arrival-fixed-'+w+'.jpg'});
  }
  const beforeMissing=readCount;
  arrivalMissing=true;
  await sockets.at(-1).send(JSON.stringify({type:'booking'}));await until(()=>readCount>beforeMissing);
  await p.getByText('Выбранная запись больше не доступна в этой выдаче. Выберите другую явно.',{exact:true}).waitFor();
  assert.equal(await exactLink.count(),0,'the exact route is removed when the row is truly gone');
  assert.equal(await p.getByText(/^Новый запрос · №6010 · поступил/).count(),0,'do not select the neighboring record');
  if(process.env.STO_QA_SHOTS&&[900,1440].includes(w)){
   await p.screenshot({type:'jpeg',quality:38,path:process.env.STO_QA_SHOTS+'/sto-readable-'+w+'.jpg'});
  }
 }
 // QA24H-142-01: full repair card, not the queue preview. Only GET fixtures.
 await p.goto(base+'/#/base/car/'+full.id);
 const fullNote=p.getByPlaceholder('Дописать…');
 await fullNote.fill('Учебный черновик заметки');
 await fullNote.focus();await until(()=>sockets.length>0&&fullRead>0);
 const startFull=fullRead;
 await sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:incoming.id,status:'new'}));
 await p.waitForTimeout(300);
 assert.equal(fullRead,startFull,'Other booking events must not reload the open repair');
 assert.ok(await fullNote.evaluate(e=>document.activeElement===e),'Unrelated event must preserve keyboard focus');
 assert.equal(await fullNote.inputValue(),'Учебный черновик заметки');
 fullStatus='diagnostics';
 await sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:full.id,status:'diagnostics'}));
 const diag=p.getByRole('button',{name:'Диагностика',exact:true}).and(p.locator('[aria-pressed="true"]'));
 await diag.waitFor();
 assert.equal(await fullNote.inputValue(),'Учебный черновик заметки');
 const reconnectCount=sockets.length,detailBefore=fullRead;
 failFull=true;holdFull=true;
 try{
  await sockets.at(-1).close({code:1001,reason:'synthetic detail reconnect'});
  await until(()=>sockets.length>reconnectCount&&fullRead>detailBefore&&typeof releaseFull==='function');
  await p.getByRole('button',{name:'Машина готова — оформить работы',exact:true}).waitFor({state:'hidden'});
 }finally{holdFull=false;releaseFull?.();}
 const retryFull=p.getByRole('button',{name:'Повторить загрузку',exact:true});
 await retryFull.waitFor();
 assert.equal(await p.getByRole('button',{name:'Машина готова — оформить работы',exact:true}).count(),0);
 failFull=false;fullStatus='ready';
 await retryFull.press('Enter');
 await p.getByText('Выставить счёт',{exact:true}).first().waitFor();
 assert.equal(await diag.count(),0);
 assert.equal(await fullNote.inputValue(),'Учебный черновик заметки');
 console.log('PASS full STO repair: scope, reconnect, 503 gate and draft',w,h);
 assert.deepEqual(writes,[true,false]);assert.deepEqual(errs,[]);
 console.log('PASS exact STO selection, availability and booking number',w,h);
 }finally{await c.close();}
}}finally{await b.close();}
