// Standalone React/Chromium regression; synthetic data and transport only.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const booking='12345678-1234-4234-8234-123456789012';
const otherBooking='12345678-1234-4234-8234-123456789013';
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {StoRepairRevisionPanel} from './web/src/screens/stoRepairRevisionPanel.tsx';
    window.__mock={token:'synthetic-A',calls:[]};
    function App(){
      const [identity,setIdentity]=useState({me:{id:'A',roles:['service'],owner_id:null},mode:'service'});
      const [booking,setBooking]=useState('${booking}');
      window.__identity=(me,mode,token,id)=>flushSync(()=>{window.__mock.token=token;setIdentity({me,mode});setBooking(id);});
      return <TestContext.Provider value={identity}><StoRepairRevisionPanel bookingId={booking} renderInvoice={invoice=><output data-testid="invoice-handoff">{JSON.stringify(invoice)}</output>}/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'sto-panel-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'synthetic-sto-transport',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'synthetic'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'synthetic'};
    });
    b.onLoad({filter:/./,namespace:'synthetic'},a=>({loader:'js',resolveDir:process.cwd(),
      contents:a.path==='api'?`
        export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
        export const getToken=()=>window.__mock.token;
        export const get=path=>new Promise((resolve,reject)=>window.__mock.calls.push({path,method:'GET',resolve,reject}));
        export const post=(path,body)=>new Promise((resolve,reject)=>window.__mock.calls.push({path,method:'POST',body,resolve,reject}));
      `:`import {createContext,useContext} from 'react';
        export const TestContext=createContext(null);
        export const useMe=()=>useContext(TestContext);`}));
  }}]
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const calls=n=>page.waitForFunction(n=>window.__mock.calls.length===n,n);
  const resolve=(i,data)=>page.evaluate(({i,data})=>window.__mock.calls[i].resolve(data),{i,data});
  const path=i=>page.evaluate(i=>window.__mock.calls[i].path,i);
  const load=page.getByRole('button',{name:'Обновить смету'});
  const base='/api/sto-repair-revisions/'+booking;
  const at='2026-11-29T10:00:00.000Z';
  const r={orderId:booking,version:2,status:'accepted',amounts:{work:1500000,parts:3000000,workDiscount:100000,partsDiscount:0},
    totals:{work:1400000,parts:3000000,total:4400000},reason:'Согласованный ремонт',submittedAt:at,decidedAt:at};
  const old={...r,version:1,status:'superseded',reason:'Первичная смета'};
  const work={readyAt:at,works:['Диагностика'],generation:1};
  const approved={bookingStatus:'ready',revision:r,finalState:'approved',currentWork:work,
    recordedReport:{...work,reportedAt:at,matchesCurrentWork:true},recordedApprovalAt:at};
  const invoice=page.getByTestId('invoice-handoff');
  await load.waitFor();assert.equal(await page.evaluate(()=>window.__mock.calls.length),0);
  assert.equal(await invoice.count(),0);
  await load.click();await calls(1);assert.equal(await path(0),base+'/station/current');
  await resolve(0,approved);await calls(2);assert.equal(await path(1),base+'/station/history');
  await resolve(1,{items:[r],nextBefore:2});
  await page.getByText('Итоговые работы согласованы',{exact:true}).waitFor();
  await page.getByText('Зафиксированный отчёт СТО',{exact:true}).waitFor();
  await invoice.waitFor();
  assert.deepEqual(JSON.parse(await invoice.textContent()),{kind:'approved',expectedRevision:2,generation:1,amount:4400000,partsAmount:3000000,feeBase:1400000});
  await page.getByRole('button',{name:'Ещё версии'}).click();await calls(3);
  assert.equal(await path(2),base+'/station/history?beforeVersion=2');
  await resolve(2,{items:[old],nextBefore:null});
  await page.getByText(/Версия 1 · Заменена новой сметой/).waitFor();
  await load.click();await calls(4);
  await resolve(3,{...approved,finalState:'report_changed',currentWork:{...work,works:['Новая работа'],generation:2},
    recordedReport:{...approved.recordedReport,matchesCurrentWork:false}});
  await calls(5);await resolve(4,{items:[r,old],nextBefore:null});
  await page.getByText('Работы или условия подтверждения изменились',{exact:true}).waitFor();
  await page.getByText(/Не подтверждает актуальную смету/).waitFor();
  assert.equal(await invoice.count(),0);
  assert.equal(await page.getByText('Итоговые работы согласованы',{exact:true}).count(),0);
  await load.click();await calls(6);
  await page.evaluate(({booking})=>window.__identity({id:'B',roles:['client'],owner_id:null},'client','synthetic-B',booking),{booking});
  await resolve(5,approved);
  await load.waitFor();
  assert.equal(await page.getByText('Согласованный ремонт',{exact:true}).count(),0);
  await load.click();await calls(7);assert.equal(await path(6),base+'/customer/current');
  await resolve(6,{...approved,revision:{...r,orderId:otherBooking}});
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByText('Итоговые работы согласованы',{exact:true}).count(),0);
  await load.click();await calls(8);
  await resolve(7,approved);await calls(9);
  await resolve(8,{items:[{...r,version:3}],nextBefore:null});
  await page.getByRole('alert').waitFor();
  assert.equal(await page.getByText('Итоговые работы согласованы',{exact:true}).count(),0);
  // A station can create a proposal, but a lost response must keep the exact key.
  await page.evaluate(({booking})=>window.__identity({id:'C',roles:['service'],owner_id:null},'service','synthetic-C',booking),{booking});
  await load.click();await calls(10);
  const initial={bookingStatus:'diagnostics',revision:null,finalState:'no_revision',currentWork:null,recordedReport:null,recordedApprovalAt:null};
  await resolve(9,initial);await calls(11);await resolve(10,{items:[],nextBefore:null});
  await page.getByLabel('Работы, ₽',{exact:true}).fill('15000,01');
  await page.getByLabel('Скидка на работы, ₽',{exact:true}).fill('15001');
  await page.getByRole('button',{name:'Подготовить отправку сметы'}).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await page.evaluate(()=>window.__mock.calls.length),11);
  await page.getByLabel('Скидка на работы, ₽',{exact:true}).fill('1000');
  await page.getByLabel('Запчасти, ₽',{exact:true}).fill('30000');
  await page.getByRole('button',{name:'Подготовить отправку сметы'}).click();
  const confirm=page.getByRole('button',{name:'Подтвердить действие'});
  await confirm.waitFor();
  assert.equal(await page.evaluate(()=>window.__mock.calls.length),11);
  await confirm.click();await calls(12);
  const payload=i=>page.evaluate(i=>{const {path,method,body}=window.__mock.calls[i];return {path,method,body};},i);
  const first=await payload(11);
  assert.equal(first.path,base+'/station/submit');
  assert.equal(first.body.expectedVersion,0);
  assert.deepEqual(first.body.amounts,{work:1500001,parts:3000000,workDiscount:100000,partsDiscount:0});
  assert.match(first.body.requestKey,/^[a-f0-9]{32}$/);
  await page.evaluate(()=>window.__mock.calls[11].reject(new Error('lost response')));
  const retry=page.getByRole('button',{name:'Повторить тот же запрос'});
  await retry.waitFor();
  assert.equal(await load.isDisabled(),true);
  await retry.click();await calls(13);assert.deepEqual(await payload(12),first);
  const sent={...r,version:1,status:'sent',reason:null,decidedAt:null,amounts:first.body.amounts,totals:{work:1400001,parts:3000000,total:4400001}};
  await resolve(12,sent);await calls(14);
  const submitted={...initial,revision:sent,finalState:'estimate_not_accepted'};
  await resolve(13,submitted);await calls(15);await resolve(14,{items:[sent],nextBefore:null});
  await page.getByRole('button',{name:'Отозвать смету'}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Принять смету'}).count(),0);
  await page.evaluate(({booking})=>window.__identity({id:'B',roles:['client'],owner_id:null},'client','synthetic-B',booking),{booking});
  await load.click();await calls(16);await resolve(15,submitted);await calls(17);await resolve(16,{items:[sent],nextBefore:null});
  await page.getByRole('button',{name:'Принять смету'}).click();
  await confirm.click();await calls(18);
  assert.deepEqual(await payload(17),{path:base+'/customer/decide',method:'POST',body:{version:1,decision:'accepted'}});
  const accepted={...sent,status:'accepted',decidedAt:at};
  await resolve(17,accepted);await calls(19);
  await resolve(18,{...initial,revision:accepted,finalState:'not_ready'});await calls(20);
  await resolve(19,{items:[accepted],nextBefore:null});
  await page.getByText('Работы ещё не подтверждены как готовые',{exact:true}).waitFor();
  // Final consent must carry the exact displayed generation, not just the estimate version.
  await load.click();await calls(21);
  const readyWork={...work,generation:7};
  const awaiting={bookingStatus:'ready',revision:accepted,finalState:'awaiting_customer_approval',
    currentWork:readyWork,recordedReport:{...readyWork,reportedAt:at,matchesCurrentWork:true},recordedApprovalAt:null};
  await resolve(20,awaiting);await calls(22);await resolve(21,{items:[accepted],nextBefore:null});
  await page.getByRole('button',{name:'Окончательно согласовать работы'}).click();
  await confirm.click();await calls(23);
  assert.deepEqual(await payload(22),{path:base+'/customer/approve-final',method:'POST',body:{version:1,generation:7}});
  await page.evaluate(()=>window.__mock.calls[22].reject(Object.assign(new Error('lost response'),{status:0})));
  await retry.waitFor();await retry.click();await calls(24);
  assert.deepEqual(await payload(23),await payload(22));
  await resolve(23,{revision:accepted,approved:true,generation:7});await calls(25);
  await resolve(24,{...awaiting,finalState:'approved',recordedApprovalAt:at});await calls(26);
  await resolve(25,{items:[accepted],nextBefore:null});
  await page.getByText('Итоговые работы согласованы',{exact:true}).waitFor();
  assert.equal(await invoice.count(),0,'client cannot issue invoice');
  await page.evaluate(({booking})=>window.__identity({id:'B',roles:['client'],owner_id:'fleet'},'client','synthetic-B',booking),{booking});
  assert.equal(await page.getByRole('region',{name:'Согласование сметы СТО'}).count(),0);
  await page.evaluate(({booking})=>window.__identity({id:'D',roles:['service'],owner_id:null},'service','synthetic-D',booking),{booking});
  await load.waitFor();
  assert.equal(await invoice.count(),0);
  // Legacy billing remains possible only after a consistent ready/no-revision read.
  await load.click();await calls(27);await resolve(26,{...initial,bookingStatus:'ready'});
  await calls(28);await resolve(27,{items:[],nextBefore:null});
  await invoice.waitFor();assert.deepEqual(JSON.parse(await invoice.textContent()),{kind:'legacy'});
  await load.click();await calls(29);assert.equal(await invoice.count(),0);
  // A matching total with a different work/parts split is NOT the same snapshot.
  await resolve(28,approved);await calls(30);
  const mismatched={...r,amounts:{...r.amounts,work:1400000,parts:3100000},totals:{work:1300000,parts:3100000,total:4400000}};
  await resolve(29,{items:[mismatched],nextBefore:null});
  await page.getByRole('alert').waitFor();assert.equal(await invoice.count(),0);
  // A zero-charge repair requires a different workflow; never project a paid invoice.
  const free={...r,amounts:{work:0,parts:0,workDiscount:0,partsDiscount:0},totals:{work:0,parts:0,total:0}};
  await load.click();await calls(31);await resolve(30,{...approved,revision:free});
  await calls(32);await resolve(31,{items:[free],nextBefore:null});
  await page.getByText(/Согласованная сумма вне допустимого диапазона счёта/).waitFor();
  assert.equal(await invoice.count(),0);
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
