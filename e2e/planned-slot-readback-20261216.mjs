import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
const stubs={
 '../api.ts':`export function getSessionEpoch(){return 0};export function onEvent(fn){return window.__stand.subscribe(fn)}
 export function get(path){return window.__stand.get(path)};export function post(path,body){return window.__stand.post(path,body)};`,
 '../ui.tsx':`export function Loading(){return <span role="status">Загрузка</span>}`,
 '../dict.ts':`export const SERVICES={diag:{name:'Диагностика'}};`,
 './plannedVisitScopePanel.tsx':`export function PlannedVisitScopePanel(){return null;}`
};
const bundle=await build({stdin:{sourcefile:'planned-slot-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {PlannedNegotiationPanel} from './web/src/screens/plannedVisitNegotiationPanel.tsx';
 const route='/api/planned-visits/negotiations';
 const id='00000000-0000-4000-8000-000000000001',intentId='00000000-0000-4000-8000-000000000002',performerId='00000000-0000-4000-8000-000000000003';
 const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
 let row={kind:'planned_negotiation',id,intentId,performerId,version:1,status:'proposed',
  startsAt,endsAt,requestedStartsAt:startsAt,requestedEndsAt:endsAt,bookingConfirmed:false,orderCreated:false};
 let checks=0,release=null;const writes=[],listeners=new Set();
 window.__stand={writes,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn)}, get checks(){return checks},
  release(){if(release)release();},
  async get(path){
   if(path.startsWith(route+'?')){
    const q=new URLSearchParams(path.split('?')[1]);return {kind:'planned_negotiations',page:Number(q.get('page')),
     pageSize:30,hasMore:false,items:[{...row,side:q.get('side'),service:'diag'}]};
   }
   if(path===route+'/'+id+'/time-check?version=2'){
    const call=++checks;
    if(call===4)await new Promise(r=>{release=r;});
    return {kind:'planned_time_check',reservationId:id,version:call===1?1:row.version,
     startsAt:row.startsAt,endsAt:row.endsAt,checkedAt:'2099-12-07T06:00:00Z',
     overlap:call===2,activeJob:call===2,availabilityVerified:false,slotReserved:false};
   }
   throw Error('Unexpected read');
  },
  async post(path,body){
   if(path!==route+'/'+id+'/select')throw Error('Unexpected write');
   writes.push(body);
   if(writes.length===1)throw Object.assign(Error('Время занято'),{status:409,code:'reservation_overlap'});
   if(writes.length===2){row={...row,status:'selected',version:2,startsAt:body.startsAt,endsAt:body.endsAt};throw Error('Ответ потерян после записи');}
   return row;
  }};
 const app=createRoot(document.getElementById('root'));
 window.__render=side=>app.render(<PlannedNegotiationPanel key={side} side={side} userId={side}/>);
 window.__render('performer');
 `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'planned-slot-stubs',setup(b){
 b.onResolve({filter:/./},a=>Object.prototype.hasOwnProperty.call(stubs,a.path)?{path:a.path,namespace:'pilot-stub'}:undefined);
 b.onLoad({filter:/./,namespace:'pilot-stub'},a=>({contents:stubs[a.path],loader:a.path.endsWith('.tsx')?'tsx':'js',resolveDir:process.cwd()}));
}}]});
const browser=await chromium.launch();
try{
 for(const [width,height] of [[1440,900],[390,844]]){
  const context=await browser.newContext(width<500?{...devices['Pixel 7'],viewport:{width,height},serviceWorkers:'block'}:{viewport:{width,height}});
  try{
   const page=await context.newPage();page.setDefaultTimeout(7500);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.route('https://negotiation.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'}));
   await page.goto('https://negotiation.test/');await page.addScriptTag({content:bundle.outputFiles[0].text});
   const panel=page.getByRole('region',{name:'Согласование выездов'});
   const start=panel.getByLabel('Начало предложения (МСК)'),end=panel.getByLabel('Конец предложения (МСК)');
   const send=panel.getByRole('button',{name:'Предложить это время'});
   await start.waitFor();
   assert.equal(await panel.getByRole('region',{name:'Проверка предложенного интервала'}).count(),0);
   await start.fill('2099-12-07T12:00');await end.fill('2099-12-07T14:00');await send.click();
   await panel.getByText('Этот интервал пересекается с подтверждённой записью. Выберите другое время.').waitFor();
   assert.equal(await start.inputValue(),'2099-12-07T12:00');
   assert.equal(await end.isEnabled(),true);
   assert.equal(await panel.getByRole('button',{name:'Повторить действие'}).count(),0);
   await start.fill('2099-12-07T12:30');await send.click();
   await panel.getByRole('button',{name:'Повторить действие'}).click();
   await panel.getByText('Предложение времени сохранено. Брони нет.').waitFor();
   const writes=await page.evaluate(()=>window.__stand.writes);
   assert.equal(writes.length,3);assert.deepEqual(writes[1],writes[2]);
   assert.equal(writes[1].startsAt,'2099-12-07T09:30:00.000Z');
   await page.evaluate(()=>window.__render('owner'));
   const check=panel.getByRole('region',{name:'Проверка предложенного интервала'});
   const inspect=check.getByRole('button',{name:'Проверить пересечения в календаре'});
   await inspect.click();
   await check.getByRole('alert').getByText(/не подтверждена/).waitFor();
   assert.equal(await check.getByText(/не забронировано/).count(),0);
   await inspect.click();await check.getByText(/Есть пересечение.*сейчас открыт выезд.*Время не забронировано/).waitFor();
   await inspect.click();await check.getByText(/Подтверждённых пересечений.*Время не забронировано/).waitFor();
   await inspect.click();await page.waitForFunction(()=>window.__stand.checks===4);
   await page.evaluate(()=>{window.dispatchEvent(new Event('traksos-auth-session-change'));window.__stand.release();});
   await inspect.waitFor();assert.equal(await check.getByRole('status').count(),0);
   assert.deepEqual(errors,[]);
  }finally{await context.close();}
 }
 console.log('PASS planned slot conflicts and protected exact time readback at 1440 and 390');
}finally{await browser.close();}
