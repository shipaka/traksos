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
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const until=async(fn)=>{for(let i=0;i<150&&!fn();i++)await new Promise(r=>setTimeout(r,50));assert.ok(fn(),'expected fixture transition');};
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block',
  ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
 const sockets=[],errs=[],writes=[];let availability=false,moved=false,held=null,readCount=0,lookupError=false,verified=false;
 let accepted=false,exactReads=0; const responsePath='/api/base/bookings/'+incoming.id+'/respond';
 await c.addInitScript(token=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');},token);
 await c.routeWebSocket('**/ws?*',ws=>sockets.push(ws));
 await c.route('**/*',async r=>{
  const req=r.request(),url=new URL(req.url());if(url.origin!==base)return r.abort();
  if(req.method()==='POST'&&url.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(url.pathname==='/api/base/availability'&&req.method()==='PUT'){
   availability=req.postDataJSON().paused;writes.push(availability);return r.fulfill({json:{paused:availability}});
  }
  if(url.pathname===responsePath&&req.method()==='POST'){
   writes.push(url.pathname);assert.equal(req.postDataJSON().action,'accept');
   return r.fulfill({status:503,json:{error:'Синтетический потерянный ответ'}});
  }
  if(req.method()!=='GET'){writes.push(url.pathname);return r.abort();}
  if(url.pathname==='/api/bookings/'+incoming.id&&writes.includes(responsePath)){
   exactReads++;
   if(exactReads===1)return r.fulfill({json:{...expected,mine:true}});
   accepted=true;
   return r.fulfill({json:{...incoming,status:'expected',statusName:'Ожидается',acceptTime:'23:59',mine:true}});
  }
  if(url.pathname==='/api/base/availability'){
   if(held){const gate=held;held=null;await new Promise(resolve=>gate.release=resolve);}
   return r.fulfill(lookupError?{status:503,json:{error:'Fixture only'}}:{json:{paused:availability,verification:verified?'approved':'pending',hours:'08:00–20:00'}});
  }
  const second=moved?{...selected,status:'ready'}:selected;
  if(url.pathname==='/api/base'){readCount++;return r.fulfill({json:{...stored,groups:{requests:accepted?[unknownPhoto]:[incoming,unknownPhoto],expected:accepted?[expected,unknownTime,{...incoming,status:'expected',statusName:'Ожидается',acceptTime:'23:59'}]:[expected,unknownTime],repair:moved?[repair]:[repair,second],ready:moved?[second,disputed]:[disputed],done:[]}}});}
  if(url.pathname.startsWith('/api/bookings/')){
   const record=[repair,second,disputed,incoming,unknownPhoto,expected,unknownTime].find(b=>'/api/bookings/'+b.id===url.pathname);
   if(record)return r.fulfill({json:record});
  }
  return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errs.push(e.message));await p.goto(base+'/#/base');
 const status=(st)=>p.getByRole('button',{name:new RegExp('Статус · '+st)});

 const searchWidth=w<900?'button':'tab';
 await status('Недоступен до проверки').waitFor();
 assert.equal(await status('Приём разрешён').count(),0);
 await status('Недоступен до проверки').click();
 await p.getByRole('button',{name:'Разрешить записи после проверки',exact:true}).waitFor();
 await p.getByRole('button',{name:'Приостановить приём',exact:true}).click();
 await p.getByText('Приём приостановлен. Статус подтверждён сервером.',{exact:true}).waitFor();
 await status('Приём приостановлен').click();
 await p.getByRole('button',{name:'Разрешить записи после проверки',exact:true}).click();
 await p.getByText('Настройка сохранена. Приём недоступен до проверки СТО.',{exact:true}).waitFor();
 lookupError=true;await p.evaluate(()=>window.dispatchEvent(new Event('online')));
 await p.getByText('Не удалось проверить статус.',{exact:false}).first().waitFor();
 assert.ok(await status('Уточняется').isDisabled());
 assert.equal(await status('Приём разрешён').count(),0);
 lookupError=false;verified=true;
 await p.getByRole('button',{name:'Повторить',exact:true}).first().click();
 await status('Приём разрешён').waitFor();
 assert.equal(await p.getByText('Настройка сохранена. Приём недоступен до проверки СТО.',{exact:true}).count(),0);
 assert.deepEqual(writes,[true,false]);
 await p.getByRole(searchWidth,{name:/^Входящие/}).first().click();
 const form=p.locator('.card.hi').filter({hasText:'№6005'}).filter({has:p.getByRole('button',{name:'Готовы принять',exact:true})}).first();
 await form.getByRole('button',{name:'Готовы принять',exact:true}).click();
 const response=p.getByRole('button',{name:'Отправить клиенту',exact:true});
 const time=p.getByPlaceholder('например, 15:00');
 await time.fill('25:99');assert.ok(await response.isDisabled());
 assert.equal(await time.getAttribute('aria-invalid'),'true');
 await p.getByText('Укажите действительное время в формате ЧЧ:ММ.',{exact:true}).waitFor();
 for(const t of ['00:00','23:59']){await time.fill(t);assert.ok(await response.isEnabled());}
 await p.getByRole('button',{name:'Назад',exact:true}).click();
 await form.getByRole('button',{name:'Уточнить',exact:true}).click();
 const question=p.getByPlaceholder('Свой вопрос');
 assert.ok(await p.getByRole('button',{name:'Спросить',exact:true}).isDisabled());
 await question.focus();await p.keyboard.insertText('а'.repeat(301));
 assert.equal((await question.inputValue()).length,301);
 assert.ok(await p.getByRole('button',{name:'Спросить',exact:true}).isDisabled());
 await p.getByText('Сократите вопрос до 300 символов.',{exact:true}).waitFor();
 await question.press('End');await question.press('Backspace');
 assert.equal((await question.inputValue()).length,300);
 await p.getByText('300/300 символов',{exact:true}).waitFor();
 assert.ok(await p.getByRole('button',{name:'Спросить',exact:true}).isEnabled());
 assert.deepEqual(writes,[true,false],'no booking write sent');
 // QA24H-02-19: the first exact GET returns an adjacent record and cannot
 // resolve our draft; the manual retry rereads the ID and never repeats POST.
 await p.getByRole('button',{name:'Назад',exact:true}).click();
 await form.getByRole('button',{name:'Готовы принять',exact:true}).click();
 await response.press('Enter');
 const reread=p.getByRole('button',{name:'Сверить состояние записи',exact:true});
 await p.getByText('Изменение не подтверждено. Повторная отправка заблокирована; можно перечитать запись.',{exact:true}).waitFor();
 assert.equal(exactReads,1);assert.ok(await response.isDisabled());
 const readsBefore=readCount;
 await reread.press('Enter');
 await p.getByText('Состояние записи сверено. Проверьте текущий этап.',{exact:true}).waitFor();
 await p.waitForFunction(({n})=>!document.querySelector('.card.hi')?.textContent?.includes(n),{n:'№6005'});
 assert.equal(exactReads,2);assert.ok(readCount>readsBefore);
 assert.deepEqual(writes,[true,false,responsePath]);
 assert.deepEqual(errs,[]);
 if(process.env.QA_CAPTURE_DIR && [390,1440].includes(w))await p.screenshot({path:process.env.QA_CAPTURE_DIR+'/reply-'+w+'.jpg',type:'jpeg',quality:32});
 console.log('PASS STO availability, time, question limit, exact readback after 503',w,h);
 }finally{await c.close()}
}
}finally{await b.close()}
