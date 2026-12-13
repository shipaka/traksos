import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.PUBLIC_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const auth=async()=>{
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(r.status,200);return (await r.json()).token;
};
const [token,second]=await Promise.all([auth(),auth()]);
const headers=t=>({authorization:'Bearer '+t,'content-type':'application/json'});
for(const a of ['client','privacy']){
 const offer=await fetch(base+'/api/offers/current/'+a,{headers:headers(token)}).then(r=>r.json());
 if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers:headers(token),body:'{}'})).ok);
}
const car=(await fetch(base+'/api/vehicles',{headers:headers(token)}).then(r=>r.json()))[0];
assert.ok(car?.id,'real isolated owner garage');
const time='2026-12-10T09:00:00.000Z';
const ok=async (r)=>{assert.ok(r.ok,'fixture HTTP '+r.status);return r.json();};
const record={id:'d4500000-0000-4000-8000-000000000002',kind:'diagnostic',at:time,title:'Учебная Mini диагностика',subtitle:null};
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  p.setDefaultTimeout(9000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);
  const historyCalls=[];
  let nextHistoryFailure=0;
  await p.route('**/api/vehicles/'+car.id+'/history?*',route=>{
   const page=Number(new URL(route.request().url()).searchParams.get('page'));historyCalls.push(page);
   if(nextHistoryFailure){
    const status=nextHistoryFailure;nextHistoryFailure=0;
    return route.fulfill({status,json:{error:'controlled history failure'}});
   }
   return route.fulfill({json:{page,nextPage:page===1?2:null,diagnostics:[record],
    items:[{id:'d4500000-0000-4000-8000-00000000000'+(page+2),number:page,kind:'order',service:'consult',status:'completed',description:'Учебный ремонт '+page,created_at:page===1?time:'2026-12-01T09:00:00.000Z',amount:150000}],
    summary:{isPage:true,total:1,spent:150000}}});
  });
  await p.goto(base+'/#/garage/'+car.id);
  const mini=p.locator('details[aria-label="Диагностики этой машины"]');
  await mini.locator('summary').waitFor();
  assert.match(await mini.locator('summary').innerText(),/показано 1/);
  await mini.locator('summary').press('Enter');
  const link=mini.getByRole('link',{name:'История диагностик',exact:true});await link.waitFor();
  assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  await p.getByRole('button',{name:'Далее',exact:true}).press('Enter');
  await p.getByText('Было: Учебный ремонт 2',{exact:true}).waitFor();
  const details=mini.locator('summary');
  await details.waitFor();
  assert.match(await details.innerText(),/показано 1/);
  await link.waitFor();
  assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  assert.equal(await p.getByText('Было: Учебный ремонт 1',{exact:true}).count(),0);
  assert.deepEqual(historyCalls.slice(-2),[1,2]);
  if(out)await p.screenshot({path:out+'/garage-mini-'+width+'.png'});
  // Fast route change before the details element emits its queued toggle.
  // Keep the real keyboard path above and exercise this event ordering too.
  if(width===1440){
   await p.getByRole('button',{name:'Назад',exact:true}).press('Enter');
   await p.getByText('Было: Учебный ремонт 1',{exact:true}).waitFor();
   await mini.locator('summary').press('Enter');
   await link.waitFor({state:'hidden'});
   await p.getByRole('button',{name:'Далее',exact:true}).evaluate(nextButton=>{
    const summary=document.querySelector('details[aria-label="Диагностики этой машины"] > summary');
    if(!(summary instanceof HTMLElement))throw Error('diagnostics control missing');
    summary.click();
    nextButton.click();
   });
   await p.getByText('Было: Учебный ремонт 2',{exact:true}).waitFor();
   await link.waitFor();
   assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  }

  const historyTitle=p.getByRole('button',{name:/История · на странице обращений 1/});
  assert.match(await historyTitle.innerText(),/Самое свежее на этой странице: 1 дек\./);
  assert.equal(await p.getByText(/Последнее обращение:/).count(),0);
  nextHistoryFailure=503;
  await p.getByRole('button',{name:'Назад',exact:true}).press('Enter');
  const retry=p.getByRole('button',{name:'Повторить загрузку истории',exact:true});
  await retry.waitFor();assert.equal(await retry.evaluate(el=>el===document.activeElement),true);
  await link.waitFor();assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  await mini.getByText(/по последней успешной загрузке/).waitFor();
  if(out)await p.screenshot({path:out+'/garage-mini-repairs-503-'+width+'.png'});
  await retry.press('Enter');
  await p.getByText('Было: Учебный ремонт 1',{exact:true}).waitFor();
  assert.equal(await historyTitle.evaluate(el=>el===document.activeElement),true);
  await link.waitFor();assert.equal(await mini.getByText(/по последней успешной загрузке/).count(),0);
  assert.deepEqual(historyCalls.slice(-2),[1,1]);
  // An actual read denial must never leave a private snapshot visible.
  nextHistoryFailure=403;
  await p.getByRole('button',{name:'Далее',exact:true}).press('Enter');
  await retry.waitFor();assert.equal(await link.isVisible(),false);
  assert.equal(await p.getByText(record.title,{exact:true}).count(),0);

  // GAR33-03/06/11/18. These are read-only card fixtures; confirming an
  // archive is deliberately not attempted in this browser scenario.
  const archivedId='44110000-0000-4000-8000-000000000033';
  const activeId='44110000-0000-4000-8000-000000000034';
  const unknownId='44110000-0000-4000-8000-000000000035';
  const archiveRow={id:archivedId,brand:'Архивный учебный прицеп',model:'A',plate:'ФИКС A',year:2021,
   archived_at:time,revision:2,truck_id:null,truck_label:null};
  const activeRow={...archiveRow,id:activeId,brand:'Активный учебный прицеп',plate:'ФИКС Б',archived_at:null,
   revision:1,truck_id:car.id,truck_label:'DAF XF · УЧЕБНЫЙ'};
  let failTrailers=true,attemptedArchives=0;
  await p.route('**/api/me/mini-trailers',r=>r.request().method()==='GET'
   ?r.fulfill(failTrailers?{status:503,json:{error:'fixture'}}:{json:{items:[activeRow,archiveRow]}}):r.abort());
  await p.route('**/api/me/mini-trailers/*/timeline',r=>r.fulfill({json:{items:[]}}));
  await p.route('**/api/me/mini-trailers/*/archive',r=>{attemptedArchives++;return r.abort();});
  const trailers=p.locator('#garage-trailers-section');
  const absent=trailers.getByText('Прицеп по ссылке не найден в доступном списке.',{exact:true});
  await p.goto(base+'/#/');
  await p.goto(base+'/#/garage/trailer-'+unknownId);
  await trailers.getByText(/Не удалось загрузить список прицепов/).waitFor();
  assert.equal(await absent.count(),0,'network failure is not a missing card');
  failTrailers=false;await trailers.getByRole('button',{name:'Обновить',exact:true}).click();
  await absent.waitFor();
  const back=trailers.getByRole('link',{name:'К списку в гараже',exact:true});
  await back.click();await p.waitForURL('**/#/garage');await absent.waitFor({state:'detached'});
  assert.equal(await trailers.locator('#garage-trailer-'+archivedId).count(),0);
  await p.goto(base+'/#/garage/trailer-'+archivedId);
  const old=trailers.locator('#garage-trailer-'+archivedId);
  const copied=old.getByText(/Архивная карточка открыта по прямой ссылке/);
  await copied.waitFor();
  const filter=trailers.getByRole('checkbox',{name:'Показать архив'});
  assert.equal(await filter.isChecked(),false);
  await filter.check();await copied.waitFor({state:'detached'});
  await filter.uncheck();await copied.waitFor();
  if(out)await p.screenshot({path:out+'/trailer-direct-archive-'+width+'.png'});
  const selected=trailers.locator('#garage-trailer-'+activeId);
  const archive=selected.getByRole('button',{name:'В архив',exact:true});
  const checkPrompt=new Promise(resolve=>p.once('dialog',async dialog=>{
   const text=dialog.message();
   await dialog.dismiss();
   resolve(text);
  }));
  await archive.press('Enter');
  const prompt=await checkPrompt;
  assert.match(prompt,/Сцепка с тягачом «DAF XF · УЧЕБНЫЙ» будет завершена/);
  assert.match(prompt,/История сохранится/);
  assert.equal(attemptedArchives,0,'cancel never sends archive');
  const form=trailers.locator('form');
  const year=form.getByRole('textbox',{name:'Год',exact:true});
  const commit=form.getByRole('button',{name:'Сохранить',exact:true});
  await form.getByRole('textbox',{name:'Марка',exact:true}).fill('Учебный');
  await year.fill('1959');assert.equal(await year.getAttribute('aria-invalid'),'true');
  assert.match(await year.evaluate(el=>document.getElementById(el.getAttribute('aria-describedby'))?.textContent),/1960 до 2100/);
  assert.equal(await commit.isDisabled(),true);
  for(const sample of ['1960','2100','']){
   await year.fill(sample);assert.equal(await commit.isEnabled(),true);
  }
  await year.fill('2101');assert.equal(await commit.isDisabled(),true);
  console.log('PASS trailer missing/archived route, coupling warning and year',width,height);

  const setOther=async value=>{
   const current=await ok(await fetch(base+'/api/me',{headers:headers(second)}));
   return ok(await fetch(base+'/api/me',{method:'PATCH',headers:headers(second),
    body:JSON.stringify({edoOperator:value,expectedEdo:{edoOperator:current.edo_operator??null}})}));
  };
  await setOther('Первичный учебный оператор');
  let patches=0;
  p.on('request',r=>{if(r.method()==='PATCH'&&new URL(r.url()).pathname==='/api/me')patches++;});
  await p.goto(base+'/#/fleet');
  const summary=p.getByText('Документы и ЭДО',{exact:false}).filter({hasText:'Документы и ЭДО'}).first();
  await summary.click();
  const field=p.getByPlaceholder('СБИС, Диадок…',{exact:true});
  await field.fill('Мой учебный черновик');
  await setOther('Актуальный учебный оператор');
  const save=p.getByRole('button',{name:'Сохранить ЭДО',exact:true});
  await save.press('Enter');
  await p.getByText(/Сохранение не подтверждено/).waitFor();
  assert.equal(patches,1);
  const check=p.getByRole('button',{name:'Проверить реквизиты ЭДО',exact:true});
  await check.press('Enter');
  const status=p.getByRole('status').filter({hasText:'Проверено на сервере'});
  await status.waitFor();
  assert.equal(await status.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Мой учебный черновик');
  const actions=p.getByRole('group',{name:'Выбор после сверки ЭДО',exact:true});
  await actions.getByRole('button',{name:'Оставить черновик',exact:true}).press('Enter');
  await p.getByRole('status').filter({hasText:'Черновик оставлен'}).waitFor();
  assert.equal(await field.inputValue(),'Мой учебный черновик');
  assert.equal(patches,1,'keep does not send another PATCH');
  await check.press('Enter');
  const discard=actions.getByRole('button',{name:'Использовать данные сервера',exact:true});
  await discard.waitFor();
  if(out)await p.screenshot({path:out+'/edo-compare-'+width+'.png'});
  await discard.press('Enter');
  const receipt=p.getByRole('status').filter({hasText:'Сервер не изменён'});
  await receipt.waitFor();
  assert.equal(await receipt.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Актуальный учебный оператор');
  assert.equal(patches,1,'discard does not send another PATCH');
  // Clean reads update the fields and never instruct a nonexistent comparison.
  await setOther('Новый текущий оператор без черновика');
  await check.press('Enter');
  const clean=p.getByRole('status').filter({hasText:'В форме актуальные реквизиты.'});
  await clean.waitFor();
  assert.equal(await clean.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Новый текущий оператор без черновика');
  assert.equal(await actions.count(),0);
  assert.equal(patches,1,'clean check remains read-only');
  if(out)await p.screenshot({path:out+'/edo-clean-'+width+'.png'});

  // QA24H-106-01/02: a delayed reread must not take an unrelated keyboard
  // target, and the full valid server ID must wrap inside the review card.
  const realProfile=await ok(await fetch(base+'/api/me',{headers:headers(token)}));
  const longId='A7'.repeat(50);
  const pdfCheck=p.getByRole('button',{name:'Проверить настройку PDF',exact:true});
  let resolveRead=null,holdEdo=false,edoResponse=200;
  await p.evaluate(()=>{
   const original=Element.prototype.scrollIntoView;
   window.__edoForcedScrolls=0;
   Element.prototype.scrollIntoView=function(...args){
    if(this.matches('.fleet-edo-review-status'))window.__edoForcedScrolls++;
    return original.apply(this,args);
   };
  });
  await p.route('**/api/me',async r=>{
   if(r.request().method()!=='GET'||!holdEdo)return r.continue();
   holdEdo=false;
   const statusCode=edoResponse;
   await new Promise(resolve=>{resolveRead=resolve});
   return r.fulfill(statusCode===200
    ?{json:{...realProfile,edo_id:longId}}
    :{status:503,json:{error:'Учебная ошибка сверки'}});
  });
  for(const code of [200,503]){
   holdEdo=true;edoResponse=code;resolveRead=null;
   await check.press('Enter');
   await check.waitFor();
   for(let i=0;!resolveRead&&i<50;i++)await new Promise(r=>setTimeout(r,25));
   assert.equal(typeof resolveRead,'function');
   for(let i=0;i<45&&!await pdfCheck.evaluate(e=>e===document.activeElement);i++)await p.keyboard.press('Tab');
   assert.equal(await pdfCheck.evaluate(e=>e===document.activeElement),true);
   resolveRead();
   const text=code===200?'В форме актуальные реквизиты.':'Не удалось сверить ЭДО.';
   await p.getByRole('status').filter({hasText:text}).waitFor();
   await p.waitForFunction(el=>!el.disabled,await check.elementHandle());
   assert.equal(await pdfCheck.evaluate(e=>e===document.activeElement),true,'Delayed EDI result must not steal PDF focus');
   assert.equal(await p.evaluate(()=>window.__edoForcedScrolls),0,'Delayed status must not force scrolling');
  }
  const values=p.locator('.fleet-edo-server-values');
  assert.equal(await p.getByPlaceholder('ID участника',{exact:true}).inputValue(),longId);
  assert.ok((await values.innerText()).includes(longId));
  const idFits=await values.evaluate(e=>{
   const bounds=e.getBoundingClientRect(),form=e.closest('form').getBoundingClientRect();
   const range=document.createRange();range.selectNodeContents(e);
   return e.scrollWidth<=e.clientWidth+1&&[...range.getClientRects()].every(r=>r.right<=Math.min(bounds.right,form.right)+1)
     &&document.documentElement.scrollWidth<=innerWidth+1;
  });
  assert.equal(idFits,true,'100-character server ID must wrap inside the card');
  assert.equal(patches,1,'two delayed checks are read-only');
  if(process.env.QA_EDO_CAPTURE_DIR&&(width===320||width===1440)){
   await values.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
   await p.screenshot({path:process.env.QA_EDO_CAPTURE_DIR+'/edo-fixed-'+width+'.jpg',type:'jpeg',quality:24});
  }
  console.log('PASS delayed EDI focus and 100-character identifier',width,height);

  assert.deepEqual(errors,[]);
  console.log('PASS owner garage + EDI',width,height);
  await p.close();
 }
 // QA24H-22-13: use a synthetic garage row and intercept ALL detail writes.
 // Simulate a committed write with a lost response, then a failed verification read.
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  p.setDefaultTimeout(10000);
  const faults=[];p.on('pageerror',e=>faults.push(e.message));
  let row={...car,vin:car.vin??null,configuration_notes:car.configuration_notes??null,engine:'Учебный старый двигатель'};
  let writes=0,failRead=false;
  await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);
  await p.route('**/api/vehicles',r=>{
   if(r.request().method()!=='GET')return r.abort();
   if(failRead){failRead=false;return r.fulfill({status:503,json:{message:'controlled verification failure'}});}
   return r.fulfill({json:[row]});
  });
  await p.route('**/api/vehicles/*/details',async r=>{
   assert.equal(r.request().method(),'PATCH');writes++;
   const payload=r.request().postDataJSON();
   if(writes===1){
    assert.deepEqual(payload,{engine:'Учебный новый двигатель'});
    row={...row,engine:payload.engine};failRead=true;
   }else if(writes===2)assert.deepEqual(payload,{engine:'Неподтверждённый черновик'});
   else throw Error('Unexpected repeated PATCH');
   return r.abort('failed');
  });
  try{
   await p.goto(base+'/#/garage/'+car.id);
   const toggle=p.getByRole('button',{name:'Дополнительные данные машины',exact:true});
   const engine=p.getByLabel('Фактический двигатель',{exact:true});
   await toggle.click();await engine.fill('Учебный новый двигатель');
   const save=p.getByRole('button',{name:'Сохранить характеристики',exact:true});
   await save.press('Enter');
   await p.getByText('Не удалось сверить характеристики. Проверьте сервер без повторной записи.',{exact:true}).waitFor();
   assert.equal(await save.isDisabled(),true);assert.equal(await engine.isDisabled(),true);assert.equal(writes,1);
   await p.getByRole('button',{name:'Проверить характеристики без повтора',exact:true}).press('Enter');
   await p.getByText('Сервер подтвердил характеристики: двигатель: Учебный новый двигатель',{exact:true}).waitFor();
   assert.equal(writes,1);
   // Readback confirms the saved value in the editor without closing it.
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
   assert.equal(await engine.inputValue(),'Учебный новый двигатель');
   assert.equal(await save.isEnabled(),true);
   await engine.fill('Неподтверждённый черновик');await save.press('Enter');
   await p.getByText('На сервере: двигатель: Учебный новый двигатель. Черновик сохранён. Проверьте его перед новой отправкой.',{exact:true}).waitFor();
   assert.equal(await engine.inputValue(),'Неподтверждённый черновик');assert.equal(await save.isEnabled(),true);
   assert.equal(writes,2);assert.deepEqual(faults,[]);
   if(out)await p.screenshot({path:out+'/garage-details-readback-'+width+'.png'});
   console.log('PASS vehicle details readback without repeated PATCH',width,height);
  }finally{await p.close();}
 }
 const fleet=await ok(await fetch(base+'/api/fleet',{headers:headers(token)}));
 const approval={id:'a2000000-0000-4000-8000-000000000841',number:841,driver_name:'Учебный водитель',service:'consult',description:'Учебное подтверждение 841',amount:10000};
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const sockets=[], requests=[], writes=[], faults=[];
  let phase='initial-error', hold=null;
  await context.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},token);
  await context.routeWebSocket('**/ws?*',ws=>{sockets.push(ws);});
  await context.route('**/*',async route=>{
   const q=route.request(),u=new URL(q.url());
   if(u.origin!==base)return route.abort();
   if(u.pathname==='/api/auth/realtime-ticket'&&q.method()==='POST')return route.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return route.abort();}
   if(u.pathname!=='/api/fleet')return route.continue();
   const now=phase;
   if(now==='pending-503'||now==='pending-empty')await hold;
   const status=now==='denied'?403:(now==='initial-error'||now==='pending-503'?503:200);
   await route.fulfill({status,json:status!==200?{message:'Синтетический отказ чтения'}:
    {...fleet,pending:now==='pending-empty'?[]:[approval]}});
   requests.push(now);
  });
  const p=await context.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>faults.push(e.message));
  const settle=()=>p.evaluate(()=>new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(done))));
  const until=async(f)=>{for(let i=0;i<140&&!f();i++)await new Promise(r=>setTimeout(r,60));assert.ok(f(),'expected fleet checkpoint '+width);};
  const heading=p.getByRole('heading',{name:'Мои машины',exact:true});
  const primaryRetry=p.getByRole('button',{name:'Повторить загрузку автопарка',exact:true});
  const queueRetry=p.getByRole('button',{name:'Повторить загрузку очереди',exact:true});
  const decision=p.getByRole('button',{name:'Подтвердить',exact:true});
  const decline=p.getByRole('button',{name:'Отклонить',exact:true});
  try{
   await p.goto(base+'/#/fleet');
   await until(()=>sockets.length>0&&requests.length>=2);
   await primaryRetry.waitFor();
   phase='fresh';await primaryRetry.press('Enter');await heading.waitFor();await settle();
   assert.ok(await heading.evaluate(e=>e===document.activeElement),'Initial recovery must land on heading '+width);
   await p.getByRole('button',{name:/К заявкам на подтверждение/}).click();
   assert.ok(await decision.isEnabled());
   let release;hold=new Promise(r=>{release=r;});
   phase='pending-503';await sockets.at(-1).close({code:1011,reason:'controlled reconnect'});
   await p.getByText('Проверяем актуальность заявок…',{exact:true}).waitFor();
   assert.ok(await decision.isDisabled()&&await decline.isDisabled(),'Unconfirmed decision available during read');
   release();
   await p.getByText('Не удалось обновить очередь. Решения недоступны до успешной проверки.',{exact:true}).waitFor();
   assert.ok(await decision.isDisabled()&&await decline.isDisabled(),'Failed refresh enabled stale decisions');
   assert.equal(await p.getByText('Учебное подтверждение 841',{exact:true}).count(),1);
   assert.equal(await p.getByText(/Последняя успешная проверка:/).count(),1);
   if(out)await p.screenshot({path:out+'/fleet-queue-stale-'+width+'.png'});
   phase='pending-empty';hold=new Promise(r=>{release=r;});
   await queueRetry.press('Enter');
   await p.getByText('Перечитываем очередь…',{exact:true}).waitFor();
   const readsBefore=requests.length;
   await heading.focus();
   release();await decision.waitFor({state:'hidden'});await settle();
   assert.equal(await p.getByText('Учебное подтверждение 841',{exact:true}).count(),0);
   assert.ok(await heading.evaluate(e=>e===document.activeElement),'Refresh stole focus after user moved');
   assert.equal(requests.length,readsBefore+1);
   if(out)await p.screenshot({path:out+'/fleet-queue-recovered-'+width+'.png'});
   phase='fresh';await sockets.at(-1).close({code:1011,reason:'controlled reconnect'});
   await decision.waitFor();await until(()=>requests.at(-1)==='fresh');
   phase='denied';await sockets.at(-1).close({code:1011,reason:'controlled denial'});
   await primaryRetry.waitFor();await settle();
   assert.equal(await p.getByText('Учебное подтверждение 841',{exact:true}).count(),0,'Explicit denial kept old snapshot');
   assert.deepEqual(writes,[]);assert.deepEqual(faults,[]);
   console.log('PASS fleet snapshot/retry '+width+'×'+height);
  }finally{await context.close();}
 }
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const page=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   page.setDefaultTimeout(8000);
   await page.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);
   const plate='QA22R'+width,missingPlate='QA22N'+width,changedPlate='QA22T'+width;
   let committed;
   let phase='lost-committed';
   const posts=[],receiptReads=[];
   let acknowledgeRealCommit;
   const realCommit=new Promise(resolve=>{acknowledgeRealCommit=resolve;});
   await page.route(url=>url.origin===base&&url.pathname.startsWith('/api/vehicles/create-receipts/'),route=>{
     assert.equal(route.request().method(),'GET');
     receiptReads.push(new URL(route.request().url()).pathname.split('/').at(-1));
     return route.continue();
   });
   await page.route(url=>url.origin===base&&url.pathname==='/api/vehicles',async route=>{
     if(route.request().method()!=='POST')return route.continue();
     posts.push(route.request().postDataJSON());
     if(phase==='lost-before-server')return route.abort('connectionreset');
     // Snapshot the intercepted phase before awaiting network I/O.
     const drop=phase==='lost-committed';
     const response=await route.fetch();
     assert.equal(response.status(),200,'real create POST failed at '+width);
     if(!drop)return route.fulfill({response});
     // Read the real ack while the response still belongs to the intercepted
     // request. Prove persistence independently before simulating loss.
     const ack=await response.json();
     assert.equal(ack.plate,plate,'browser submitted a different plate at '+width);
     assert.ok(ack.id,'backend acknowledged a vehicle id');
     const rows=(await ok(await fetch(base+'/api/vehicles',{headers:headers(token)}))).filter(x=>x.plate===plate);
     assert.deepEqual(rows.map(x=>x.id),[ack.id],'not exactly one acknowledged row before dropping the network response');
     acknowledgeRealCommit(ack.id);
     return route.abort('connectionreset');
   });
   await page.goto(base+'/#/garage');
   const form=page.locator('#garage-add-form');
   const brand=form.getByLabel('Марка',{exact:true}),plateField=form.getByPlaceholder('Госномер тягача');
   const check=form.getByRole('button',{name:'Проверить квитанцию добавления',exact:true});
   const retry=form.getByRole('button',{name:'Повторить ту же попытку',exact:true});
   const save=form.getByRole('button',{name:'Сохранить',exact:true});
   const fill=async mark=>{await brand.selectOption('Volvo');await plateField.fill(mark);};
   const savedVehicles=async mark=>(await ok(await fetch(base+'/api/vehicles',{headers:headers(token)}))).filter(x=>x.plate===mark);
   await fill(plate);await save.click();await check.waitFor();
   // If the browser reached uncertainty before the route establishes the
   // intended scenario, fail explicitly instead of reading an unrelated row.
   assert.equal(posts.length,1,'one intercepted POST is required before reading the UI uncertainty');
   assert.equal(posts[0].plate,plate);
   let expiry;
   try{committed=await Promise.race([realCommit,new Promise((_,reject)=>{expiry=setTimeout(()=>reject(new Error('Real commit was not observed on '+width)),5000);})]);}
   finally{clearTimeout(expiry);}
   const committedRows=await savedVehicles(plate);
   assert.deepEqual(committedRows.map(x=>x.id),[committed],'a lost response must still have exactly one acknowledged vehicle');
   assert.ok(committed);assert.equal(posts.length,1,'a lost response must not resubmit on its own');
   assert.equal(await retry.isDisabled(),true,'no retry before reading a receipt');
   assert.match(posts[0].requestId,/^[a-f0-9-]{36}$/);
   assert.deepEqual((await savedVehicles(plate)).map(x=>x.id),[committed]);
   if(out)await page.screenshot({path:out+'/garage-creation-uncertain-'+width+'.jpg',quality:44});
   await page.reload();await check.waitFor();
   assert.equal(await plateField.inputValue(),'','raw personal data must not be stored for reload');
   assert.equal(await retry.isDisabled(),true);assert.equal(posts.length,1);
   await check.click();
   await form.getByText('Сохранение подтверждено. Машина в гараже.',{exact:true}).waitFor();
   assert.deepEqual(receiptReads,[posts[0].requestId]);
   assert.equal(posts.length,1,'a saved receipt is read, not POSTed again');
   assert.deepEqual((await savedVehicles(plate)).map(x=>x.id),[committed]);

   phase='lost-before-server';
   await fill(missingPlate);await save.click();await check.waitFor();
   assert.equal(posts.length,2);
   assert.notEqual(posts[1].requestId,posts[0].requestId);
   assert.deepEqual(await savedVehicles(missingPlate),[]);
   await page.reload();await check.waitFor();await check.click();
   await form.getByText(/Квитанции пока нет/).waitFor();
   assert.deepEqual(receiptReads,[posts[0].requestId,posts[1].requestId]);
   assert.equal(posts.length,2,'a negative receipt alone must not retry');
   phase='success';
   await fill(changedPlate);await retry.click();
   await form.getByText(/Изменённые данные не отправлены/).waitFor();
   assert.equal(posts.length,2);assert.deepEqual(await savedVehicles(changedPlate),[]);
   await fill(missingPlate);await retry.click();
   await form.getByText('Машина добавлена.',{exact:true}).waitFor();
   assert.equal(posts.length,3);assert.deepEqual(posts[2],posts[1]);
   const retried=await savedVehicles(missingPlate);
   assert.equal(retried.length,1);assert.deepEqual((await savedVehicles(plate)).map(x=>x.id),[committed]);
   for(const id of [committed,retried[0].id])await ok(await fetch(base+'/api/vehicles/'+id,{method:'DELETE',headers:headers(token)}));
   console.log('PASS garage create: read-only committed receipt, missing receipt and exact retry',width,height);
  }finally{await page.context().close();}
 }
} finally {await browser.close();}
