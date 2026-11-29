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
      return <TestContext.Provider value={identity}><StoRepairRevisionPanel bookingId={booking}/></TestContext.Provider>;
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
        export const getToken=()=>window.__mock.token;
        export const get=path=>new Promise((resolve,reject)=>window.__mock.calls.push({path,resolve,reject}));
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
  const work={readyAt:at,works:['Диагностика']};
  const approved={bookingStatus:'ready',revision:r,finalState:'approved',currentWork:work,
    recordedReport:{...work,reportedAt:at,matchesCurrentWork:true},recordedApprovalAt:at};
  await load.waitFor();assert.equal(await page.evaluate(()=>window.__mock.calls.length),0);
  await load.click();await calls(1);assert.equal(await path(0),base+'/station/current');
  await resolve(0,approved);await calls(2);assert.equal(await path(1),base+'/station/history');
  await resolve(1,{items:[r],nextBefore:2});
  await page.getByText('Итоговые работы согласованы',{exact:true}).waitFor();
  await page.getByText('Зафиксированный отчёт СТО',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Ещё версии'}).click();await calls(3);
  assert.equal(await path(2),base+'/station/history?beforeVersion=2');
  await resolve(2,{items:[old],nextBefore:null});
  await page.getByText(/Версия 1 · Заменена новой сметой/).waitFor();
  await load.click();await calls(4);
  await resolve(3,{...approved,finalState:'report_changed',currentWork:{...work,works:['Новая работа']},
    recordedReport:{...approved.recordedReport,matchesCurrentWork:false}});
  await calls(5);await resolve(4,{items:[r,old],nextBefore:null});
  await page.getByText('Работы или условия подтверждения изменились',{exact:true}).waitFor();
  await page.getByText(/Не подтверждает актуальную смету/).waitFor();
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
  await page.evaluate(({booking})=>window.__identity({id:'B',roles:['client'],owner_id:'fleet'},'client','synthetic-B',booking),{booking});
  assert.equal(await page.getByRole('region',{name:'Согласование сметы СТО'}).count(),0);
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
