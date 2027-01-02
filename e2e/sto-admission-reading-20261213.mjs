import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://sto-admission.invalid', rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const repair={id:'11111111-2222-4333-8444-000000007731',number:7731,status:'in_work',statusName:'В работе',needName:'Учебный текущий ремонт',whenDay:'2026-12-30',arrival:'self',vehicle:{brand:'Scania',model:'R440',year:2015},client:{name:'Учебный клиент'}};
const towBooking={...repair,id:'11111111-2222-4333-8444-000000007732',number:7732,status:'expected',statusName:'Ожидаем',needName:'Учебная связанная эвакуация',arrival:'tow',notes:[],history:[],arrivedAt:null};
const towPath='/api/bookings/'+towBooking.id;
const path='/api/base/availability', stock={center:{id:'qa-only',name:'Учебный ремонт',address:'Учебный адрес',hours:'08:00–20:00',verification:'approved',rating:null,accepts:[],reviews:0},groups:{requests:[],repair:[repair],ready:[],done:[],expected:[]}};
const hold=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const done=[],shots=process.env.QA_SHOTS;if(shots)await fs.mkdir(shots,{recursive:true});
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const sockets=[],reads=[],simulated=[],unexpected=[],errors=[];
 const metrics={width,height,reads,simulated,unexpected,errors};let mode='failure',ticket=hold(),held=null,entered=null,status=false,putMode='success',baseMode='stock',baseHeld=null,baseEntered=null;const baseReads=[],towReads=[],profileWrites=[];let towStatus='searching',towHeld=null,profileCenter=null;
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.token','fixture-sto');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   const fail=()=>r.fulfill({status:503,json:{error:'Временная учебная ошибка'}});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket'){if(ticket)await ticket.p;return ok({ticket:'fixture-only'});}
   if(q.method()==='PUT'&&a===path){status=q.postDataJSON().paused;simulated.push({status,putMode});return putMode==='lost'?fail():ok({paused:status});}
   if(q.method()==='PUT'&&a==='/api/base'&&['profile-new','profile-existing'].includes(baseMode)){
    const body=q.postDataJSON();profileWrites.push(body);
    profileCenter={...stock.center,inn:null,lat:null,lng:null,brands:[],staff:{},conditions:[],accepts:[],closed_days:[],paused:false,public_map_opt_in:false,...profileCenter,...body};
    baseMode='profile-existing';return ok({...stock,center:profileCenter});
   }
   if(q.method()!=='GET'){unexpected.push(a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id:'qa-sto',name:'Учебный участник',roles:['service'],performer:{id:'qa-sto',active:true,kind:'service',verification:'approved'}});
   if(a==='/api/base'){
    const current=baseMode;baseReads.push(current);
    if(current==='hold-onboarding'){const gate=baseHeld;baseEntered.go();await gate.p;return fail();}
    if(current==='onboarding'||current==='profile-new')return ok({center:null});
    if(current==='profile-existing')return ok({...stock,center:profileCenter});
    if(current==='tow-stock')return ok({...stock,groups:{...stock.groups,expected:[towBooking]}});
    return ok(stock);
   }
   if(a===towPath){
    const phase=towStatus;towReads.push(phase);
    if(towHeld)await towHeld.p;
    return ok({...towBooking,transport:{orderNumber:7733,status:phase,deliveryReported:phase==='awaiting_confirmation'}});
   }
   if(a==='/api/bookings/'+repair.id)return ok({...repair,comment:'Учебная карточка подтверждена'});
   if(a===path){
    const current=mode;reads.push(current);
    if(current==='hold'){const gate=held;entered.go();await gate.p;}
    if(current==='failure'||current==='socket-failure')return fail();
    if(current==='badflag')return ok({paused:'false',verification:'approved',hours:'08:00–20:00'});
    if(current==='missingfields')return ok({paused:false,verification:'approved'});
    return ok({paused:status,verification:current==='pending'?'pending':'approved',hours:'08:00–20:00'});
   }
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const control=p.locator('[aria-label="Доступность СТО для новых записей"]');
  const retry=control.getByRole('button',{name:'Повторить',exact:true});
  const btn=n=>control.getByRole('button',{name:new RegExp('Статус · '+n)});
  // Same actual repair, not another queue row or an optimistic admission status.
  const assertCurrentRepair=async()=>{
   if(width>=900){
    const card=p.locator('.approved-pc-service-case');
    await card.getByRole('heading',{name:'Ремонт №7731 · В работе',exact:true}).waitFor();
    await card.getByText('Учебная карточка подтверждена',{exact:false}).waitFor();
    assert.equal(await card.locator('[aria-current="step"]').innerText(),'В работе');
    const open=card.getByRole('link',{name:'Открыть карточку ремонта',exact:true});await open.waitFor();
    assert.equal(await open.getAttribute('href'),'#/base/car/'+repair.id);
   }else{
    const card=p.locator('[aria-label="Текущий ремонт или ближайшая запись"]');
    await card.getByText('Текущий ремонт',{exact:true}).waitFor();
    await card.getByText(repair.needName,{exact:true}).waitFor();
    assert.equal(await card.locator('.and20-state').innerText(),'В работе');
    const open=card.getByRole('link',{name:'Открыть заказ',exact:true});await open.waitFor();
    assert.equal(await open.getAttribute('href'),'#/base/car/'+repair.id);
   }
  };
  const shot=async label=>{if(shots&&[320,568,1440].includes(width)){await control.scrollIntoViewIfNeeded();await p.screenshot({path:shots+'/'+width+'-'+label+'.png'});}};
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,120),href:e?.getAttribute('href')};});
  const tick=async fn=>{for(let i=0;i<100&&!fn();i++)await p.waitForTimeout(20);};
  async function reloadWith(m){
   mode=m;const r=p.waitForResponse(resp=>new URL(resp.url()).pathname===path);
   await p.reload();await r;await control.waitFor();
  }
  await p.goto(base+'/#/base');await retry.waitFor();metrics.startFocus=await focus();
  mode='hold';held=hold();entered=hold();
  await retry.press('Enter');await Promise.race([entered.p,p.waitForTimeout(5000).then(()=>{throw Error('manual read did not enter');})]);mode='socket-failure';ticket.go();ticket=null;
  await tick(()=>sockets.length>0);await p.waitForTimeout(160);
  assert.equal(sockets.length,1);assert.deepEqual(reads,['failure','hold']);
  held.go();held=null;await btn('Приём разрешён').waitFor();
  assert.equal(await btn('Приём разрешён').evaluate(e=>e===document.activeElement),true);
  assert.equal(await control.getByRole('alert').count(),0);
  await shot('recovered');
  // A true disconnect still refreshes; a failed refresh can be retried by keyboard.
  mode='failure';await sockets.at(-1).close({code:1012,reason:'Синтетическое переподключение'});await retry.waitFor();
  assert.equal(sockets.length,2);
  assert.equal(await retry.evaluate(e=>e.getBoundingClientRect().height>=44),true);
  await retry.press('Enter');await retry.waitFor();
  assert.equal(await retry.evaluate(e=>e===document.activeElement),true);
  const settings=control.getByRole('link',{name:/Настройки графика/});
  mode='hold';held=hold();entered=hold();await retry.press('Enter');await entered.p;
  await settings.focus();held.go();held=null;await btn('Приём разрешён').waitFor();
  assert.equal(await settings.evaluate(e=>e===document.activeElement),true);

  await reloadWith('badflag');await retry.waitFor();
  assert.equal(await btn('Уточняется').isDisabled(),true);
  assert.equal(await control.getByRole('alert').count(),1);
  await shot('incomplete');
  mode='missingfields';await retry.press('Enter');await control.getByText(/^Часы работы: не указаны/).waitFor();
  assert.equal(await btn('Приём разрешён').evaluate(e=>e===document.activeElement),true);
  await reloadWith('pending');await btn('Недоступен до проверки').waitFor();
  assert.equal(await btn('Приём разрешён').count(),0);

  mode='good';await reloadWith('good');await btn('Приём разрешён').waitFor();await assertCurrentRepair();await btn('Приём разрешён').press('Enter');
  putMode='lost';const pause=control.getByRole('button',{name:'Приостановить приём',exact:true});await pause.press('Enter');
  await control.getByText('Приём приостановлен. Статус подтверждён сервером.',{exact:true}).waitFor();
  assert.equal(await control.getByRole('alert').count(),0);
  assert.equal(await btn('Приём приостановлен').evaluate(e=>e===document.activeElement),true);
  assert.equal(await pause.count(),0);assert.equal(simulated.length,1);
  await assertCurrentRepair();
  await shot('lost-but-read-confirmed');

  // Receipt and readback fail; only a retry GET is offered, without duplicate PUT.
  await btn('Приём приостановлен').press('Enter');mode='failure';
  await control.getByRole('button',{name:'Разрешить новые записи',exact:true}).press('Enter');
  const unknown=control.getByText('Изменение не подтверждено: не удалось проверить статус.',{exact:true});
  await unknown.waitFor();assert.equal(simulated.length,2);
  assert.equal(await retry.evaluate(e=>e===document.activeElement),true);
  assert.equal(await control.getByRole('alert').count(),1);
  mode='good';await retry.press('Enter');
  await control.getByText('Приём разрешён. Статус подтверждён сервером.',{exact:true}).waitFor();
  assert.equal(await control.getByRole('alert').count(),0);
  assert.equal(simulated.length,2);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  await assertCurrentRepair();
  assert.deepEqual(simulated.map(x=>x.status),[true,false]);
  console.log('PASS station admission recovery reconciliation accessibility',width,height);
  console.log('PASS station admission preserves same confirmed active repair',width,height);
  // A station not yet connected must also mark retained status as unconfirmed.
  baseMode='onboarding';await p.goto(base+'/#/base/inbox');
  const onboarding=p.getByRole('heading',{name:'Подключите рембазу',exact:true});
  await onboarding.waitFor();
  const priorBaseReads=baseReads.length,priorWrites=simulated.length;
  baseMode='hold-onboarding';baseHeld=hold();baseEntered=hold();
  sockets.at(-1).send(JSON.stringify({type:'booking'}));await Promise.race([baseEntered.p,p.waitForTimeout(5000).then(()=>{throw Error('onboarding refresh did not enter');})]);
  const uncertain=p.getByRole('heading',{name:'Подключение рембазы уточняется',exact:true});
  await uncertain.waitFor();
  await p.getByText('Проверяем подключение рембазы… Пока показан результат последней успешной проверки.',{exact:true}).waitFor();
  assert.equal(await onboarding.count(),0);
  baseHeld.go();baseHeld=null;
  await p.getByText('Не удалось проверить подключение рембазы. Пока показан результат последней успешной проверки.',{exact:true}).waitFor();
  const queueRetry=p.getByRole('button',{name:'Повторить проверку подключения',exact:true});
  await queueRetry.waitFor();baseMode='stock';await queueRetry.press('Enter');
  await p.getByRole('heading',{name:'Рембаза «Учебный ремонт»',exact:true}).waitFor();
  assert.equal(await uncertain.count(),0);
  assert.deepEqual(baseReads.slice(priorBaseReads),['hold-onboarding','stock']);
  assert.equal(simulated.length,priorWrites);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS station onboarding refresh uncertainty and confirmed retry',width,height);
  // Open the existing expected booking from the normal STO queue.
  baseMode='tow-stock';
  const baseRefresh=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/base'&&r.request().method()==='GET');
  sockets.at(-1).send(JSON.stringify({type:'booking'}));assert.equal((await baseRefresh).status(),200);
  await p.getByRole('button',{name:'Записи · 1',exact:true}).click();
  const linked=p.locator('#sto-expected-'+towBooking.id);
  await linked.waitFor();assert.equal(await linked.getAttribute('href'),'#/base/car/'+towBooking.id+'?returnExpected=1');
  const getTow=()=>p.waitForResponse(r=>new URL(r.url()).pathname===towPath&&r.request().method()==='GET');
  const arrival=p.getByRole('button',{name:'Машина приехала',exact:true});
  const noDelivery=p.getByText('Доставка эвакуатором пока не подтверждена. Запись есть, но машину нельзя отмечать прибывшей.',{exact:true});
  const delivery=p.getByText('Эвакуатор сообщил о доставке. Отметьте приезд только после фактического приёма грузовика.',{exact:true});
  const phaseSocket=sockets.at(-1),socketCount=sockets.length;
  for(const phase of ['searching','accepted','en_route','awaiting_confirmation']){
   towStatus=phase;const reading=getTow();
   if(phase==='searching')await linked.click();
   else{
    towHeld=hold();
    const requested=p.waitForRequest(r=>new URL(r.url()).pathname===towPath&&r.method()==='GET');
    phaseSocket.send(JSON.stringify({type:'booking',bookingId:towBooking.id}));
    await requested;await arrival.waitFor({state:'hidden'});
    towHeld.go();towHeld=null;
   }
   const confirmed=await reading;assert.equal(confirmed.status(),200);
   const payload=await confirmed.json();assert.equal(payload.id,towBooking.id);assert.equal(payload.transport.status,phase);
   await p.getByText('Связанная эвакуация №7733',{exact:true}).waitFor();
   await arrival.waitFor();
   if(phase==='awaiting_confirmation'){await delivery.waitFor();assert.equal(await arrival.isDisabled(),false);assert.equal(await noDelivery.count(),0);}
   else{await noDelivery.waitFor();assert.equal(await arrival.isDisabled(),true);assert.equal(await delivery.count(),0);}
   assert.equal(await p.getByText(/Эвакуатор ещё в пути/).count(),0);
  }
  assert.equal(sockets.length,socketCount);
  assert.deepEqual(towReads,['searching','accepted','en_route','awaiting_confirmation']);
  assert.deepEqual(simulated.map(x=>x.status),[true,false]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS linked tow delivery report distinct from physical arrival',width,height);
  // Ordinary station profile route; writes are intercepted and never forwarded.
  baseMode='profile-new';profileCenter=null;await p.goto(base+'/#/base/me');
  const parking=p.getByRole('button',{name:'Стоянка для фуры',exact:true});
  await parking.waitFor();assert.equal(await parking.getAttribute('aria-pressed'),'false');
  await p.getByText('Отметьте только то, что есть на вашей СТО. Отметка о стоянке не подтверждает охрану или наличие свободного места.',{exact:true}).waitFor();
  await parking.click();assert.equal(await parking.getAttribute('aria-pressed'),'true');
  await parking.click();assert.equal(await parking.getAttribute('aria-pressed'),'false');
  await p.getByRole('textbox',{name:'Название',exact:true}).fill('Учебная новая СТО');
  await p.getByRole('textbox',{name:'Фактический адрес въезда на СТО',exact:true}).fill('Учебный адрес въезда');
  await p.getByRole('button',{name:'Сохранить и пройти проверку',exact:true}).click();
  await p.waitForURL(u=>u.hash==='#/base');
  assert.equal(profileWrites.length,1);assert.deepEqual(profileWrites[0].conditions,[]);
  // Existing declared parking stays selected; unrelated edits omit conditions.
  profileCenter={...profileCenter,conditions:['parking'],name:'Учебная существующая СТО'};
  await p.goto(base+'/#/base/me');await parking.waitFor();
  assert.equal(await parking.getAttribute('aria-pressed'),'true');
  await p.getByRole('textbox',{name:'Название',exact:true}).fill('Учебная СТО · другое название');
  await p.getByRole('button',{name:'Сохранить',exact:true}).click();
  await p.waitForURL(u=>u.hash==='#/base');
  assert.equal(profileWrites.length,2);assert.equal(Object.hasOwn(profileWrites[1],'conditions'),false);
  assert.deepEqual(profileCenter.conditions,['parking']);
  assert.deepEqual(simulated.map(x=>x.status),[true,false]);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS station parking starts unselected, existing claim preserved',width,height);
  metrics.finished=true;
 }catch(e){metrics.error=String(e);metrics.body=(await p.locator('body').innerText()).slice(0,1900);}
 finally{ticket?.go();held?.go();baseHeld?.go();towHeld?.go();await c.close();}
 if(metrics.error)console.error(JSON.stringify(metrics));done.push(metrics);
}
await browser.close();
assert.equal(done.filter(x=>x.finished).length,4);

