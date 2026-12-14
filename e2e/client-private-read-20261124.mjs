// Synthetic React + Chromium regression of the production account-scoped GET hook.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const b=await build({
  stdin:{sourcefile:'client-private-read-entry.tsx',resolveDir:process.cwd(),loader:'tsx',
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {ApiError} from './web/src/api.ts';
      import {usePrivateRead} from './web/src/screens/privateRead20261124.ts';
      window.__pm={calls:[],events:[],ApiError};
      function App(){
        const [user,setUser]=useState('A');
        window.__setUser=setUser;
        const r=usePrivateRead(()=>new Promise((resolve,reject)=>{
          window.__pm.calls.push({user,resolve,reject});
        }),user,e=>e.type==='order');
        return <div><span id="private">{r.data?.title??''}</span>
          <span id="error">{r.error??''}</span>
          <span id="retryable">{String(r.retryableError??false)}</span>
          <button onClick={()=>{void r.reload();}}>Повторить</button></div>;
      }
      createRoot(document.getElementById('root')).render(<App/>);
    `},
  write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',
  define:{__API_URL__:'""'},
  plugins:[{name:'event-mock',setup(b){
    b.onResolve({filter:/^\.\.?\/.*api\.ts$/},a=>
      a.path==='../api.ts'||a.path==='./web/src/api.ts'?{path:'event-only-api',namespace:'mock'}:undefined);
    b.onResolve({filter:/^real-private-read-api$/},()=>({path:process.cwd()+'/web/src/api.ts'}));
    b.onLoad({filter:/./,namespace:'mock'},()=>({loader:'js',contents:`
      export {ApiError} from 'real-private-read-api';
      export function onEvent(cb){
        window.__pm.events.push(cb);
        return ()=>{window.__pm.events=window.__pm.events.filter(x=>x!==cb);};
      }
    `}));
  }}]
});
const browser=await chromium.launch({executablePath:process.env.QA_CHROME||undefined});
try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  const origin='http://client-private-read.invalid/';
  await page.route('**/*',route=>route.request().url()===origin
    ?route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'})
    :route.abort());
  await page.goto(origin);
  await page.addScriptTag({content:b.outputFiles[0].text});
  await page.waitForFunction(()=>Boolean(window.__pm),null,{timeout:5000}).catch(error=>{throw new Error(errors.join('; ')||error.message);});
  const wait=(user,n)=>page.waitForFunction(([u,n])=>
    (window.__pm?.calls.filter(x=>x.user===u).length??0)>=n,[user,n]);
  const answer=(user,n,value,fail=false,status=0)=>page.evaluate(([user,n,value,fail,status])=>{
    const q=window.__pm.calls.filter(x=>x.user===user)[n];
    if(!q)throw Error('Missing GET '+user+' '+n);
    fail?q.reject(status?new window.__pm.ApiError(status,'QA_FIXTURE',value):Error(value)):q.resolve({title:value});
  },[user,n,value,fail,status]);
  const isText=(selector,value)=>page.waitForFunction(([s,v])=>
    document.querySelector(s)?.textContent===v,[selector,value]);
  await wait('A',1);await answer('A',0,'A private');await isText('#private','A private');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',2);await answer('A',1,'offline',true);
  await isText('#error','offline');await isText('#private','');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',3);await answer('A',2,'A again');await isText('#private','A again');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',4);
  await page.evaluate(()=>window.__setUser('B'));
  await wait('B',1);await isText('#private','');
  await answer('B',0,'B only');await isText('#private','B only');
  await answer('A',3,'LATE A');await isText('#private','B only');
  await page.evaluate(()=>window.__pm.events.forEach(cb=>cb({type:'order'})));
  await wait('B',2);await isText('#private','');
  await answer('B',1,'offline B',true);
  await isText('#error','offline B');await isText('#private','');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('B',3);await answer('B',2,'temporary B',true,503);
  await isText('#error','temporary B');await isText('#private','');await isText('#retryable','true');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('B',4);await answer('B',3,'forbidden B',true,403);
  await isText('#error','forbidden B');await isText('#private','');await isText('#retryable','false');
  if(errors.length)throw Error(errors.join('; '));
  console.log('PASS client-private-read: refresh error, retry, late A->B, live event, typed 503/403');
}finally{await browser.close();}
