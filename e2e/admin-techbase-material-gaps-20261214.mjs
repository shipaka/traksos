import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const bundle=await build({stdin:{sourcefile:'admin-material-gaps-entry.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import React,{useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {flushSync} from 'react-dom';
 import {Ctx} from './web/src/ui.tsx';
 import {AdminTechBaseMaterialGaps} from './web/src/screens/adminTechBaseMaterialGaps.tsx';
 window.__qa={token:'qa-A',epoch:1,calls:[],downloads:[],revoked:[]};
 HTMLAnchorElement.prototype.click=function(){window.__qa.downloads.push(this.download);};
 URL.revokeObjectURL=url=>window.__qa.revoked.push(url);
 function App(){
  const [identity,update]=useState({me:{id:'A',roles:['admin']},mode:'admin'});
  window.__as=(mode,token,epoch)=>flushSync(()=>{window.__qa.token=token;window.__qa.epoch=epoch;update({me:{id:token,roles:[mode]},mode});});
  return <Ctx.Provider value={identity}><AdminTechBaseMaterialGaps/></Ctx.Provider>;
 }
 createRoot(document.querySelector('#root')).render(<App/>);
 `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'synthetic admin transport',setup(b){
  b.onResolve({filter:/api\.ts$/},()=>({path:'api',namespace:'qa'}));
  b.onResolve({filter:/ui\.tsx$/},()=>({path:'ui',namespace:'qa'}));
  b.onLoad({filter:/.*/,namespace:'qa'},a=>({resolveDir:process.cwd(),loader:'js',
   contents:a.path==='api'?`
     export const getToken=()=>window.__qa.token;
     export const getSessionEpoch=()=>window.__qa.epoch;
     export const api=(method,path,ignored,opts)=>new Promise((resolve,reject)=>window.__qa.calls.push({method,path,resolve,reject,signal:opts.signal}));
     export const authedImage=(path,opts)=>new Promise((resolve,reject)=>window.__qa.calls.push({method:'GET',path,resolve,reject,signal:opts.signal}));
   `:`import {createContext,useContext} from 'react';export const Ctx=createContext(null);export const useMe=()=>useContext(Ctx);`}));
 }}]});
const browser=await chromium.launch();
const url='/api/admin/techbase/material-gaps';
const row=(i=0)=>({brand_key:'qa-brand',model_key:'qa-model-'+i,model_year:2011,service:'electric'});
try{
 await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
  const p=await browser.newPage({viewport:{width,height},locale:'ru-RU',acceptDownloads:false});
  const external=[],errors=[];p.on('request',r=>external.push(r.url()));p.on('pageerror',e=>errors.push(String(e)));
  const start=p.getByText('Пробелы ТехБазы',{exact:true}), click=name=>p.getByRole('button',{name,exact:true}).click();
  const calls=()=>p.evaluate(()=>window.__qa.calls.map(c=>[c.method,c.path,c.signal.aborted]));
  const wait=async(n,path)=>{await p.waitForFunction(n=>window.__qa.calls.length===n,n);assert.deepEqual((await calls())[n-1].slice(0,2),['GET',path]);};
  const settle=(i,value,fail=false)=>p.evaluate(({i,value,fail})=>{const c=window.__qa.calls[i];fail?c.reject(new Error('offline')):c.resolve(value);},{i,value,fail});
  try{
   await p.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
   await p.addScriptTag({content:bundle.outputFiles[0].text});
   await start.waitFor();assert.deepEqual(await calls(),[]);
   await start.click();assert.deepEqual(await calls(),[]);
   await click('Загрузить журнал пробелов');await wait(1,url+'?offset=0');
   await settle(0,null,true);await p.getByRole('alert').waitFor();
   assert.equal(await p.getByText('Подтверждённых пробелов пока нет.',{exact:true}).count(),0);
   await click('Загрузить журнал пробелов');await wait(2,url+'?offset=0');
   await settle(1,{items:Array.from({length:500},(_,i)=>row(i)),nextOffset:500});
   await p.getByText('qa-brand · qa-model-0',{exact:true}).waitFor();
   const list=p.getByRole('list',{name:'Подтверждённые пробелы'});
   assert.equal(await list.getByRole('listitem').count(),25);
   await click('Следующие 25');await p.getByText('qa-brand · qa-model-25',{exact:true}).waitFor();
   assert.equal((await calls()).length,2);
   await click('Следующая часть журнала');await wait(3,url+'?offset=500');
   await settle(2,{items:[row(998),row(999),{...row(999),service:'air'},{...row(999),service:'pneumatic'}],nextOffset:null});
   await p.getByText('qa-brand · qa-model-999',{exact:true}).first().waitFor();
   await p.getByLabel('Порядок').selectOption('coverage');
   assert.match(await list.getByRole('listitem').first().textContent(),/qa-model-999.*Видов работ с пробелами: 2/);
   await p.getByLabel('Вид работы').selectOption('Пневматика');
   assert.equal(await list.getByRole('listitem').count(),2);
   assert.equal((await calls()).length,3);
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
   await click('Скачать CSV этой части');await wait(4,url+'/export?offset=500');
   await settle(3,'blob:synthetic/csv-a');
   await p.waitForFunction(()=>window.__qa.downloads[0]==='traksos-probely-501.csv');
   await click('Скачать CSV этой части');await wait(5,url+'/export?offset=500');
   await p.evaluate(()=>window.__as('moderator','qa-B',2));
   await start.waitFor({state:'detached'});
   await settle(4,'blob:synthetic/csv-b');
   await p.waitForFunction(()=>window.__qa.revoked.includes('blob:synthetic/csv-b'));
   assert.deepEqual(await p.evaluate(()=>window.__qa.downloads),['traksos-probely-501.csv']);
   assert.equal((await calls())[4][2],true);
   await p.evaluate(()=>window.__as('admin','qa-C',3));
   await start.click();await click('Загрузить журнал пробелов');await wait(6,url+'?offset=0');
   await settle(5,{items:[{...row(),model_key:'=1+1'}],nextOffset:null});await p.getByRole('alert').waitFor();
   assert.equal(await p.getByText(/=1\+1/).count(),0);
   await click('Загрузить журнал пробелов');await wait(7,url+'?offset=0');
   await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
   await start.waitFor({state:'detached'});
   await settle(6,{items:[row()],nextOffset:null});
   assert.equal(await p.getByText('qa-brand · qa-model-0',{exact:true}).count(),0);
   assert.equal((await calls())[6][2],true);
   assert.deepEqual(external,[]);assert.deepEqual(errors,[]);
   console.log('PASS admin material gaps, paging, role and delayed export',width,height);
  }finally{await p.close();}
 }));
}finally{await browser.close();}
