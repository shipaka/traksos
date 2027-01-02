// STO-WORKSPACE-RELIABILITY-20261124
// Genuine React station, booking and money components in Chromium. All
// accounts, responses, money, dates and trucks below are synthetic. The test
// cannot connect to production or mutate a real invoice.
import { build } from 'esbuild';
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const apiStub=`
export class ApiError extends Error {
  constructor(status,code,message,data){super(message);Object.assign(this,{status,code,data});}
}


export const requests=()=>window.__sto.pending;
// The mounted night-agreement component shares this same synthetic session.
export const getToken=()=>window.__sto.me?'ci-sto:'+window.__sto.me.id:null;
export const getSessionEpoch=()=>0;
export function get(path) {
  // Availability is a separate read; keep it independent of the queued
  // station snapshot responses exercised below.
  if(path==='/api/base/availability')return Promise.resolve({paused:!!window.__sto.paused,verification:'approved',hours:'08:00–20:00'});
  return new Promise((resolve,reject)=>{
    window.__sto.pending.push({method:'GET',path,resolve,reject});
  });
}
export function post(path,body) {
  return new Promise((resolve,reject)=>{
    window.__sto.pending.push({method:'POST',path,body,resolve,reject});
  });
}
export const put=(path,body)=>{if(path==='/api/base/availability'){window.__sto.availabilityWrites=(window.__sto.availabilityWrites??0)+1;window.__sto.paused=body.paused;return Promise.resolve({paused:body.paused});}return post(path,body);};
export const rub=n=>((n??0)/100).toLocaleString('ru-RU')+' ₽';
export const fmtTime=s=>String(s);
export function onEvent(callback){
  window.__sto.listeners.add(callback);
  return ()=>window.__sto.listeners.delete(callback);
}
`;
const uiStub=`
import React from 'react';
export const useToast=()=>()=>{};
export const useMe=()=>({me:window.__sto.me,reload:async()=>{},mode:'service'});
export const go=path=>{window.__sto.go.push(path)};
export const useAction=()=>{
  const [busy,setBusy]=React.useState(false);
  return {busy,run:async(fn)=>{
    setBusy(true);
    try{return await fn()}catch(error){window.__sto.errors.push(error.message);return undefined}
    finally{setBusy(false)}
  }};
};
export function Loading(){return React.createElement('span',{role:'status'},'Загрузка…')}
export function Field({label,children}){return React.createElement('label',null,label,children)}
export function Back(){return React.createElement('span',null,'Назад')}
export function RubInput({value,onChange,disabled=false,placeholder}){return React.createElement('input',{
  'aria-label':'Денежная сумма',disabled,placeholder,value:value??'',onChange:e=>onChange(Number(e.target.value)||null)
})}
`;
const stubs={
  '../api.ts':apiStub,
  '../ui.tsx':uiStub,
  '../dict.ts':`
    export const BRANDS=['Scania','Volvo'];
    export const FEE_PURPOSE='Сервисные условия применяются по подтверждённой редакции';
    export const PLACES=[{id:'moscow',name:'Москва',lat:55.75,lng:37.61}];
  `,
  './ops.tsx':"export function WorkerNotices(){return null}",
  './roadsideMap.tsx':"export function RoadsideMap(){return null}",
  './DestinationCard.tsx':"export function DestinationCard(){return null}",
  '../verifiedBadge.tsx':"export function VerifiedBadge(){return null}",
  '../vehicleVisual.tsx':"export function VehicleModelPhoto(){return null}",
};
const bundled=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {BaseHome,BaseCar,BaseMoney,ServicesList,BookingPage,RequestCard,BaseSetup} from './web/src/screens/base.tsx';
      function TestApp(){
        const [user,setUser]=useState('sto-A');
        const [view,setView]=useState('base');
        const [bookingId,setBookingId]=useState('booking-1');
        window.__sto.me={id:user,roles:['service'],owner_id:null};
        window.__sto.changeUser=setUser;
        window.__sto.changeView=setView;
        window.__sto.changeBooking=setBookingId;
        if(view==='base')return React.createElement(BaseHome);
        if(view==='setup')return React.createElement(BaseSetup);
        if(view==='station-car')return React.createElement(BaseCar,{id:bookingId});
        if(view==='money')return React.createElement(BaseMoney);
        if(view==='search')return React.createElement(ServicesList);
        if(view==='booking')return React.createElement(BookingPage,{id:bookingId});
        if(view==='request')return React.createElement(RequestCard,{
          b:{id:'request-1',number:6005,createdAt:'2026-11-24T00:00:00Z',
            whenDay:'2026-12-10',whenTime:'11:00',status:'new',statusName:'Новый запрос',
            needName:'Электрика',arrival:'self',client:{name:'Тестовый клиент'},
            vehicle:{brand:'Scania',model:'R440'}},
          onDone:()=>window.__sto.done++
        });
        return null;
      }
      createRoot(document.getElementById('root')).render(React.createElement(TestApp));
    `,
    sourcefile:'sto-workspace-entry.tsx',resolveDir:process.cwd(),loader:'tsx'
  },
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  // Preserve actual CSS in memory if a real child imports a stylesheet.
  outdir:'e2e/.ci-sto-bundle',
  plugins:[{
    name:'sto-isolated-modules',
    setup(b){
      b.onResolve({filter:/./},args=>{
        const fromStation=args.importer.endsWith('/web/src/screens/base.tsx');
        const fromNight=args.importer.endsWith('/web/src/screens/stoNightAgreementPanel.tsx');
        if(!fromStation&&!fromNight)return;
        if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'sto-stub'};
      });
      b.onLoad({filter:/.*/,namespace:'sto-stub'},args=>({resolveDir:process.cwd(),
        contents:stubs[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js'
      }));
    }
  }]
});
const assert=(truth,message)=>{if(!truth)throw Error(message)};
const center=name=>({
  center:{
    name,address:'Учебный адрес '+name,hours:'08:00–20:00',rating:0,reviews:0,
    verification:'approved',paused:false,closedToday:false,confirmDue:false,
    accepts:['quick']
  },
  groups:{requests:[],expected:[],repair:[],ready:[],done:[]}
});
const money=(amount)=>({
  summary:{toPay:amount,awaiting:0,unpaid:0,disputed:0,paid:0,points:0},
  months:[],items:[],rule:{pct:5,max:500000,referralPct:0}
});
const booking=(name,id)=>({
  id,
  number:5101,needName:'Электрика',status:'clarify',statusName:'Уточнение',
  whenDay:'2026-12-10',arrival:'self',client:{name:'Клиент'},vehicle:{brand:'Scania'},
  center:{name,address:'Синтетический адрес'},
  clarifyQ:'Уточнение для '+name,notes:[],works:[],history:[]
});
const browser=await chromium.launch();
await mkdir('e2e/shots/sto-reliability',{recursive:true});
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const jsErrors=[];page.on('pageerror',e=>jsErrors.push(e.message));
  // A synthetic loopback origin provides normal localStorage semantics.
  // Playwright intercepts the document; no external request or test server.
  await page.route('http://127.0.0.1:18979/**',route=>route.fulfill({
    status:200,contentType:'text/html',
    body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'
  }));
  await page.goto('http://127.0.0.1:18979/');
  await page.evaluate(()=>{
    window.__sto={pending:[],listeners:new Set(),errors:[],go:[],done:0,me:null};
    localStorage.setItem('traksos.svcsearch',JSON.stringify({need:'engine',radius:0}));
    localStorage.setItem('traksos.svcsearch.v2:sto-B',
      JSON.stringify({sort:'garbled',cond:'invalid',accepts:{},radius:-7,place:'incident',need:'unknown'}));
    Object.defineProperty(navigator,'geolocation',{configurable:true,value:undefined});
  });
  for(const css of bundled.outputFiles.filter(f=>f.path.endsWith('.css')))
    await page.addStyleTag({content:css.text});
  const js=bundled.outputFiles.find(f=>f.path.endsWith('.js'));
  if(!js)throw Error('Missing station browser bundle');
  await page.addScriptTag({content:js.text});
  const waitGet=(path,count=1)=>page.waitForFunction(({path,count})=>
    window.__sto.pending.filter(x=>x.method==='GET' && x.path===path).length>=count,{path,count});
  const baseIndex=async(occurrence)=>page.evaluate(n=>{
    const matches=window.__sto.pending.map((x,index)=>({x,index})).filter(({x})=>x.method==='GET'&&x.path==='/api/base');
    if(!matches[n-1])throw Error('Missing station GET occurrence '+n);
    return matches[n-1].index;
  },occurrence);
  const answer=async(index,data)=>page.evaluate(({index,data})=>window.__sto.pending[index].resolve(data),{index,data});
  const reject=async(index,err)=>page.evaluate(({index,err})=>window.__sto.pending[index].reject(Error(err)),{index,err});
  const change=async(view,user)=>page.evaluate(({view,user})=>{
    if(user)window.__sto.changeUser(user);
    if(view)window.__sto.changeView(view);
  },{view,user});
  await waitGet('/api/base');
  const originalA=center('СТО A');
  const handoff={sourceNumber:5049,suggestedBy:'Учебный мастер',summary:'Проверить разъём генератора на стенде.'};
  originalA.groups.requests=[{id:'initial-draft',number:5050,status:'new',statusName:'Новый запрос',
    handoff,whenDay:'2026-11-24',whenTime:'11:00',needName:'Электрика',createdAt:'2026-11-24T12:00:00Z',
    vehicle:{brand:'DAF',model:'XF105',year:2015},client:{name:'Учебный клиент'}}];
  await answer(await baseIndex(1),originalA);
  await page.getByRole('heading',{name:'Рембаза «СТО A»'}).waitFor();
  await page.getByText('Техническое заключение предыдущего исполнителя',{exact:true}).waitFor();
  assert((await page.getByText(/5049|Учебный мастер/).count())===0,'У СТО только текст заключения, даже при старой форме ответа');
  const summary=page.getByText(handoff.summary,{exact:true});
  await summary.waitFor();
  const queuePrecedesOnboarding=await page.getByRole('group',{name:'Разделы заявок рембазы'}).evaluate(el=>{
    const activation=el.closest('main')?.querySelector('a[href="#/work/profile"]');
    return !!activation && !!(el.compareDocumentPosition(activation)&Node.DOCUMENT_POSITION_FOLLOWING);
  });
  assert(queuePrecedesOnboarding,'СТО должна показывать рабочие очереди раньше подключения другого кабинета');

  await page.getByRole('button',{name:/Статус · Приём разрешён/}).waitFor();
  await page.getByRole('button',{name:/Статус · Приём разрешён/}).click();
  await page.getByRole('button',{name:'Приостановить приём'}).focus();
  await page.keyboard.press('Enter');
  await page.getByText('Приём приостановлен. Статус подтверждён сервером.',{exact:true}).waitFor();
  assert(await page.getByRole('button',{name:/Статус · Приём приостановлен/}).evaluate(el=>el===document.activeElement),'confirmed availability must return keyboard focus');
  assert(await page.evaluate(()=>window.__sto.availabilityWrites)===1,'only one availability write');
  await page.getByRole('button',{name:/Статус · Приём приостановлен/}).click();
  await page.getByRole('button',{name:'Разрешить новые записи'}).click();
  await page.getByText('Приём разрешён. Статус подтверждён сервером.',{exact:true}).waitFor();
  // Same-account booking events keep the last confirmed row and draft visible,
  // but replies are unavailable until a successful read. Account changes
  // must still remove the private snapshot completely (checked below).
  await page.getByRole('button',{name:'Уточнить',exact:true}).click();
  const draft=page.getByPlaceholder('Свой вопрос');
  const ask=page.getByRole('button',{name:'Спросить',exact:true});
  await draft.fill('Черновик во время сверки');
  await page.evaluate(()=>window.__sto.listeners.forEach(fn=>fn({type:'booking',bookingId:'other-row'})));
  await waitGet('/api/base',2);
  await page.getByRole('status').filter({hasText:'Проверяем актуальность заявок СТО'}).waitFor();
  assert(await page.getByRole('heading',{name:'Рембаза «СТО A»'}).count()===1&&
    (await draft.inputValue())==='Черновик во время сверки'&&await ask.isDisabled(),
    'Same-account pending read lost the draft or allowed a reply');
  await reject(await baseIndex(2),'Эфирная сеть отключена');
  await page.getByRole('status').filter({hasText:'Очередь СТО не обновилась'}).waitFor();
  assert(await page.getByText(/Последняя успешная проверка:/).count()===1&&
    (await draft.inputValue())==='Черновик во время сверки'&&await ask.isDisabled(),
    'Failed read did not preserve marked history or guard pending replies');
  assert(await page.evaluate(()=>window.__sto.pending.filter(x=>x.method==='POST').length)===0,
    'A refresh cannot write a booking');
  await page.getByRole('button',{name:'Обновить очередь СТО'}).click();
  await waitGet('/api/base',3);
  await answer(await baseIndex(3),center('СТО A актуальная'));
  await page.getByRole('heading',{name:'Рембаза «СТО A актуальная»'}).waitFor();
  assert(await draft.count()===0,'A fresh response removing the booking must not retain its draft');
  assert(await summary.count()===0,'A removed request retained its previous technical summary');

  // Old A request returns after A->B login; it cannot render an A company,
  // use stale action permission, or corrupt B's values.
  await page.evaluate(()=>window.__sto.listeners.forEach(fn=>fn({type:'booking'})));
  await waitGet('/api/base',4);
  await change(undefined,'sto-B');
  await waitGet('/api/base',5);
  await page.getByRole('status').filter({hasText:'Загрузка…'}).waitFor({timeout:2000});
  assert(await page.getByText('Рембаза «СТО A актуальная»').count()===0,
    'Account swap retained private old station data');
  const deliveryFixture=center('СТО B');
  deliveryFixture.groups.ready=[
    {id:'ready-one',status:'ready',statusName:'Готова',vehicle:{brand:'READY-CI'},client:{name:'Клиент CI'}},
    {id:'invoice-one',status:'invoiced',statusName:'Счёт выставлен',vehicle:{brand:'INVOICE-CI'},client:{name:'Клиент CI'}},
    {id:'dispute-one',status:'disputed',statusName:'Спор по работам',vehicle:{brand:'DISPUTE-CI'},client:{name:'Клиент CI'}}
  ];
  deliveryFixture.groups.done=Array.from({length:105},(_,i)=>({
    id:'history-'+(i+1),number:8000+i+1,status:'closed',statusName:'Закрыто',
    vehicle:{brand:'Scania',plate:'HIST-'+(i+1)},client:{name:'Клиент CI'},
    needName:'Электрика',createdAt:'2026-11-24T00:00:00Z'
  }));
  await answer(await baseIndex(5),deliveryFixture);
  await page.getByRole('heading',{name:'Рембаза «СТО B»'}).waitFor();
  await page.getByRole('button',{name:'Выдача и расчёт · 3',exact:true}).click();
  const states=page.getByRole('group',{name:'Состояние выдачи и расчёта'});
  const selectedRow=id=>page.locator('a.list-item[href="#/base/car/'+id+'"]');
  await selectedRow('ready-one').waitFor();
  assert(await selectedRow('invoice-one').count()===0&&await selectedRow('dispute-one').count()===0,'Non-ready bookings included in ready filter');
  await states.getByRole('button',{name:'Ждёт расчёта · 1',exact:true}).click();
  await selectedRow('invoice-one').waitFor();
  assert(await selectedRow('ready-one').count()===0&&await selectedRow('dispute-one').count()===0,'Invoice filter mixed states');
  await states.getByRole('button',{name:'Спор по работам · 1',exact:true}).click();
  await selectedRow('dispute-one').waitFor();
  assert(await selectedRow('invoice-one').count()===0&&await selectedRow('ready-one').count()===0,'Dispute filter mixed states');
  await page.getByRole('button',{name:'История',exact:true}).click();
  await page.getByText(/обновлённые за последние 30 дней/).waitFor();
  const recentRows=page.locator('a.list-item[href^="#/base/car/history-"]');
  await page.getByText('Найдено: 105 из 105 · страница 1 из 6',{exact:true}).waitFor();
  assert(await recentRows.count()===20,'Recent history must render only one page');
  await page.getByRole('button',{name:'Следующая страница истории'}).click();
  await selectedRow('history-21').waitFor();
  assert(await recentRows.count()===20&&await selectedRow('history-1').count()===0,'Second history page mixed rows');
  const recentSearch=page.getByRole('searchbox',{name:'Поиск по недавней истории'});
  await recentSearch.fill('hist-105');
  await page.getByText('Найдено: 1 из 105 · страница 1 из 1',{exact:true}).waitFor();
  await selectedRow('history-105').waitFor();
  assert(await recentRows.count()===1,'Search ignored a record beyond the initial page');
  await recentSearch.fill('nonexistent-booking');
  await page.getByText('По этому запросу в недавней истории ничего не найдено.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Сбросить поиск'}).click();
  await page.getByText('Найдено: 105 из 105 · страница 1 из 6',{exact:true}).waitFor();
  assert(await recentRows.count()===20,'Clear did not reset the history page');
  await page.getByRole('button',{name:'Выдача и расчёт · 3',exact:true}).click();
  await selectedRow('dispute-one').waitFor();
  await page.screenshot({path:'e2e/shots/sto-reliability/sto-cabinet-390.png',fullPage:true});
  await page.setViewportSize({width:1440,height:900});
  await page.screenshot({path:'e2e/shots/sto-reliability/sto-cabinet-1440.png',fullPage:true});
  await page.setViewportSize({width:390,height:844});
  await answer(await baseIndex(4),center('Старое A НЕ показывать'));
  await page.waitForTimeout(70);
  assert(await page.getByText('Старое A НЕ показывать').count()===0,
    'Late A response displaced the new B cabinet');

  // A disputed case must explain the state even when no amount was supplied.
  await page.evaluate(()=>window.__sto.changeBooking('dispute-one'));
  await change('station-car');
  const disputePath='/api/bookings/dispute-one';
  await waitGet(disputePath);
  const disputeIndex=await page.evaluate(path=>window.__sto.pending.findIndex(x=>x.path===path),disputePath);
  await answer(disputeIndex,{...booking('СТО B'),status:'disputed',statusName:'Спор по работам',amount:null});
  const disputeBanner=page.getByRole('region',{name:'Состояние выдачи и расчёта'});
  await disputeBanner.getByText('Спор по работам',{exact:true}).waitFor();
  await disputeBanner.getByText(/Ожидайте решения модератора/).waitFor();
  assert(await page.getByRole('button',{name:'Выставить счёт',exact:true}).count()===0,'Disputed case offered invoice');

  // Station forms use the existing server bounds and freeze the submitted draft.
  const formId='form-station-ci',formPath='/api/bookings/'+formId,writePath='/api/base/bookings/'+formId;
  await page.evaluate(id=>window.__sto.changeBooking(id),formId);
  await waitGet(formPath);
  const latestRequest=path=>page.evaluate(path=>window.__sto.pending.findLastIndex(x=>x.path===path),path);
  const pendingWrite=path=>page.waitForFunction(path=>window.__sto.pending.some(x=>x.method==='POST'&&x.path===path),path);
  const repair={...booking('СТО B',formId),mine:true,status:'in_work',statusName:'В работе',notesPublic:false};
  await answer(await latestRequest(formPath),repair);
  const noteField=page.getByRole('textbox',{name:'Заметка по машине'});
  await noteField.waitFor();assert(await noteField.getAttribute('maxlength')==='500','Note limit differs from API');
  await noteField.fill('  ');
  assert(await page.getByRole('button',{name:'Добавить',exact:true}).isDisabled(),'Blank note can submit');
  await noteField.fill('Учебная заметка');
  await page.getByRole('button',{name:'Добавить',exact:true}).click();
  await pendingWrite(writePath+'/note');
  assert(await noteField.isDisabled(),'Pending note can be edited');
  assert(await page.getByLabel('Показывать заметки клиенту').isDisabled(),'Note visibility can change during write');
  await answer(await latestRequest(writePath+'/note'),{...repair,notes:[{at:'2026-12-14',text:'Учебная заметка'}]});
  await page.waitForFunction(()=>document.querySelector('[aria-label="Заметка по машине"]')?.value==='');
  await page.getByRole('button',{name:'Машина готова — оформить работы'}).click();
  const ready=page.getByRole('button',{name:'Машина готова',exact:true});
  assert(await ready.isDisabled(),'Empty work list can submit');
  await page.getByRole('button',{name:'Диагностика',exact:true}).last().click();
  await ready.click();await pendingWrite(writePath+'/ready');
  assert(await page.getByRole('button',{name:'Диагностика',exact:true}).last().isDisabled(),'Pending work list can change');
  assert(await page.getByRole('button',{name:'Назад',exact:true}).isDisabled(),'Pending work list can be cancelled');
  await answer(await latestRequest(writePath+'/ready'),{...repair,status:'ready',statusName:'Готова',works:['Диагностика']});
  const invoice=page.getByRole('button',{name:'Выставить счёт',exact:true});
  await invoice.waitFor();
  // RubInput is stubbed here in kopecks, matching the API's actual unit.
  const total=page.getByPlaceholder('например, 12 000 ₽'),parts=page.getByPlaceholder('например, 3 000 ₽');
  await total.fill('99');assert(await invoice.isDisabled(),'Below API minimum');
  await total.fill('100000001');assert(await invoice.isDisabled(),'Above API maximum');
  await total.fill('20000');await parts.fill('30000');assert(await invoice.isDisabled(),'Parts exceed total');
  await parts.fill('10000');
  const pointsPath='/api/base/points?amount=10000';await waitGet(pointsPath);
  await answer(await latestRequest(pointsPath),{max:100,balance:500});
  await page.getByText(/Погасить комиссию баллами/).waitFor();
  await invoice.click();await pendingWrite(writePath+'/invoice');
  assert(await total.isDisabled()&&await parts.isDisabled(),'Invoice amounts changed during write');
  assert(await page.getByRole('checkbox',{name:/Погасить комиссию баллами/}).isDisabled(),'Points changed during write');
  const invoiceBody=await page.evaluate(path=>window.__sto.pending.find(x=>x.path===path).body,writePath+'/invoice');
  assert(invoiceBody.amount===20000&&invoiceBody.partsAmount===10000&&invoiceBody.points===0,'Submitted invoice draft changed');
  await answer(await latestRequest(writePath+'/invoice'),{...repair,status:'invoiced',statusName:'Счёт выставлен',works:['Диагностика'],amount:20000,partsAmount:10000,feeBaseAmount:10000,commission:500,payout:19500});
  await page.getByText(/Агентский счёт сформирован/).waitFor();

  // Real finance component: errors revoke amounts; retry fetches live data,
  // and a failed points call cannot invent a percentage limit.
  await change('money');
  await waitGet('/api/base/money');
  const indexFinance=await page.evaluate(()=>window.__sto.pending.findIndex(x=>x.path==='/api/base/money'));
  await answer(indexFinance,money(1012345));
  await page.getByRole('heading',{name:'Финансы'}).waitFor();
  await page.getByText(/10\s?123[,.]45/).first().waitFor();
  const pointsIndex=await page.evaluate(()=>window.__sto.pending.findIndex(x=>x.path==='/api/me/referral'));
  await reject(pointsIndex,'Баллы недоступны');
  await page.locator('details').first().locator('summary').click();
  await page.getByText('Не удалось проверить действующий лимит списания баллов').waitFor();
  await page.evaluate(()=>window.__sto.listeners.forEach(fn=>fn({type:'booking'})));
  await waitGet('/api/base/money',2);
  // A synchronous request registration precedes React's scheduled DOM commit.
  // Keep the new response unresolved and require the actual loading UI before
  // asserting that private stale amounts were removed. No fixed sleep.
  await page.getByRole('status').filter({hasText:'Загрузка…'}).waitFor({timeout:2000});
  assert(await page.getByText(/10\s?123[,.]45/).count()===0,
    'Stale payout visible during finance refresh');
  const financeSecond=await page.evaluate(()=>window.__sto.pending.findLastIndex(x=>x.path==='/api/base/money'));
  await reject(financeSecond,'Ошибка чтения реестра');
  await page.getByRole('alert').getByRole('button',{name:'Повторить загрузку'}).waitFor();
  await page.getByRole('button',{name:'Повторить загрузку'}).click();
  await waitGet('/api/base/money',3);
  const financeThird=await page.evaluate(()=>window.__sto.pending.findLastIndex(x=>x.path==='/api/base/money'));
  await answer(financeThird,money(200000));
  await page.getByRole('heading',{name:'Финансы'}).waitFor();
  await page.screenshot({path:'e2e/shots/sto-reliability/sto-finance-390.png',fullPage:true});

  // The existing finance screen must traverse older invoices without
  // misrepresenting a page filter as a filter of all historical records.
  const inv=(id,number,state)=>({id,number,state,status:state==='paid'?'closed':'invoiced',
    works:[],vehicle:null,client:'Синтетический клиент',amount:10000,discount:0,
    commission:500,commissionFull:500,points:0,payout:9500,invoicedAt:'2026-11-20T00:00:00Z'});
  const pageOne={...money(200000),totalCount:301,hasMore:true,nextBefore:'cursor-A',monthTimezone:'Europe/Moscow',
    items:[inv('new',7001,'awaiting')]};
  const pageTwo={...money(200000),totalCount:301,hasMore:false,nextBefore:null,monthTimezone:'Europe/Moscow',
    items:[inv('old',7002,'paid')]};
  await page.evaluate(()=>window.__sto.listeners.forEach(fn=>fn({type:'booking'})));
  await waitGet('/api/base/money',4);
  const lastIndex=path=>page.evaluate(path=>window.__sto.pending.findLastIndex(x=>x.path===path),path);
  await answer(await lastIndex('/api/base/money'),pageOne);
  await page.getByText('Счёт №7001',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Выплачено',exact:true}).click();
  await page.getByText('На этой странице нет счетов с выбранным статусом').waitFor();
  await page.getByText(/Фильтр применяется к текущей странице/).waitFor();
  // Two synchronous presses must advance only one cursor.
  await page.getByRole('button',{name:'Более ранние счета'}).evaluate(el=>{el.click();el.click();});
  const older='/api/base/money?before=cursor-A';
  await waitGet(older);
  await page.getByRole('status').filter({hasText:'Загрузка…'}).waitFor();
  assert(await page.getByText('Счёт №7001',{exact:true}).count()===0,'Old page remained during new read');
  await reject(await lastIndex(older),'Ошибка старой страницы');
  await page.getByRole('alert').getByRole('button',{name:'Повторить загрузку'}).click();
  await waitGet(older,2);
  await answer(await lastIndex(older),pageTwo);
  await page.getByText('Счёт №7002',{exact:true}).waitFor();
  await page.getByText(/Всего счетов: 301 · страница 2/).waitFor();
  assert(await page.getByRole('button',{name:'Более ранние счета'}).count()===0,'Final page offers a next cursor');
  await page.getByRole('button',{name:'Предыдущая страница'}).click();
  await waitGet('/api/base/money',5);
  await answer(await lastIndex('/api/base/money'),pageOne);
  await page.getByText(/Всего счетов: 301 · страница 1/).waitFor();
  await page.getByRole('button',{name:'Все',exact:true}).click();
  await page.getByText('Счёт №7001',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Более ранние счета'}).click();
  await waitGet(older,3);
  const staleFinance=await lastIndex(older);
  // Route departure invalidates the pending read. The original account
  // remains in use for the existing search-preference regression below.
  await change('search');
  await answer(staleFinance,pageTwo);
  await page.getByRole('heading',{name:'Найти рембазу'}).waitFor();
  assert(await page.getByText('Счёт №7002',{exact:true}).count()===0,'Late finance page leaked into another screen');

  // Search preferences are scoped by actual identity and fully validated.
  await change('search');
  await page.getByRole('heading',{name:'Найти рембазу'}).waitFor();
  await page.getByRole('button',{name:'Электрика'}).click();
  const saved=await page.evaluate(()=>({
    own:localStorage.getItem('traksos.svcsearch.v2:sto-B'),
    legacy:localStorage.getItem('traksos.svcsearch')
  }));
  const parsed=JSON.parse(saved.own);
  assert(parsed.need==='electric' && Array.isArray(parsed.cond) &&
    parsed.radius===50 && parsed.sort==='near' && parsed.place==='gps',
    'Corrupted preferences were not normalized: '+saved.own);
  assert(saved.legacy.includes('engine'),
    'Shared legacy preferences were modified or migrated into new user');
  await change(undefined,'sto-C');
  // Heading already exists in the old account; wait for the actual new
  // React identity AND the new account's non-selected service filter.
  await page.waitForFunction(()=>window.__sto.me?.id==='sto-C' &&
    [...document.querySelectorAll('button')].some(button=>
      button.textContent?.trim()==='Электрика' &&
      button.getAttribute('aria-pressed')==='false'));
  assert(await page.getByRole('button',{name:'Электрика'}).getAttribute('aria-pressed')==='false',
    'Old user search choice leaked into the new account');

  // Booking route switch must immediately discard a previous customer's
  // question and typed private answer, even if the old GET resolves late.
  await page.evaluate(()=>{window.__sto.changeBooking('booking-1');window.__sto.changeView('booking');});
  await waitGet('/api/bookings/booking-1');
  const oldBooking=await page.evaluate(()=>window.__sto.pending.findIndex(x=>x.path==='/api/bookings/booking-1'));
  await answer(oldBooking,booking('первой записи','booking-1'));
  await page.getByText('Уточнение для первой записи').waitFor();
  assert(await page.getByText('Ночной приём по согласованию',{exact:true}).count()===0,
    'Night agreement appeared without server capability');
  await page.getByPlaceholder('Ответ сервису').fill('Частный ответ первого заказа');
  await page.evaluate(()=>window.__sto.changeBooking('booking-2'));
  await waitGet('/api/bookings/booking-2');
  await page.getByRole('status').filter({hasText:'Загрузка…'}).waitFor({timeout:2000});
  assert(await page.getByText('Уточнение для первой записи').count()===0,
    'Old booking shown after route switch');
  const nextBooking=await page.evaluate(()=>window.__sto.pending.findIndex(x=>x.path==='/api/bookings/booking-2'));
  await answer(nextBooking,booking('второй записи','booking-2'));
  await page.getByText('Уточнение для второй записи').waitFor();
  assert(await page.getByPlaceholder('Ответ сервису').inputValue()==='',
    'New booking inherited the previous private answer');
  await page.screenshot({path:'e2e/shots/sto-reliability/sto-booking-390.png',fullPage:true});

  // The user can answer the real booking form once; a pending response must
  // never be submitted a second time from rapid presses.
  assert(await page.getByPlaceholder('Ответ сервису').getAttribute('maxlength')==='500','Client answer must match API limit');
  await page.getByPlaceholder('Ответ сервису').fill(' ');
  assert(await page.getByRole('button',{name:'Ответить'}).isDisabled(),'Blank answer can submit');
  await page.getByPlaceholder('Ответ сервису').fill('Подтверждаю данные по грузовику');
  await page.getByRole('button',{name:'Ответить'}).click();
  await page.waitForFunction(()=>window.__sto.pending.some(x=>x.path==='/api/bookings/booking-2/answer'));
  assert(await page.evaluate(()=>window.__sto.pending.filter(
    x=>x.path==='/api/bookings/booking-2/answer').length)===1,
    'Duplicate booking answer POST');
  const indexAnswer=await page.evaluate(()=>window.__sto.pending.findIndex(
    x=>x.path==='/api/bookings/booking-2/answer'));
  await answer(indexAnswer,{...booking('второй записи','booking-2'),status:'expected',statusName:'Ожидаем'});
  await page.getByText(/^Сервис ждёт вас · /).waitFor();
  await page.getByText('Опаздываете или передумали — отмените запись, чтобы место отдали другим.',{exact:true}).waitFor();
  await page.getByText('Точные координаты не указаны. Уточните въезд у СТО.',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Скопировать адрес',exact:true}).waitFor();

  // A lost response must reread this exact station booking and fence any replay.
  await change('request');
  await page.getByText(/Новый запрос · №6005 · поступил/).waitFor();
  await page.getByRole('button',{name:'Готовы принять'}).click();
  await page.getByRole('button',{name:'Отправить клиенту'}).click();
  await page.waitForFunction(()=>window.__sto.pending.some(x=>x.path==='/api/base/bookings/request-1/respond'));
  const responded=await page.evaluate(()=>window.__sto.pending.filter(
    x=>x.path==='/api/base/bookings/request-1/respond')
    .map(x=>({path:x.path,body:x.body})));
  assert(responded.length===1 && responded[0].body.action==='accept',
    'Accept did not use the single existing station response API');
  const firstResponse=await page.evaluate(()=>window.__sto.pending.findIndex(
    x=>x.path==='/api/base/bookings/request-1/respond'));
  await reject(firstResponse,'Потеря ответа сервиса');
  const exactPath='/api/bookings/request-1';
  const retryAfterRead=page.getByRole('button',{name:'Сверить состояние записи',exact:true});
  const answerExact=async(value,attempt)=>{
    await page.waitForFunction(({path,n})=>window.__sto.pending.filter(x=>x.path===path).length===n,{path:exactPath,n:attempt});
    const ix=await page.evaluate(path=>window.__sto.pending.findLastIndex(x=>x.path===path),exactPath);
    assert(await page.getByRole('button',{name:'Отправить клиенту'}).isDisabled(),'same write became available before confirm');
    await answer(ix,value);
  };
  await answerExact({id:'another',status:'expected',mine:true},1);
  await page.getByText('Изменение не подтверждено. Повторная отправка заблокирована; можно перечитать запись.',{exact:true}).waitFor();
  await retryAfterRead.press('Enter');
  await answerExact({id:'request-1',status:'new',mine:true},2);
  await page.getByText('Изменение не подтверждено. Повторная отправка заблокирована; можно перечитать запись.',{exact:true}).waitFor();
  await retryAfterRead.press('Enter');
  await answerExact({id:'request-1',status:'expected',mine:true},3);
  await page.waitForFunction(()=>window.__sto.done===1);
  await page.getByText('Сервер подтвердил новое состояние записи. Это не подтверждение доставки уведомления.',{exact:true}).waitFor();
  assert(await page.evaluate(()=>window.__sto.pending.filter(
    x=>x.path==='/api/base/bookings/request-1/respond').length)===1,
    'A lost station response must never be auto-replayed');
  // #432 / #834-3: verification is independent of map publication, and
  // a failed GET never turns an existing editor into a new station form.
  let readCount=await page.evaluate(()=>window.__sto.pending.filter(x=>x.method==='GET'&&x.path==='/api/base').length);
  const writeCount=await page.evaluate(()=>window.__sto.pending.filter(x=>x.method!=='GET').length);
  await change('setup');
  const snapshot=(verification)=>({ ...center('СТО проверка CI'),center:{
    ...center('СТО проверка CI').center,verification,inn:'',lat:null,lng:null,
    brands:[],staff:{},conditions:[],closed_days:[],public_map_opt_in:false,
    public_map_location_verified_at:null
  }});
  const readStatus=async data=>{
    await waitGet('/api/base',++readCount);
    await answer(await baseIndex(readCount),snapshot(data));
  };
  await readStatus('approved');
  const verification=page.getByRole('region',{name:'Статус проверки СТО'});
  await verification.getByText('СТО проверена',{exact:true}).waitFor();
  await page.getByText('Для публикации координаты и адрес въезда должен подтвердить модератор.',{exact:true}).waitFor();
  const refresh=verification.getByRole('button',{name:'Обновить статус проверки'});
  const name=page.getByRole('textbox',{name:'Название',exact:true});
  await name.fill('Несохранённое название CI');
  await refresh.click();
  await verification.getByText('Проверяем актуальный статус…',{exact:true}).waitFor();
  assert(await verification.locator('.pill.good').count()===0,'Old verification shown as current during read');
  assert(await page.getByRole('button',{name:'Сохранить',exact:true}).isDisabled(),'Save enabled while checking');
  await waitGet('/api/base',++readCount);
  await reject(await baseIndex(readCount),'Учебный сбой чтения');
  await verification.getByText('Не удалось подтвердить актуальный статус проверки',{exact:true}).waitFor();
  assert(await verification.locator('.pill.good').count()===0,'Old verification shown as current after error');
  assert(await page.getByRole('button',{name:'Сохранить и пройти проверку',exact:true}).count()===0,'Existing station rendered as new after error');
  assert(await name.inputValue()==='Несохранённое название CI','Draft lost on failed status read');
  for(const [width,height,status,label] of [[320,568,'rejected','Проверка СТО не пройдена'],[390,844,'pending','СТО ожидает проверки'],[568,320,'unknown','Статус проверки уточняется'],[1440,900,'approved','СТО проверена']]){
    await page.setViewportSize({width,height});
    await refresh.click();
    await readStatus(status);
    await verification.getByText(label,{exact:true}).waitFor();
    assert(await name.inputValue()==='Несохранённое название CI','Status read overwrote the unsaved draft');
    assert(await verification.locator('.pill.good').count()===(status==='approved'?1:0),'Incorrect verified style');
  }
  assert(await page.evaluate(()=>window.__sto.pending.filter(x=>x.method!=='GET').length)===writeCount,'Status reads caused writes');
  assert(jsErrors.length===0,'Browser JavaScript errors: '+jsErrors.join('; '));
  console.log('PASS STO: station + booking + finance + search, session/route isolation, queued responses, retry and no duplicate writes');
}finally{await browser.close()}
