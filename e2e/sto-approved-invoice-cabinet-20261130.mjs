// Actual booking cabinet and revision panel, synthetic isolated transport only.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const apiStub=`
export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
export const getToken=()=>window.__sto.me?'synthetic-'+window.__sto.me.id:null;
export const requests=()=>window.__sto.pending;
export function get(path) {
  return new Promise((resolve,reject)=>{
    window.__sto.pending.push({method:'GET',path,resolve,reject});
  });
}
export function post(path,body) {
  return new Promise((resolve,reject)=>{
    window.__sto.pending.push({method:'POST',path,body,resolve,reject});
  });
}
export const put=post;
export const rub=n=>((n??0)/100).toLocaleString('ru-RU')+' ₽';
export const fmtTime=s=>String(s);
export function onEvent(callback){
  window.__sto.listeners.add(callback);
  return ()=>window.__sto.listeners.delete(callback);
}
`;
const uiStub=`
import React from 'react';
export const useMe=()=>({me:window.__sto.me,reload:async()=>{},mode:window.__sto.mode});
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
export function RubInput({value,onChange}){return React.createElement('input',{
  'aria-label':'Денежная сумма',value:value??'',onChange:e=>onChange(Number(e.target.value)||null)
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

const id='12345678-1234-4234-8234-123456789012';
const bundled=await build({
 stdin:{contents:`
  import React,{useState} from 'react';
  import {createRoot} from 'react-dom/client';
  import {BaseCar,BookingPage} from './web/src/screens/base.tsx';
  function App(){
    const [view,setView]=useState('legacy');
    window.__sto.mode=view==='client'?'client':'service';
    window.__sto.me={id:view,roles:[window.__sto.mode],owner_id:null};
    window.__sto.switchView=setView;
    const Page=view==='client'?BookingPage:BaseCar;
    return <Page key={view} id="${id}"/>;
  }
  createRoot(document.getElementById('root')).render(<App/>);
 `,sourcefile:'sto-approved-cabinet.tsx',resolveDir:process.cwd(),loader:'tsx'},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'isolated-cabinet',setup(b){
  b.onResolve({filter:/./},a=>{
    if((a.importer.endsWith('/web/src/screens/base.tsx')||a.importer.endsWith('/web/src/screens/stoRepairRevisionPanel.tsx'))&&Object.hasOwn(stubs,a.path))
      return {path:a.path,namespace:'sto-stub'};
  });
  b.onLoad({filter:/.*/,namespace:'sto-stub'},a=>({resolveDir:process.cwd(),contents:stubs[a.path],loader:a.path.endsWith('.tsx')?'tsx':'js'}));
 }}]
});
const at='2026-11-29T10:00:00.000Z';
const detail={id,number:5101,status:'ready',statusName:'Готова',needName:'Диагностика',whenDay:'2026-11-29',arrival:'self',vehicle:{brand:'Scania',plate:'TEST'},client:{name:'Учебный клиент'},center:{name:'Учебная СТО',address:'Учебный адрес'},notes:[],works:['Диагностика'],history:[]};
const rev={orderId:id,version:2,status:'accepted',amounts:{work:1500000,parts:3000000,workDiscount:100000,partsDiscount:0},totals:{work:1400000,parts:3000000,total:4400000},reason:null,submittedAt:at,decidedAt:at};
const work={readyAt:at,works:['Диагностика'],generation:4};
const approved={bookingStatus:'ready',revision:rev,finalState:'approved',currentWork:work,recordedReport:{...work,reportedAt:at,matchesCurrentWork:true},recordedApprovalAt:at};
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',r=>r.abort());
 await page.setContent('<div id="root"></div>');
 await page.evaluate(()=>window.__sto={pending:[],listeners:new Set(),errors:[],go:[],me:null});
 await page.addScriptTag({content:bundled.outputFiles[0].text});
 const wait=(n,method,path)=>page.waitForFunction(({n,method,path})=>window.__sto.pending.length>=n&&window.__sto.pending[n-1].method===method&&window.__sto.pending[n-1].path===path,{n,method,path});
 const answer=(i,data)=>page.evaluate(({i,data})=>window.__sto.pending[i].resolve(data),{i,data});
 const count=()=>page.evaluate(()=>window.__sto.pending.length);
 const switchView=view=>page.evaluate(view=>window.__sto.switchView(view),view);
 const booking='/api/bookings/'+id,base='/api/sto-repair-revisions/'+id;
 const issue=page.getByRole('button',{name:'Выставить счёт',exact:true});
 const load=page.getByRole('button',{name:'Обновить смету',exact:true});
 const panel=page.getByRole('region',{name:'Согласование сметы СТО'});
 await wait(1,'GET',booking);await answer(0,{...detail,mine:true});
 await issue.waitFor();assert.equal(await panel.count(),0);assert.equal(await issue.isDisabled(),true);
 assert.equal(await count(),1,'Disabled feature must not query revisions');
 await switchView('station');
 await wait(2,'GET',booking);await answer(1,{...detail,mine:true,stoRepairRevisionsEnabled:true});
 await load.waitFor();assert.equal(await issue.count(),0);
 await load.click();await wait(3,'GET',base+'/station/current');await answer(2,{...approved,finalState:'report_changed',recordedReport:{...approved.recordedReport,matchesCurrentWork:false}});
 await wait(4,'GET',base+'/station/history');await answer(3,{items:[rev],nextBefore:null});
 await page.getByText('Работы или условия подтверждения изменились',{exact:true}).waitFor();
 assert.equal(await issue.count(),0,'Changed report cannot issue invoice');
 await load.click();await wait(5,'GET',base+'/station/current');await answer(4,approved);
 await wait(6,'GET',base+'/station/history');await answer(5,{items:[rev],nextBefore:null});
 await wait(7,'GET','/api/base/points?amount=1400000');await answer(6,{max:0,balance:0});
 await issue.waitFor();assert.equal(await page.getByLabel('Денежная сумма').count(),0,'Approved sums must not be editable');
 await issue.evaluate(el=>{el.click();el.click()});
 await wait(8,'POST','/api/base/bookings/'+id+'/invoice');
 const sent=await page.evaluate(()=>window.__sto.pending[7].body);
 assert.deepEqual(sent,{amount:4400000,partsAmount:3000000,points:0,expectedRevision:2});
 assert.equal(await count(),8,'Duplicate invoice POST');
 await answer(7,{...detail,mine:true,status:'invoiced',stoRepairRevisionsEnabled:true,amount:4400000,feeBaseAmount:1400000,partsAmount:3000000,commission:70000,payout:4330000});
 await page.getByText('Агентский счёт сформирован · ждём сверки клиента',{exact:true}).waitFor();
 assert.equal(await issue.count(),0);
 await switchView('client');await wait(9,'GET',booking);
 await answer(8,{...detail,mine:false,stoRepairRevisionsEnabled:true});
 await load.waitFor();await load.click();await wait(10,'GET',base+'/customer/current');await answer(9,approved);
 await wait(11,'GET',base+'/customer/history');await answer(10,{items:[rev],nextBefore:null});
 await page.getByText('Итоговые работы согласованы',{exact:true}).waitFor();
 assert.equal(await issue.count(),0,'Payer cannot issue station invoice');
 assert.deepEqual(errors,[]);
 console.log('PASS: actual STO booking cabinets, approved invoice version/amount and role isolation');
}finally{await browser.close();}
