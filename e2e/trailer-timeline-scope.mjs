// Actual trailer timeline; isolated delayed/malformed responses, no server writes.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const stubs={
 '../api.ts':`export function api(method,path,body,options){return new Promise((resolve,reject)=>window.calls.push({method,path,signal:options.signal,resolve,reject}));}export const fmtTime=v=>String(v);`,
 '../ui.tsx':`import {createContext,useContext} from 'react';export const TestContext=createContext({me:null});export const useMe=()=>useContext(TestContext);`
};
const bundle=await build({stdin:{sourcefile:'trailer-timeline-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {TrailerTimeline} from './web/src/screens/miniTimeline.tsx';
 import {TestContext} from './web/src/ui.tsx';
 window.calls=[];
 function App(){const [owner,setOwner]=useState('owner-A'),[trailer,setTrailer]=useState('A');window.setOwner=setOwner;window.setTrailer=setTrailer;return <TestContext.Provider value={{me:{id:owner}}}><TrailerTimeline id={trailer}/></TestContext.Provider>;}
 createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'timeline-stubs',setup(p){
 p.onResolve({filter:/./},a=>{const key=a.path==='./web/src/ui.tsx'?'../ui.tsx':a.path;if(Object.hasOwn(stubs,key))return {path:key,namespace:'stub'};});
 p.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js',resolveDir:process.cwd()}));
}}]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const toggle=page.getByRole('button',{name:'История обслуживания и сцепок',exact:true});
 const wait=n=>page.waitForFunction(n=>window.calls.length>=n,n);
 const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const settle=(i,value,fail=false)=>page.evaluate(({i,value,fail})=>{const c=window.calls[i];fail?c.reject(Error(value)):c.resolve(value);},{i,value,fail});
 const count=()=>page.evaluate(()=>window.calls.length);
 const row=(id,title)=>({id,kind:'repair',title,at:'2026-01-01T00:00:00Z',subtitle:null});
 await toggle.waitFor();assert.equal(await count(),0);
 await toggle.click();await wait(1);
 await toggle.click();await tick();
 assert.equal(await page.evaluate(()=>window.calls[0].signal.aborted),true);
 await toggle.click();await wait(2);
 await settle(0,{items:[row('old','OLD CLOSED')]});await tick();
 assert.equal(await page.getByText('OLD CLOSED').count(),0);
 await settle(1,{items:null});
 await page.getByRole('alert').waitFor();
 assert.equal(await page.getByText('История пока пустая.').count(),0);
 await page.getByRole('button',{name:'Повторить загрузку'}).evaluate(node=>{node.click();node.click();});
 await wait(3);assert.equal(await count(),3);
 await settle(2,{items:[row('case-1','Repair A')]});
 await page.getByText('Repair A',{exact:true}).waitFor();
 assert.equal(await page.getByRole('link',{name:'Открыть заявку'}).getAttribute('href'),'#/order/case-1');
 await page.getByRole('button',{name:'Обновить',exact:true}).click();await wait(4);
 await page.evaluate(()=>window.setTrailer('B'));await toggle.waitFor();await tick();
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 assert.equal(await page.evaluate(()=>window.calls[3].signal.aborted),true);
 await toggle.click();await wait(5);
 await settle(3,{items:[row('late','LATE A')]});
 await settle(4,{items:[]});
 await page.getByText('История пока пустая.').waitFor();
 assert.equal(await page.getByText('LATE A').count(),0);
 await page.evaluate(()=>window.setOwner('owner-B'));await tick();
 assert.equal(await toggle.getAttribute('aria-expanded'),'false');
 await toggle.click();await wait(6);
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));await tick();
 await settle(5,{items:[row('late','LATE SESSION')]});await tick();
 assert.equal(await toggle.count(),0);assert.equal(await page.getByText('LATE SESSION').count(),0);
 assert.equal(await page.evaluate(()=>window.calls[5].signal.aborted),true);
 assert.equal(await count(),6);assert.deepEqual(errors,[]);
 console.log('PASS: trailer timeline lazy load, retry, malformed response, scope and auth isolation');
}finally{await browser.close();}
