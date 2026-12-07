// #336: isolated real React view with synthetic read-only transport.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {AdminTechnicalOverview} from './web/src/screens/adminTechnicalOverview.tsx';
    window.__mock={token:'synthetic-A',calls:[]};
    function App(){
      const [identity,setIdentity]=useState({me:{id:'A',roles:['admin']},mode:'admin'});
      window.__identity=(me,mode,token)=>flushSync(()=>{
        window.__mock.token=token;setIdentity({me,mode});
      });
      return <TestContext.Provider value={identity}><AdminTechnicalOverview/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'technical-overview-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'synthetic-read-only',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'synthetic'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'synthetic'};
    });
    b.onLoad({filter:/./,namespace:'synthetic'},a=>({resolveDir:process.cwd(),loader:'js',
      contents:a.path==='api'?`
        export const getToken=()=>window.__mock.token;
        export const get=path=>new Promise((resolve,reject)=>window.__mock.calls.push({path,resolve,reject}));
      `:`import {createContext,useContext} from 'react';
        export const TestContext=createContext(null);
        export const useMe=()=>useContext(TestContext);`}));
  }}]
});
const missing={state:'not_configured',value:null};
const report=()=>({
  coverage:'partial_sources_only',overallHealth:'unknown',evaluatedAtMs:10000,
  alerts:{coverage:'registered_series_only',truncated:false,items:[]},
  http:{state:'observed_partial',value:{coverage:'completed_node_response_window',completeWindow:true,
    windowMs:1000,completed:10,serverErrors:0,abandoned:1,invalid:0,errorRate:0,
    p95:{state:'observed',upperBoundMs:100},p99:{state:'overflow',upperBoundMs:null}}},
  httpHistoryWriter:missing,
  providers:['sms_send','push_batch','payment_lookup','refund_lookup','invoice_lookup'].map(operation=>({operation,...missing})),
  otherSources:{queues:'unknown',backups:'unknown',certificates:'unknown',externalObserver:'unknown',hostResourceLimits:'unknown'}
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:320,height:840},locale:'ru-RU'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const button=page.getByRole('button',{name:'Обновить технический обзор'});
  const load=async n=>{await button.click();await page.waitForFunction(n=>window.__mock.calls.length===n,n);};
  const resolve=(index,data)=>page.evaluate(({index,data})=>window.__mock.calls[index].resolve(data),{index,data});
  await button.waitFor();
  assert.equal(await page.evaluate(()=>window.__mock.calls.length),0);
  await load(1);await resolve(0,report());
  await page.getByText('Завершено ответов: 10',{exact:true}).waitFor();
  await page.getByText('Ошибки 5xx: 0 · доля: 0%',{exact:true}).waitFor();
  await page.getByText('p99: Выше диапазона измерений',{exact:true}).waitFor();
  await page.getByText('Нет зарегистрированных серий в выборке.',{exact:true}).waitFor();
  assert.equal(await page.getByText('Источник не подключён',{exact:true}).count(),6);
  await load(2);
  const wrong=report();wrong.overallHealth='normal';
  await resolve(1,wrong);await page.getByRole('alert').waitFor();
  assert.equal(await page.getByText('Завершено ответов: 10',{exact:true}).count(),0);
  await load(3);
  await page.evaluate(()=>window.__identity({id:'A',roles:['admin']},'admin','synthetic-B'));
  await button.waitFor();
  await resolve(2,report());
  await load(4);
  const later=report();later.http.value.completed=12;
  await resolve(3,later);
  await page.getByText('Завершено ответов: 12',{exact:true}).waitFor();
  assert.equal(await page.getByText('Завершено ответов: 10',{exact:true}).count(),0);
  await page.evaluate(()=>window.__identity({id:'B',roles:['client']},'client','synthetic-C'));
  assert.equal(await page.getByRole('region',{name:'Технический мониторинг'}).count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__mock.calls.map(c=>c.path)),Array(4).fill('/api/admin/technical-overview'));
  assert.deepEqual(errors,[]);
}finally{await browser.close();}
