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
      let visibility='visible';
      Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>visibility});
      window.__visibility=value=>{visibility=value;document.dispatchEvent(new Event('visibilitychange'));};
      function App(){
        const [user,setUser]=useState('A');
        const [resume,setResume]=useState(true);
        window.__setUser=setUser;window.__setResume=setResume;
        const r=usePrivateRead(()=>new Promise((resolve,reject)=>{
          window.__pm.calls.push({user,resolve,reject});
        }),user,e=>e.type==='order',false,resume);
        return <div><span id="private">{r.data?.title??''}</span>
          <span id="error">{r.error??''}</span>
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
  const answer=(user,n,value,fail=false)=>page.evaluate(([user,n,value,fail])=>{
    const q=window.__pm.calls.filter(x=>x.user===user)[n];
    if(!q)throw Error('Missing GET '+user+' '+n);
    fail?q.reject(Error(value)):q.resolve({title:value});
  },[user,n,value,fail]);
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
  // Navigator/app return must revalidate even while the socket stays open.
  await page.getByRole('button',{name:'Повторить'}).click();
  await wait('B',3);await answer('B',2,'B before navigation');await isText('#private','B before navigation');
  await page.evaluate(()=>window.__visibility('hidden'));
  await isText('#private','');
  await page.evaluate(()=>window.__pm.events.forEach(cb=>cb({type:'order'})));
  if(await page.evaluate(()=>window.__pm.calls.filter(x=>x.user==='B').length)!==3)
    throw Error('Hidden document started a private read');
  await page.evaluate(()=>window.__visibility('visible'));
  await wait('B',4);await isText('#private','');
  await answer('B',3,'B after navigation');await isText('#private','B after navigation');
  // No duplicate GET just because focus or a non-persisted pageshow fired.
  await page.evaluate(()=>{
    window.dispatchEvent(new Event('focus'));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:false}));
  });
  if(await page.evaluate(()=>window.__pm.calls.filter(x=>x.user==='B').length)!==4)
    throw Error('Focus caused unnecessary private reload');
  // A BFCache restore without visibility events is also a resume boundary.
  await page.evaluate(()=>{
    window.dispatchEvent(new PageTransitionEvent('pagehide',{persisted:true}));
    window.dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));
    window.__visibility('visible');
  });
  await wait('B',5);await isText('#private','');
  // No old data during a second hide/return while the previous GET is pending.
  await page.evaluate(()=>window.__visibility('hidden'));
  await answer('B',4,'LATE pre-resume B');await isText('#private','');
  await page.evaluate(()=>window.__pm.events.forEach(cb=>cb({type:'order'})));
  if(await page.evaluate(()=>window.__pm.calls.filter(x=>x.user==='B').length)!==5)
    throw Error('Hidden document issued a replacement GET');
  await page.evaluate(()=>window.__visibility('visible'));
  await wait('B',6);await isText('#private','');
  await answer('B',5,'Access revoked',true);await isText('#error','Access revoked');await isText('#private','');
  // New account does not inherit the previous user's pending resume response.
  await page.evaluate(()=>window.__visibility('hidden'));
  await page.evaluate(()=>window.__visibility('visible'));
  await wait('B',7);
  await page.evaluate(()=>window.__setUser('C'));
  await wait('C',1);await answer('C',0,'C only');await isText('#private','C only');
  await answer('B',6,'LATE B');await isText('#private','C only');
  // Other private screens retain existing opt-out behavior.
  await page.evaluate(()=>window.__setResume(false));
  await wait('C',2);await answer('C',1,'C opt-out');await isText('#private','C opt-out');
  await page.evaluate(()=>window.__visibility('hidden'));
  await page.evaluate(()=>window.__visibility('visible'));
  if(await page.evaluate(()=>window.__pm.calls.filter(x=>x.user==='C').length)!==2)
    throw Error('Resume opt-out did not preserve existing behavior');
  await isText('#private','C opt-out');
  if(errors.length)throw Error(errors.join('; '));
  console.log('PASS client-private-read: errors, session isolation, live events and navigator/BFCache resume');
}finally{await browser.close();}
