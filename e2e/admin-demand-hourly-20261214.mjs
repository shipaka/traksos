import assert from 'node:assert/strict';
// PR #274: actual operations React components with isolated mocked private GET.
// No PostgreSQL, production users, money changes or notification deliveries.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const stubs={
  '../api.ts':`
    export function get(path) {
      const mock=window.__opsMock;
      return new Promise((resolve,reject)=>{
        mock.requests.push({path,resolve,reject});
      });
    }
    export async function post(path,body) {
      window.__opsMock.mutations.push({path,body});
      return {ok:true};
    }
    export async function put(path,body) {
      window.__opsMock.mutations.push({path,body});
      return {ok:true};
    }
  `,
  '../dict.ts':`
    export const SERVICES={electric:{name:'Электрик'},diag:{name:'Диагност'},
      tow:{name:'Эвакуатор'},consult:{name:'Консультация'}};
    export const STATUS={searching:{name:'Ищем исполнителя'},no_performer:{name:'Никто не взял'}};
  `,
  '../ui.tsx':`
    import React,{useState} from 'react';
    export function useMe(){return {me:window.__opsMock.user};}
    export function useAction(){
      const [busy,setBusy]=useState(false);
      return {busy,run:async fn=>{
        setBusy(true);
        try{return await fn();}catch{return undefined;}finally{setBusy(false);}
      }};
    }
    export function Loading({error}){return <div data-testid="ops-loading">{error??'Загружаем…'}</div>;}
  `,
};
const bundle=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {OpsDashboard,WorkerCommunications,WorkerNotices} from './web/src/screens/ops.tsx';
      window.__opsMock={requests:[],mutations:[],user:null};
      function App(){
        const [state,setState]=useState({view:'dashboard',id:'admin-A',roles:['admin']});
        window.__changeOpsState=setState;
        window.__opsMock.user={id:state.id,roles:state.roles,
          performer:{specialties:['electric']}};
        return state.view==='dashboard'?<OpsDashboard/>:
          state.view==='communications'?<WorkerCommunications/>:
          <WorkerNotices/>;
      }
      createRoot(document.getElementById('root')).render(<App/>);
    `,
    resolveDir:process.cwd(),sourcefile:'ops-reliability-entry.tsx',loader:'tsx',
  },
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{
    name:'mock-private-api-and-ui-context',
    setup(b){
      b.onResolve({filter:/./},args=>{
        if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'ops-stub'};
      });
      b.onLoad({filter:/./,namespace:'ops-stub'},args=>({
        resolveDir:process.cwd(),
        contents:stubs[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js',
      }));
    }
  }]
});

const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
const data={summary:{total:9,unfilled:1,cancelled_before_acceptance:0,waiting_now:0,accepted_late:0,completed:3},byService:[],byServiceZone:[],incidents:[]};
const row={hour:7,total:9,unfilled:1,cancelled_before_acceptance:0,waiting_now:0,accepted_late:0};
const cases=[
 ['missing',data],['partial',{...data,hourly:[{...row,unfilled:null}]}],
 ['bad shape',{...data,hourly:{hour:7}}],['duplicate',{...data,hourly:[row,row]}],
 ['empty',{...data,summary:{...data.summary,total:0},hourly:[]}],['valid',{...data,hourly:[row]}],
];
try{for(const [width,height] of [[1440,900],[390,844],[320,568],[568,320]]){
 const p=await browser.newPage({viewport:{width,height},locale:'ru-RU',reducedMotion:'reduce'});
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await p.addScriptTag({content:bundle.outputFiles[0].text});
  const demand='/api/admin/demand?days=7&wait=15';
  const block=p.locator('.card').filter({has:p.getByText('Спрос по часам (Москва, МСК)',{exact:true})});
  for(const [i,[name,payload]] of cases.entries()){
   if(i)await p.getByRole('button',{name:'Обновить данные',exact:true}).click();
   await p.waitForFunction(([url,n])=>window.__opsMock.requests.filter(r=>r.path===url).length===n,[demand,i+1]);
   await p.evaluate(([url,n,value])=>window.__opsMock.requests.filter(r=>r.path===url)[n].resolve(value),[demand,i,payload]);
   await block.waitFor();
   if(i<4){
    await block.getByRole('status').filter({hasText:'Почасовые данные не подтверждены'}).waitFor({timeout:3500});
    assert.equal(await block.getByRole('table').count(),0,name);
   }else{
    await block.getByRole('table').waitFor();
    assert.equal(await block.getByRole('row').count(),25);
    const hour=block.getByRole('row').filter({hasText:'07:00–08:00'});
    assert.equal(await hour.getByRole('cell').nth(1).textContent(),i===4?'0':'9');
    assert.equal(await hour.getByRole('cell').nth(2).textContent(),i===4?'0':'1');
   }
   assert.ok(await p.getByText('Где не хватает исполнителей',{exact:true}).isVisible());
   if(process.env.QA_SHOTS&&[1440,390].includes(width)&&[0,5].includes(i))
     await block.screenshot({path:'shots/'+width+'-'+name+'.jpg',type:'jpeg',quality:40});
  }
  assert.deepEqual(errors,[]);
  assert.equal(await p.evaluate(()=>window.__opsMock.mutations.length),0);
  console.log('PASS',width,'missing, malformed, partial, duplicate, true zero and sparse hourly rows');
 }finally{await p.close();}
}}finally{await browser.close();}
