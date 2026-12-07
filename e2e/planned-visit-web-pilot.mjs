// Actual client calendar + planned-intent panel; synthetic local API only.
// Run after integration: node e2e/planned-visit-web-pilot.mjs
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const stubs={
 '../api.ts':`
 export function onEvent(){return ()=>{};}
 export function get(path){return window.__planned.get(path);}
 export function post(path,body){return window.__planned.post(path,body);}
 `,
 '../ui.tsx':`export function go(){};export function Loading(){return <span role="status">Загрузка</span>;}`,
 '../dict.ts':`export const SERVICES={diag:{name:'Диагност'},electric:{name:'Электрик'}};`,
 './base.tsx':`export const NEEDS={};`
};
const bundle=await build({stdin:{sourcefile:'planned-visit-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {ClientCalendar} from './web/src/screens/clientCalendar.tsx';
 const root='/api/planned-visits/intents';
 const vehicle={id:'synthetic-car',brand:'DAF',model:'XF'};
 const rows=[],calls=[];let lostCreate=true,lostDecision=true;
 window.__planned={calls,async get(path){
   if(path==='/api/vehicles')return [vehicle];
   if(path.startsWith('/api/client/calendar'))return {items:[],truncated:false};
   if(path.startsWith(root+'?')){
     const q=new URLSearchParams(path.split('?')[1]),status=q.get('status');
     return {kind:'planned_intents',page:Number(q.get('page')),pageSize:30,hasMore:false,items:rows.filter(r=>status==='all'||r.status===status)};
   }
   throw Error('Unexpected read '+path);
 },async post(path,body){
   calls.push({path,body});
   if(path===root){
     if(!rows.length)rows.push({id:'intent-a',vehicle_id:body.vehicleId,brand:'DAF',model:'XF',service:body.service,starts_at:body.startsAt,ends_at:body.endsAt,status:'awaiting_owner',version:1,submitted_by_me:true,requested_start_passed:false});
     if(lostCreate){lostCreate=false;throw Error('Соединение прервано после сохранения');}
     return {kind:'planned_intent',id:'intent-a',status:rows[0].status,version:rows[0].version};
   }
   if(path===root+'/intent-a/decision'){
     if(rows[0].version===body.version){rows[0].status=body.allow?'owner_allowed':'rejected';rows[0].version++;}
     if(lostDecision){lostDecision=false;throw Error('Соединение прервано после решения');}
     return {kind:'planned_intent',id:'intent-a',status:rows[0].status,version:rows[0].version};
   }
   throw Error('Unexpected write '+path);
 }};
 const app=createRoot(document.getElementById('root'));
 window.__render=(enabled,owner)=>app.render(<ClientCalendar key={String(enabled)+':'+String(owner)} userId="synthetic" date="2099-12-07" as="client" period="day" plannedVisitPilotEnabled={enabled} plannedVisitOwner={owner}/>);
 window.__render(false,true);
 `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'planned-pilot-mock',setup(b){
 b.onResolve({filter:/./},a=>Object.prototype.hasOwnProperty.call(stubs,a.path)?{path:a.path,namespace:'planned-stub'}:undefined);
 b.onLoad({filter:/./,namespace:'planned-stub'},a=>({contents:stubs[a.path],loader:a.path.endsWith('.tsx')?'tsx':'js',resolveDir:process.cwd()}));
}}]});
const browser=await chromium.launch();
try{
 for(const width of [1440,390]){
  const page=await browser.newPage({viewport:{width,height:900}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://planned.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div></body></html>'}));
  await page.goto('https://planned.test/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  await page.getByRole('heading',{name:'Календарь',exact:true}).waitFor();
  assert.equal(await page.getByRole('region',{name:'Плановые обращения'}).count(),0);
  await page.evaluate(()=>window.__render(true,false));
  const panel=page.getByRole('region',{name:'Плановые обращения'});
  await panel.getByLabel('Машина').locator('option[value="synthetic-car"]').waitFor({state:'attached'});
  await panel.getByLabel('Машина').selectOption('synthetic-car');
  await panel.getByLabel('Начало желаемого интервала (МСК)').fill('2099-12-07T11:00');
  await panel.getByLabel('Конец желаемого интервала (МСК)').fill('2099-12-07T13:00');
  await panel.getByRole('button',{name:'Сохранить предварительное обращение'}).click();
  await panel.getByText('Соединение прервано после сохранения',{exact:true}).waitFor();
  await panel.getByRole('button',{name:'Повторить тот же запрос'}).click();
  await panel.getByText('Предварительное обращение сохранено. Выезд ещё не согласован.').waitFor();
  await panel.getByText('Ожидает решения владельца',{exact:true}).last().waitFor();
  assert.equal(await panel.getByRole('button',{name:'Разрешить планирование'}).count(),0);
  const calls=await page.evaluate(()=>window.__planned.calls);
  assert.equal(calls.length,2);assert.deepEqual(calls[0],calls[1]);assert.equal(calls[0].path,'/api/planned-visits/intents');
  assert.equal(calls[0].body.startsAt,'2099-12-07T08:00:00.000Z');
  assert.equal(calls[0].body.endsAt,'2099-12-07T10:00:00.000Z');
  await page.evaluate(()=>window.__render(true,true));
  await panel.getByRole('button',{name:'Разрешить планирование'}).click();
  await panel.getByRole('button',{name:'Повторить то же решение'}).waitFor();
  await panel.getByRole('button',{name:'Повторить то же решение'}).click();
  await panel.getByText('Разрешено планирование. Брони пока нет.').waitFor();
  const all=await page.evaluate(()=>window.__planned.calls);assert.equal(all.length,4);assert.deepEqual(all[2],all[3]);
  assert.deepEqual(errors,[]);
  await page.close();
 }
 console.log('PASS planned visit web pilot: 1440/390, default-off, driver request and owner decision with lost-response exact retries, no order/charge');
}finally{await browser.close();}
