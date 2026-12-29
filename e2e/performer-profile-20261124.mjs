
import { build } from 'esbuild';
import { chromium } from 'playwright';
// The exact production React screens are bundled, only external IO/notifications
// are stubbed. No SMS, real payments or privileged production accounts.
const stubs={"../api.ts":"const events=new Set();window.__mockRealtimeListeners=events;export function onEvent(listener){events.add(listener);return ()=>{events.delete(listener);};}\nexport function getToken(){return window.__mockMe?.id??null;}\nexport function getSessionEpoch(){return window.__sessionEpoch??0;}\nexport function get(path){\n if(!path.startsWith('/api/performer/ledger/period?')&&!path.startsWith('/api/performer/ledger/period/orders?'))return Promise.resolve({path});\n return new Promise((resolve,reject)=>window.__financeRequests.push({path,actor:getToken(),resolve,reject}));\n}\nexport function put(path,body){window.__saves.push({path,body});return Promise.resolve(path==='/api/performer/schedule'?(window.__scheduleResponseMode==='malformed'?{}:window.__scheduleResponseMode==='mismatch'?{schedule:{...body,phoneTo:'23:30'}}:{schedule:body}):{ok:true});}\nexport function post(path,body){window.__saves.push({path,body});return Promise.resolve({id:'ticket-1'});}\nexport const rub=v=>String(v??0)+' ₽';\nexport const fmtTime=v=>String(v??'');\nexport const fmtPhone=v=>String(v??'');","../dict.ts":"export const BRANDS=['Scania','MAN','Прочие'];\nexport const BRAND_LEVELS=[{id:'good',name:'Хорошо'}];\nexport const SERVICES={};\nexport const FEE_PURPOSE='Агентский договор';","../ui.tsx":"export function useMe(){return {me:window.__mockMe,reload:async()=>{window.__reloads++;}};}\nexport function useAction(){return {busy:false,run:async(fn,okText='Готово')=>{try{const result=await fn();if(okText)(window.__actionToasts??=[]).push(okText);return result}catch(e){(window.__actionErrors??=[]).push(String(e.message));return undefined;}}};}\nexport function useLoad(){return window.__loadError ? {data:null,error:'Сеть недоступна',reload:async()=>{}} : {data:{tiers:{eco:{callOut:100000,hour:100000}}},error:null,reload:async()=>{}};}\nexport function Field({label,children,hint}){return <label>{label}{children}{hint&&<small>{hint}</small>}</label>;}\nexport function RubInput({value,onChange,placeholder}){return <input type='number' value={value??''} placeholder={placeholder||''} onChange={e=>onChange(e.target.value===''?null:Number(e.target.value))}/>;}\nexport function Back(){return <a href='#/work/me'>Назад</a>;}\nexport function Loading({error}){return <p role='status'>{error||'Загрузка'}</p>;}\nexport function go(path){window.__goto=path;}"};
const bundle=await build({
 stdin:{contents:"import React from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {ScheduleSection,PhoneSection,MoneySection,FilterSection,CarsSection} from './web/src/screens/performerCabinet.tsx';\nconst root=createRoot(document.getElementById('root'));\nwindow.__saves=[];window.__reloads=0;window.__financeRequests=[];\nconst schedule=(from,to,phoneTo)=>({on:true,days:{mon:true,tue:true,wed:true,thu:true,fri:true,sat:false,sun:false},from,to,phoneTo});\nwindow.__users={\n first:{id:'master-1',phone:'+79991234567',roles:['master'],name:'Мастер первый',performer:{kind:'master',specialties:['electric'],brands:{Scania:'good'},schedule:schedule('09:00','10:00','11:00'),cars:[{brand:'Scania',plate:'А111АА'}],car:{brand:'Scania',plate:'А111АА'},extras:{weekendPct:20}}},\n second:{id:'master-2',phone:'+79997654321',roles:['master'],name:'Мастер второй',performer:{kind:'master',specialties:['diag'],brands:{MAN:'good'},schedule:schedule('08:00','09:30','10:00'),cars:[{brand:'MAN',plate:'В222ВВ'}],car:{brand:'MAN',plate:'В222ВВ'},extras:{weekendPct:0}}}\n};\nwindow.__renderScreen=(name,user='first')=>{\n if(window.__mockMe?.id!==window.__users[user]?.id)window.__sessionEpoch=(window.__sessionEpoch??0)+1;\n window.__mockMe=window.__users[user];\n const component={ScheduleSection,PhoneSection,MoneySection,FilterSection,CarsSection}[name];\n root.render(React.createElement(component));\n};\nwindow.__renderScreen('ScheduleSection');",resolveDir:process.cwd(),sourcefile:'performer-profile-test-entry.tsx',loader:'tsx'},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'isolate-network',setup(b){
   b.onResolve({filter:/./},args=>{
     if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'performer-stub'};
   });
   b.onLoad({filter:/./,namespace:'performer-stub'},args=>({resolveDir:process.cwd(),
     contents:stubs[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js'
   }));
 }}]
});
const source=bundle.outputFiles[0]?.text;
if(!source)throw Error('Bundled performer screen missing');
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const check=(value,message)=>{if(!value)throw Error(message)};
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'ru-RU'});
 const errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
 await page.addScriptTag({content:source});
 const render=async(name,user='first')=>{
   await page.evaluate(([n,u])=>window.__renderScreen(n,u),[name,user]);
   const heading={
     ScheduleSection:'Распорядок',PhoneSection:'Телефон и вход',
     MoneySection:'Финансы',FilterSection:'Настройки заявок',CarsSection:'Машины'
   }[name];
   await page.getByRole('heading',{name:heading,exact:true}).waitFor();
 };
 await page.getByRole('heading',{name:'Распорядок'}).waitFor();
 const start=page.getByLabel('Начало выездов');
 const end=page.getByLabel('Конец выездов');
 const phone=page.getByLabel('На телефоне до');
 check(await start.inputValue()==='09:00','Wrong initial schedule');
 const cancelSchedule=page.getByRole('button',{name:'Отменить изменения',exact:true});
 const initialLocal=await page.evaluate(()=>({reloads:window.__reloads,saves:window.__saves.length}));
 await start.selectOption('11:00');
 await page.getByRole('group',{name:'Выбрать рабочие дни'}).getByRole('button',{name:'Сб',exact:true}).click();
 await cancelSchedule.click();
 check(await start.inputValue()==='09:00'&&await end.inputValue()==='10:00'&&await phone.inputValue()==='11:00','Cancel failed to restore last known schedule');
 check(await page.getByRole('group',{name:'Выбрать рабочие дни'}).getByRole('button',{name:'Сб',exact:true}).getAttribute('aria-pressed')==='false','Cancel retained an edited day');
 check(await cancelSchedule.count()===0&&await page.getByRole('button',{name:'Сохранить',exact:true}).isDisabled(),'Cancel retained a dirty draft');
 check(await page.locator('.performer-schedule-enabled').evaluate(el=>document.activeElement===el),'Cancel lost keyboard focus');
 check(await page.getByText('Автоматическая подстройка:',{exact:false}).count()===0,'Cancel retained adjustment notice');
 const afterLocal=await page.evaluate(()=>({reloads:window.__reloads,saves:window.__saves.length}));
 check(afterLocal.reloads===initialLocal.reloads&&afterLocal.saves===initialLocal.saves,'Cancel issued a request');
 await start.selectOption('11:00');
 check(await end.inputValue()==='11:30','Start change did not move end after start');
 check(await phone.inputValue()==='11:30','Start change left invalid phone time');
 check(!(await end.locator('option').allTextContents()).includes('11:00'),
   'End selector wrongly permits same time as start');
 await end.selectOption('12:30');
 check(await phone.inputValue()==='12:30','End change did not adjust phone time');
 check(!(await start.locator('option').allTextContents()).includes('23:30'),
   'Start selector permits an impossible final slot');
 const saveSchedule=page.getByRole('button',{name:'Сохранить',exact:true});
 const initial=await page.evaluate(()=>({reloads:window.__reloads,saves:window.__saves.length}));
 for(const [index,mode] of ['malformed','mismatch'].entries()){
   await page.evaluate(mode=>window.__scheduleResponseMode=mode,mode);
   await saveSchedule.click();
   await page.waitForFunction(count=>(window.__actionErrors??[]).length===count,index+1);
   check(await page.getByText('График изменён, но ещё не сохранён.',{exact:false}).isVisible(),'Unconfirmed schedule discarded dirty state');
   check(await saveSchedule.isEnabled(),'Unconfirmed schedule cannot be retried');
   check(await cancelSchedule.isDisabled(),'Unconfirmed write allowed a misleading local reset');
   check(await page.getByText('Сохранение не подтверждено. Отмена черновика недоступна',{exact:false}).isVisible(),'Unconfirmed write status missing');
   const state=await page.evaluate(()=>({reloads:window.__reloads,saves:window.__saves.length,toasts:window.__actionToasts??[],errors:window.__actionErrors}));
   check(state.reloads===initial.reloads&&state.saves===initial.saves+index+1&&state.toasts.length===0&&state.errors.at(-1)==='Не удалось подтвердить сохранение распорядка','Unconfirmed schedule falsely acknowledged or retried');
 }
 await page.evaluate(()=>window.__scheduleResponseMode='valid');
 await saveSchedule.click();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('main button')).find(b=>b.textContent?.trim()==='Сохранить')?.disabled===true);
 check(await saveSchedule.isDisabled(),'Confirmed schedule stayed dirty');
 const confirmed=await page.evaluate(()=>({reloads:window.__reloads,saves:window.__saves.length,toasts:window.__actionToasts??[]}));
 check(confirmed.reloads===initial.reloads+1&&confirmed.saves===initial.saves+3&&confirmed.toasts.length===1&&confirmed.toasts[0]==='Распорядок сохранён','Confirmed schedule did not acknowledge exactly once');
 console.log('PASS schedule acknowledgement: malformed and mismatched receipts remain dirty, valid receipt saves once');
 const saved=await page.evaluate(()=>window.__saves.at(-1));
 check(saved.path==='/api/performer/schedule','Wrong schedule API');
 check(saved.body.from==='11:00'&&saved.body.to==='12:30'&&saved.body.phoneTo==='12:30',
   'Invalid saved schedule');
 await start.selectOption('13:00');
 await cancelSchedule.click();
 check(await start.inputValue()==='11:00'&&await end.inputValue()==='12:30'&&await phone.inputValue()==='12:30','Cancel did not use latest acknowledged schedule');
 check(await saveSchedule.isDisabled()&&await cancelSchedule.count()===0,'Cancel after a valid receipt left a dirty draft');
 check(await page.evaluate(()=>window.__saves.length)===confirmed.saves,'Cancel after save issued another write');
 await render('ScheduleSection','second');
 await page.waitForFunction(()=>document.querySelector('select.field')?.value==='08:00');
 check(await start.inputValue()==='08:00','Schedule draft leaked between users');

 await render('PhoneSection','second');
 check((await page.locator('main').innerText()).includes('по этому номеру и паролю, без SMS'),
   'Password login instructions still incorrectly promise SMS sign-in');

 await page.evaluate(()=>{window.__loadError=true;});
 await render('MoneySection','second');
 check(await page.getByText('Сеть недоступна').count()>0,
   'Finance error hidden as a successful zero balance');
 await page.getByRole('button',{name:'Повторить загрузку баланса'}).waitFor();
 await page.getByRole('button',{name:'Повторить загрузку операций'}).waitFor();

 // Exercise the production period component in the real cabinet. Only the
 // transport is controlled; requests remain pending until explicitly settled.
 const financeButton=page.getByRole('button',{name:'Статистика за период',exact:true});
 const show=page.getByRole('button',{name:'Показать статистику',exact:true});
 const date=(label)=>page.getByLabel(label,{exact:true});
 const requests=()=>page.evaluate(()=>window.__financeRequests.map(({path,actor})=>({path,actor})));
 const waitRequest=async(count)=>page.waitForFunction(n=>window.__financeRequests.length===n,count);
 const settle=async(index,value)=>page.evaluate(([i,v])=>window.__financeRequests[i].resolve(v),[index,value]);
 const movement=(earning)=>({earnings:earning,payouts:'-123',adjustments:'0',refundCharges:'0',points:'0',
   legacyCashCommission:'0',legacyCashCommissionPaid:'0',other:'0',net:earning,entries:'2',otherEntries:'0'});
 const scope=(fromDate,untilDate)=>({fromDate,untilDate,currency:'RUB',timeZone:'Europe/Moscow',bankReceiptConfirmed:false,expenseCoverage:'unknown'});
 const report=(earning,fromDate,untilDate)=>({...scope(fromDate,untilDate),movements:movement(earning)});
 const fillPeriod=async(from,to)=>{await date('С').fill(from);await date('По').fill(to);};
 await financeButton.click();
 check((await requests()).length===0,'Opening statistics must not load private data');
 await fillPeriod('2026-11-01','2026-11-02');
 await date('Сравнение: с').fill('2026-10-01');
 check(await show.isDisabled(),'Incomplete reference range accepted');
 await page.getByText('Укажите конечную дату сравнения или уберите сравнение.').waitFor();
 await page.getByRole('button',{name:'Убрать сравнение'}).click();
 check(await date('Сравнение: с').inputValue()==='','Reference clear did not clear dates');
 await date('Сравнение: с').fill('2026-10-01');
 await date('Сравнение: по').fill('2026-11-01');
 await show.click();
 await waitRequest(1);
 const firstReq=(await requests())[0];
 check(firstReq.actor==='master-2','Wrong actor');
 const params=new URL(firstReq.path,'https://test.invalid').searchParams;
 check(params.get('fromDate')==='2026-11-01'&&params.get('untilDate')==='2026-11-03'&&params.get('referenceUntilDate')==='2026-11-02','Inclusive date conversion failed');
 await settle(0,{current:report('9007199254740993','2026-11-01','2026-11-03'),reference:report('100','2026-10-01','2026-11-02'),periodsOverlap:true});
 await page.getByText('Период сравнения',{exact:true}).waitFor();
 check(await page.getByText('90 071 992 547 409,93 ₽',{exact:true}).count()===2,'Exact amount lost');
 check(await page.getByText('−1,23 ₽',{exact:true}).count()===2,'Negative amount lost');
 await page.getByText(/Периоды пересекаются/).waitFor();
 await page.getByText(/не подтверждение поступления в банк/).waitFor();
 await page.getByRole('button',{name:'Проводки по заявкам — выбранный период',exact:true}).click();
 await waitRequest(2);
 const group=(id,earning)=>({...movement(earning),orderId:id});
 const id1='11111111-1111-1111-1111-111111111111',id2='22222222-2222-2222-2222-222222222222';
 const firstGroups=Array.from({length:19},(_,i)=>group('00000000-0000-0000-0000-'+String(i+1).padStart(12,'0'),'100')).concat(group(id1,'100'));
 await settle(1,{...scope('2026-11-01','2026-11-03'),totalOrderGroups:'21',unallocated:group(null,'300'),groups:firstGroups,nextAfterOrderId:id1});
 await page.getByText('Операции без привязки к заявке',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Следующая страница'}).click();
 await waitRequest(3);
 check((await requests())[2].path.includes('afterOrderId='+id1),'Wrong cursor');
 await settle(2,{...scope('2026-11-01','2026-11-03'),totalOrderGroups:'21',unallocated:group(null,'300'),groups:[group(id2,'200')],nextAfterOrderId:null});
 await page.locator('a[href="#/order/'+id2+'"]').waitFor();
 check(await page.getByText('Операции без привязки к заявке',{exact:true}).count()===0,'Unallocated duplicated on next page');
 await page.getByRole('button',{name:'Скрыть статистику'}).click();
 await financeButton.click();
 check(await date('С').inputValue()==='2026-11-01','Period lost after collapse');
 await page.locator('a[href="#/order/'+id2+'"]').waitFor();
 check((await requests()).length===3,'Reopening report issued an extra read');
 await page.setViewportSize({width:390,height:844});
 await date('Сравнение: с').fill('');await date('Сравнение: по').fill('');
 await fillPeriod('2026-11-03','2026-11-04');
 await show.click();await waitRequest(4);
 await fillPeriod('2026-11-05','2026-11-06');
 await show.click();await waitRequest(5);
 await settle(4,report('12345','2026-11-05','2026-11-07'));
 await page.getByText('123,45 ₽',{exact:true}).first().waitFor();
 await settle(3,report('999999','2026-11-03','2026-11-05'));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 check(await page.getByText('9 999,99 ₽',{exact:true}).count()===0,'Late old date result rendered');
 await fillPeriod('2026-11-07','2026-11-08');
 await show.click();await waitRequest(6);
 await page.evaluate(()=>window.__financeRequests[5].reject(Error('offline')));
 await page.getByText(/Не удалось загрузить статистику/).waitFor();
 await page.getByRole('button',{name:'Повторить',exact:true}).click();await waitRequest(7);
 await render('MoneySection','first');
 await financeButton.waitFor();
 await settle(6,report('888888','2026-11-07','2026-11-09'));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await financeButton.click();
 await fillPeriod('2026-11-01','2026-11-02');await show.click();await waitRequest(8);
 check((await requests())[7].actor==='master-1','New account did not start clean');
 await settle(7,report('54321','2026-11-01','2026-11-03'));
 await page.getByText('543,21 ₽',{exact:true}).first().waitFor();
 check(await page.getByText('8 888,88 ₽',{exact:true}).count()===0,'Old account response leaked');
 await fillPeriod('2026-11-03','2026-11-04');await show.click();await waitRequest(9);
 await settle(8,{...report('0','2026-11-03','2026-11-05'),movements:{...movement('0'),entries:'0'}});
 await page.getByText('За этот период проводок нет.',{exact:true}).waitFor();
 check(await page.getByText('Начисления',{exact:true}).count()===0,'Empty period fabricated zero metrics');
 await fillPeriod('2026-11-09','2026-11-10');await show.click();await waitRequest(10);
 await settle(9,report('777777','2026-11-03','2026-11-05'));
 await page.getByText(/Ответ не соответствует запрошенному периоду/).waitFor();
 check(await page.getByText('7 777,77 ₽',{exact:true}).count()===0,'Mismatched period rendered as confirmed');
 // QA24H-128-01: an explicit retry rejoins the same result; tabbing away
 // while it loads is not permission for the read to steal focus later.
 const hasFocus=element=>element.evaluate(e=>document.activeElement===e);
 const failureRetry=page.getByRole('button',{name:'Повторить',exact:true});
 const picked=page.getByRole('heading',{name:'Выбранный период',exact:true});
 let readIndex=(await requests()).length;
 await failureRetry.press('Enter');await waitRequest(readIndex+1);
 await page.evaluate(i=>window.__financeRequests[i].reject(Error('still offline')),readIndex++);
 await failureRetry.waitFor();check(await hasFocus(failureRetry),'Second report failure loses retry focus');
 await failureRetry.press('Enter');await waitRequest(readIndex+1);
 await settle(readIndex++,report('11100','2026-11-09','2026-11-11'));
 await picked.waitFor();check(await hasFocus(picked),'Recovered report title did not receive focus');
 await page.getByRole('button',{name:'Проводки по заявкам — выбранный период',exact:true}).press('Enter');
 await waitRequest(readIndex+1);
 await settle(readIndex++,{...scope('2026-11-09','2026-11-11'),totalOrderGroups:'21',unallocated:null,groups:firstGroups,nextAfterOrderId:id1});
 await page.getByRole('button',{name:'Следующая страница'}).press('Enter');
 await waitRequest(readIndex+1);
 await page.evaluate(i=>window.__financeRequests[i].reject(Error('page offline')),readIndex++);
 await failureRetry.waitFor();check(await hasFocus(failureRetry),'Failed next page does not retain keyboard retry');
 await failureRetry.press('Enter');await waitRequest(readIndex+1);
 check((await requests())[readIndex].path.includes('afterOrderId='+id1),'Recovery read lost page cursor');
 await page.evaluate(i=>window.__financeRequests[i].reject(Error('page still offline')),readIndex++);
 await failureRetry.waitFor();check(await hasFocus(failureRetry),'Second page failure loses retry focus');
 await failureRetry.press('Enter');await waitRequest(readIndex+1);
 await settle(readIndex++,{...scope('2026-11-09','2026-11-11'),totalOrderGroups:'21',unallocated:null,groups:[group(id2,'200')],nextAfterOrderId:null});
 const pageTwo=page.getByRole('heading',{name:'Страница проводок 2',exact:true});
 await pageTwo.waitFor();check(await hasFocus(pageTwo),'Recovered detail page did not receive focus');
 await page.keyboard.press('Tab');
 check(await hasFocus(page.locator('a[href="#/order/'+id2+'"]')),'Tab does not reach the recovered order');
 await page.getByRole('button',{name:'Первая страница'}).press('Enter');await waitRequest(readIndex+1);
 await date('С').focus();
 await settle(readIndex++,{...scope('2026-11-09','2026-11-11'),totalOrderGroups:'21',unallocated:null,groups:firstGroups,nextAfterOrderId:id1});
 await page.getByRole('heading',{name:'Страница проводок 1',exact:true}).waitFor();
 check(await hasFocus(date('С')),'Page recovery stole focus from an independently selected field');
 await page.evaluate(()=>{window.__users.service={...window.__users.first,id:'service-only',roles:['service']};});
 await render('MoneySection','service');
 await page.waitForFunction(()=>!document.body.textContent.includes('Статистика за период')&&!document.body.textContent.includes('Скрыть статистику'));
 await page.setViewportSize({width:1440,height:900});
 await page.evaluate(()=>{window.__loadError=false;});
 await page.evaluate(()=>{window.__users.tow={...window.__users.first,id:'tow-1',roles:['tow'],performer:{kind:'tow',extras:{takes:[]}}};});
 await render('FilterSection','tow');
 const mass=page.getByLabel('Максимальная масса, т');
 await mass.fill('7,5');
 check(await mass.inputValue()==='7,5','Decimal mass silently altered');
 await mass.fill('7,5,0');check(await page.getByRole('alert').count()===1,'Invalid decimal must be rejected');
 await mass.fill('7,5');
 check(await page.getByRole('button',{name:'Сохранить всё'}).isDisabled(),'Preparation not confirmed');
 await page.getByRole('button',{name:'Перейти к сборам'}).click();
 await page.getByRole('checkbox').check();
 await page.getByRole('button',{name:'Сохранить всё'}).click();
 check((await page.evaluate(()=>window.__saves.at(-1))).body.extras.maxMass===7.5,'Decimal mass not sent as 7.5');
 await render('FilterSection','first');
 await page.getByRole('button',{name:'Цены',exact:true}).click();
 check(await page.getByText(/Коридор площадки: 1 500–7 000/).count()===0,
   'Unverified fixed pricing advertised');
 const weekend=page.getByLabel('Выходные, %');
 await weekend.fill('101');
 check(await page.getByRole('alert').count()===1,'Over-100% rate not flagged');
 check(await page.getByRole('button',{name:'Сохранить всё'}).isDisabled(),
   'Invalid rate allowed to reach server');
 await weekend.fill('50');
 check(await page.getByRole('alert').count()===0,'Valid 50% incorrectly rejected');
 check(await page.getByRole('button',{name:'Сохранить всё'}).isEnabled(),
   'Valid edited rate cannot be saved');

 await render('FilterSection','second');
 await page.locator('details.profile-accordion summary').first().click();
 await page.waitForFunction(()=>Array.from(document.querySelectorAll('label.profile-brand-check'))
   .some(el=>el.textContent?.includes('Диагностика')&&el.querySelector('input')?.checked));
 check(await page.getByLabel('Диагностика').isChecked(),'Specialties leaked between accounts');
 await render('CarsSection','first');
 await page.getByText('А111АА').waitFor();
 check(await page.getByText('А111АА').count()===1,'First car missing');
 const brand=page.getByPlaceholder('Марка: Lada Largus');
 const plate=page.getByPlaceholder('Госномер');
 const addCar=page.getByRole('button',{name:'Добавить',exact:true});
 await brand.fill('   ');
 await plate.fill('   ');
 check(await addCar.isDisabled(),'Whitespace-only vehicle must not be saved');
 await brand.fill(' Volvo  ');
 await plate.fill(' а111аа ');
 check(await addCar.isDisabled(),'Duplicate plate with padding/case not detected');
 await plate.fill(' в333вв ');
 check(await addCar.isEnabled(),'Valid new vehicle incorrectly rejected');
 await addCar.click();
 await page.getByText('В333ВВ').waitFor();
 const carSave=await page.evaluate(()=>window.__saves.at(-1));
 check(carSave.path==='/api/performer/profile','Vehicle sent to wrong endpoint');
 check(carSave.body.cars[1].plate==='В333ВВ'&&carSave.body.cars[1].brand==='Volvo',
   'Vehicle fields were not trimmed and canonicalized before save');
 await render('CarsSection','second');
 await page.getByText('В222ВВ').waitFor();
 check(await page.getByText('В222ВВ').count()===1,'Second car missing');
 check(await page.getByText('А111АА').count()===0,'Old car shown to new account');
 check(await page.evaluate(()=>window.__mockRealtimeListeners.size)===0,'Finance realtime listener leaked after leaving the screen');
 // PERF36-11/14: preserve old minutes and stop announcing an automation
 // value as current once the performer manually chooses a different one.
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  await page.setViewportSize({width,height});
  await render('CarsSection','second');
  await page.evaluate(()=>{
    window.__users.first.performer.schedule={on:true,days:{mon:true,tue:false,wed:false,thu:false,fri:false,sat:false,sun:false},
      from:'09:15',to:'10:15',phoneTo:'10:45'};
  });
  const savesBefore=await page.evaluate(()=>window.__saves.length);
  await render('ScheduleSection','first');
  const hours=page.locator('details').filter({hasText:'Выезды и телефон'});
  if(await hours.getAttribute('open')===null)await hours.locator('summary').click();
  check(await start.inputValue()==='09:15'&&await end.inputValue()==='10:15'&&await phone.inputValue()==='10:45',
    'Stored non-grid minutes were rounded');
  await start.selectOption('11:00');
  const note=page.getByRole('status').filter({hasText:/автоматическая подстройка/i});
  await note.waitFor();
  check((await note.innerText()).includes('Конец выездов: 11:30')&&(await note.innerText()).includes('Телефон до: 11:30'),
    'Both adjusted values must be shown');
  await phone.selectOption('13:30');
  check((await note.innerText()).includes('Конец выездов: 11:30')&&!(await note.innerText()).includes('Телефон до:'),
    'Manually overwritten phone time is still described as automatic');
  await end.selectOption('12:30');
  check(await note.count()===0,'Notice survives after both automatic values were overwritten');
  await end.selectOption('14:00');
  await note.waitFor();
  check((await note.innerText()).includes('Телефон до: 14:00'),'Automatic follow-up phone time was not explained');
  await phone.selectOption('15:00');
  check(await note.count()===0,'Manually selected phone time did not dismiss its notice');
  await cancelSchedule.click();
  check(await start.inputValue()==='09:15'&&await end.inputValue()==='10:15'&&await phone.inputValue()==='10:45','Cancel rounded non-grid times');
  check(await note.count()===0&&await cancelSchedule.count()===0,'Cancel retained an adjustment or dirty state');
  check(await page.evaluate(()=>window.__saves.length)===savesBefore,'Changing hours or cancel issued an automatic write');
 }
 check(errors.length===0,'Browser error: '+errors.join('; '));
 console.log('PASS: real performer React schedule, session isolation, money errors, pricing form guards');
} finally { await browser.close(); }
