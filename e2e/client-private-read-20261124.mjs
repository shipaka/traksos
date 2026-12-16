// Synthetic React + Chromium regression of the production account-scoped GET hook.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const b=await build({
  stdin:{sourcefile:'client-private-read-entry.tsx',resolveDir:process.cwd(),loader:'tsx',
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {usePrivateRead} from './web/src/screens/privateRead20261124.ts';
      window.__pm={calls:[],events:[]};
      function App(){
        const [user,setUser]=useState('A');
        window.__setUser=setUser;
        const r=usePrivateRead(()=>new Promise((resolve,reject)=>{
          window.__pm.calls.push({user,resolve,reject});
        }),user,e=>e.type==='order',false,error=>error?.status===503);
        return <div><span id="private">{r.data?.title??''}</span>
          <span id="error">{r.error??''}</span>
          <span id="retryable">{String(r.retryableError)}</span>
          <button onClick={()=>{void r.reload();}}>Повторить</button></div>;
      }
      createRoot(document.getElementById('root')).render(<App/>);
    `},
  write:false,bundle:true,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'event-mock',setup(b){
    b.onResolve({filter:/^\.\.\/api\.ts$/},a=>({path:a.path,namespace:'mock'}));
    b.onLoad({filter:/./,namespace:'mock'},()=>({loader:'js',contents:`
      export function onEvent(cb){
        window.__pm.events.push(cb);
        return ()=>{window.__pm.events=window.__pm.events.filter(x=>x!==cb);};
      }
    `}));
  }}]
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage(),errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:b.outputFiles[0].text});
  const wait=(user,n)=>page.waitForFunction(([u,n])=>
    window.__pm.calls.filter(x=>x.user===u).length>=n,[user,n]);
  const answer=(user,n,value,fail=false,status=0)=>page.evaluate(([user,n,value,fail,status])=>{
    const q=window.__pm.calls.filter(x=>x.user===user)[n];
    if(!q)throw Error('Missing GET '+user+' '+n);
    fail?q.reject(Object.assign(Error(value),{status})):q.resolve({title:value});
  },[user,n,value,fail,status]);
  const isText=(selector,value)=>page.waitForFunction(([s,v])=>
    document.querySelector(s)?.textContent===v,[selector,value]);
  await wait('A',1);await answer('A',0,'A private');await isText('#private','A private');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',2);await answer('A',1,'offline',true,503);
  await isText('#error','offline');await isText('#private','');await isText('#retryable','true');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',3);await answer('A',2,'A again');await isText('#private','A again');
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('A',4);
  await page.evaluate(()=>window.__setUser('B'));
  await wait('B',1);await isText('#private','');await isText('#retryable','false');
  await answer('B',0,'B only');await isText('#private','B only');
  await answer('A',3,'LATE A');await isText('#private','B only');
  await page.evaluate(()=>window.__pm.events.forEach(cb=>cb({type:'order'})));
  await wait('B',2);await isText('#private','');
  await answer('B',1,'access denied B',true,403);
  await isText('#error','access denied B');await isText('#private','');await isText('#retryable','false');
  if(errors.length)throw Error(errors.join('; '));
  console.log('PASS client-private-read: refresh error, retry, late A->B, live event');
}finally{await browser.close();}
