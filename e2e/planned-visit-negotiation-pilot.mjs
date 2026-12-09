// Synthetic isolated browser acceptance for existing calendar mount points.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const stubs={
 '../api.ts':`export function onEvent(fn){return window.__pilot.subscribe(fn)};export function get(path){return window.__pilot.get(path)};export function post(path,body){return window.__pilot.post(path,body)};`,
 '../ui.tsx':`export function go(){};export function Loading(){return <span role="status">Загрузка</span>}`,
 '../dict.ts':`export const SERVICES={diag:{name:'Диагност'}};`,
 './base.tsx':`export const NEEDS={};`
};
const bundle=await build({stdin:{sourcefile:'planned-negotiation-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {ClientCalendar} from './web/src/screens/clientCalendar.tsx';
 const root='/api/planned-visits/negotiations',intentId='00000000-0000-4000-8000-000000000001',id='00000000-0000-4000-8000-000000000002',performerId='00000000-0000-4000-8000-000000000003';
 const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
 let row=null, quote=null, scope=null, price=null, lostSelect=true, lostCandidates=true;const calls=[],listeners=new Set();let negotiationReads=0;
 window.__pilot={calls,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)},emit(event){for(const fn of listeners)fn(event)},get negotiationReads(){return negotiationReads},async get(path){
  if(path==='/api/vehicles')return [{id:'car',brand:'DAF',model:'XF'}];
  if(path.includes('/calendar?'))return {items:[],truncated:false};
  if(path.startsWith('/api/planned-visits/intents?'))return {kind:'planned_intents',page:1,pageSize:30,hasMore:false,items:[{id:intentId,vehicle_id:'car',brand:'DAF',model:'XF',service:'diag',starts_at:startsAt,ends_at:endsAt,status:'owner_allowed',version:2,submitted_by_me:true,requested_start_passed:false}]};
  if(path===root+'/candidates/'+intentId){if(lostCandidates){lostCandidates=false;throw Error('Временная ошибка чтения');}return {kind:'planned_known_candidates',intentId,items:row?[]:[{id:performerId,name:'Тестовый мастер',kind:'master',favorite:true}],truncated:false,availabilityVerified:false};}
  if(path.startsWith(root+'/'+id+'/checkout-readiness?'))return {kind:'planned_checkout_readiness',reservationId:id,version:row.version,priceId:price.priceId,blockers:['financial_consent_required','live_payment_unavailable','scheduled_checkout_unreleased'],driverOrigin:false,approvalReason:null,checkedAt:'2099-12-07T06:00:00Z',canCreateOrder:false,bookingConfirmed:false,orderCreated:false,financialConsent:false,livePaymentReady:false};
  if(path.startsWith(root+'/'+id+'/price?'))return price??{kind:'planned_price_empty',reservationId:id,version:row.version,scopeId:scope.scopeId,limits:{usual:100000,floor:85000,ceil:130000},hour:200000,minPrep:20};
  if(path.startsWith(root+'/'+id+'/scope?'))return scope??{kind:'planned_scope_empty',reservationId:id,version:row.version};
  if(path.startsWith(root+'?')){negotiationReads++;const q=new URLSearchParams(path.split('?')[1]);return {kind:'planned_negotiations',page:Number(q.get('page')),pageSize:30,hasMore:false,items:row?[{...row,side:q.get('side'),service:'diag'}]:[]};}
  throw Error('Unexpected read '+path);
 },async post(path,body){
  calls.push({path,body});
  if(path===root){row={kind:'planned_negotiation',id,intentId,performerId,status:'proposed',version:1,startsAt,endsAt,requestedStartsAt:startsAt,requestedEndsAt:endsAt,bookingConfirmed:false,orderCreated:false};return row;}
  if(path===root+'/'+id+'/select'){
   if(row.version===body.version)row={...row,status:'selected',version:2,startsAt:body.startsAt,endsAt:body.endsAt};
   if(lostSelect){lostSelect=false;throw Error('Ответ потерян после записи');}
   return row;
  }
  if(path===root+'/'+id+'/estimate'){
   quote={kind:'planned_estimate',reservationId:id,quoteId:'00000000-0000-4000-8000-000000000004',version:row.version,snapshot:{site:body.site,service:'diag',startsAt:row.startsAt,currency:'RUB',unit:'kopecks',tariff:{zoneId:body.site.zoneId,zoneName:'СПб',km:0,roadKm:0,base:100000,road:0,callOut:100000,hour:200000,night:false,group:false},feePct:5,clientFee:5000,callOutWithFee:105000,preliminary:true,includesWork:false,includesParts:false,financialConsent:false},financialConsent:false,bookingConfirmed:false,orderCreated:false};return quote;
  }
  if(path===root+'/'+id+'/estimate/acknowledge'){if(body.quoteId!==quote.quoteId)throw Error('wrong quote');return {...quote,kind:'planned_estimate_ack',acknowledged:true};}
  if(path===root+'/'+id+'/scope'){
   if(body.quoteId!==quote.quoteId)throw Error('wrong quote');
   scope={kind:'planned_scope',reservationId:id,version:row.version,scopeId:'00000000-0000-4000-8000-000000000005',quoteId:quote.quoteId,description:body.description,decision:'pending',snapshot:quote.snapshot,capacity:{overlap:false,activeJob:false,availabilityVerified:false,slotReserved:false},financialConsent:false,bookingConfirmed:false,orderCreated:false};return scope;
  }
  if(path===root+'/'+id+'/scope/decision'){if(body.scopeId!==scope.scopeId)throw Error('wrong scope');scope={...scope,decision:body.accept?'accepted':'declined'};return scope;}
  if(path===root+'/'+id+'/price'){
   if(body.scopeId!==scope.scopeId)throw Error('wrong scope');
   const b=body.buffers,fee=Math.round(body.callOut*5/100);
   price={kind:'planned_price',reservationId:id,version:row.version,priceId:'00000000-0000-4000-8000-000000000006',reviewed:false,proposal:{scopeId:scope.scopeId,quoteId:quote.quoteId,service:'diag',currency:'RUB',unit:'kopecks',workIncluded:false,partsIncluded:false,limits:{usual:100000,floor:85000,ceil:130000},minPrep:20,feePct:5,interval:{startsAt:new Date(Date.parse(row.startsAt)-(b.prepMinutes+b.travelMinutes)*60000).toISOString(),endsAt:new Date(Date.parse(row.endsAt)+b.afterMinutes*60000).toISOString(),...b},amount:{callOut:body.callOut,hour:200000,clientFee:fee,callOutWithFee:body.callOut+fee}},capacity:{overlap:false,activeJob:false,availabilityVerified:false,slotReserved:false},financialConsent:false,bookingConfirmed:false,orderCreated:false};return price;
  }
  if(path===root+'/'+id+'/price/review'){if(body.priceId!==price.priceId)throw Error('wrong price');price={...price,reviewed:true};return price;}
  if(path===root+'/'+id+'/cancel'){row={...row,status:'cancelled',version:3};return row;}
  throw Error('Unexpected write '+path);
 }};
 const app=createRoot(document.getElementById('root'));
 window.__render=(side,enabled)=>app.render(<ClientCalendar key={side+':'+enabled} userId={side} as={side==='owner'?'client':'performer'} date="2099-12-07" period="day" plannedVisitPilotEnabled={enabled} plannedVisitOwner={side==='owner'} plannedVisitNegotiationEnabled={enabled}/>);
 window.__render('owner',false);
 `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'planned-negotiation-stubs',setup(b){
 b.onResolve({filter:/./},a=>Object.prototype.hasOwnProperty.call(stubs,a.path)?{path:a.path,namespace:'pilot-stub'}:undefined);
 b.onLoad({filter:/./,namespace:'pilot-stub'},a=>({contents:stubs[a.path],loader:a.path.endsWith('.tsx')?'tsx':'js',resolveDir:process.cwd()}));
}}]});
const browser=await chromium.launch();
try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://negotiation.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div></body></html>'}));
  await page.goto('https://negotiation.test/');await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('heading',{name:'Календарь',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Согласование выездов'}).count(),0);
  await page.evaluate(()=>window.__render('owner',true));
  await page.getByRole('button',{name:'Выбрать знакомого мастера'}).click();
  await page.getByRole('button',{name:'Повторить загрузку исполнителей'}).click();
  await page.getByText(/Желаемый интервал:.*не бронь и не списание/).waitFor();
  await page.getByRole('button',{name:'Закрыть выбор исполнителя'}).click();
  await page.getByRole('button',{name:'Выбрать знакомого мастера'}).click();
  await page.getByLabel('Исполнитель',{exact:true}).selectOption({label:'Тестовый мастер · избранный'});
  await page.getByRole('button',{name:'Предложить время мастеру'}).click();
  const panel=page.getByRole('region',{name:'Согласование выездов'});
  await panel.getByText('Ожидает ответа мастера',{exact:true}).waitFor();
  await panel.getByText('Мастер ещё не ответил',{exact:true}).waitFor();
  await panel.getByText(/Исполнитель №/).waitFor();
  assert.equal(await panel.getByText(/^Предложение:/).count(),0);
  await page.evaluate(()=>window.__render('performer',true));
  await panel.getByRole('heading',{name:'Запросы на плановые выезды'}).waitFor();
  await panel.getByLabel('Начало предложения (МСК)').fill('2099-12-07T12:00');
  await panel.getByLabel('Конец предложения (МСК)').fill('2099-12-07T11:00');
  await panel.getByText('Конец должен быть позже начала.').waitFor();
  assert.equal(await panel.getByRole('button',{name:'Предложить это время'}).isDisabled(),true);
  await panel.getByLabel('Конец предложения (МСК)').fill('2099-12-09T13:00');
  await panel.getByText('Интервал не должен превышать 48 часов.').waitFor();
  await panel.getByLabel('Конец предложения (МСК)').fill('2099-12-07T14:00');
  await panel.getByRole('button',{name:'Предложить это время'}).click();
  await panel.getByRole('button',{name:'Повторить действие'}).click();
  await panel.getByText('Предложение времени сохранено. Брони нет.').waitFor();
  const calls=await page.evaluate(()=>window.__pilot.calls);assert.equal(calls.length,3);assert.deepEqual(calls[1],calls[2]);
  assert.equal(calls[1].body.startsAt,'2099-12-07T09:00:00.000Z');
  await page.evaluate(()=>window.__render('owner',true));
  await panel.getByText('Мастер предложил время — не бронь',{exact:true}).waitFor();
  assert.equal(await panel.getByRole('button',{name:'Предложить это время'}).count(),0);
  await panel.getByText('Другое время',{exact:true}).waitFor();
  const reads=await page.evaluate(()=>window.__pilot.negotiationReads);
  await page.evaluate(()=>window.__pilot.emit({type:'reservation'}));
  await page.waitForFunction(previous=>window.__pilot.negotiationReads>previous,reads);
  await panel.getByText('Мастер предложил время — не бронь',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Рассчитать стоимость выезда'}).click();
  const cost=panel.getByRole('region',{name:'Предварительная стоимость'});
  await cost.getByLabel('Адрес выезда').fill('Санкт-Петербург, тестовый адрес');
  await cost.getByRole('button',{name:'Получить расчёт'}).click();
  await cost.getByText('Выезд со сбором:',{exact:false}).waitFor();
  await cost.getByRole('button',{name:'Ознакомился с расчётом'}).click();
  await cost.getByText('Ознакомление с расчётом подтверждено. Брони, заказа и оплаты нет.').waitFor();
  await cost.getByLabel('Адрес выезда').fill('Санкт-Петербург, другой адрес');
  assert.equal(await cost.getByText('Ознакомление с расчётом подтверждено. Брони, заказа и оплаты нет.').count(),0);
  await cost.getByRole('button',{name:'Получить расчёт'}).click();
  await cost.getByRole('button',{name:'Ознакомился с расчётом'}).click();
  await cost.getByLabel('Описание работ').fill('Проверить электрооборудование');
  await cost.getByRole('checkbox',{name:'Передать выбранному мастеру адрес, описание и полный расчёт, включая сервисный сбор'}).check();
  await cost.getByRole('button',{name:'Передать условия мастеру'}).click();
  const terms=panel.getByRole('region',{name:'Условия планового выезда'});
  await terms.getByText('Ожидается решение мастера',{exact:true}).waitFor();
  await page.evaluate(()=>window.__render('performer',true));
  await terms.getByText('Работы: Проверить электрооборудование',{exact:true}).waitFor();
  await terms.getByRole('button',{name:'Согласен с предварительными условиями'}).click();
  await terms.getByText('Мастер согласился с предварительными условиями',{exact:true}).waitFor();
  const pricing=terms.getByRole('region',{name:'Цена и интервал с буферами'});
  await pricing.getByLabel('Цена выезда, ₽').fill('1000');
  await pricing.getByLabel('Сборы, минут (не менее 20)').fill('20');
  await pricing.getByLabel('Дорога до машины, минут').fill('30');
  await pricing.getByLabel('Запас после работ, минут').fill('20');
  await pricing.getByRole('button',{name:'Предложить цену и интервал'}).click();
  await pricing.getByText('Предложенный интервал с буферами:',{exact:false}).waitFor();
  await page.evaluate(()=>window.__render('owner',true));
  await terms.getByText('Мастер согласился с предварительными условиями',{exact:true}).waitFor();
  await pricing.getByRole('button',{name:'Ознакомился с ценой и интервалом'}).click();
  await pricing.getByText('Владелец ознакомился с ценой и интервалом. Брони, заказа и оплаты нет.',{exact:true}).waitFor();
  await pricing.getByRole('button',{name:'Проверить готовность оформления'}).click();
  const readiness=pricing.getByRole('region',{name:'Готовность оформления'});
  await readiness.getByText('Реальная оплата пока недоступна.',{exact:true}).waitFor();
  await readiness.getByText('Оформление планового заказа ещё не открыто.',{exact:true}).waitFor();
  assert.equal(await readiness.getByRole('button',{name:'Оплатить'}).count(),0);
  await panel.getByLabel('Причина отмены').fill('Работа не требуется');
  await panel.getByRole('button',{name:'Отменить переговоры'}).click();
  await panel.getByText('Отмена подтверждена.').waitFor();
  await panel.getByText('Переговоры отменены',{exact:true}).waitFor();
  assert.deepEqual(errors,[]);await page.close();
 }
 console.log('PASS planned negotiation pilot: 1440/390 owner to performer, exact retry, no confirmed booking');
}finally{await browser.close();}
