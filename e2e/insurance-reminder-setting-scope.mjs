// Actual insurance reminder preference, deterministic mocked transport.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({stdin:{sourcefile:'insurance-setting-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {InsuranceReminderSettings} from './web/src/screens/insuranceReminderSettings.tsx';
 import {TestContext} from './web/src/ui.tsx';
 window.calls=[];
 function App(){const [owner,setOwner]=useState('A');window.setOwner=setOwner;return <TestContext.Provider value={{me:{id:owner}}}><InsuranceReminderSettings/></TestContext.Provider>;}
 createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'reminder-stubs',setup(p){
 p.onResolve({filter:/./},a=>{if(a.path==='../api.ts')return {path:'api',namespace:'stub'};if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'stub'};});
 p.onLoad({filter:/./,namespace:'stub'},a=>({loader:'js',resolveDir:process.cwd(),contents:a.path==='api'?`export const api=(method,path,body,options)=>new Promise((resolve,reject)=>window.calls.push({method,path,body,signal:options.signal,resolve,reject}));`:`import {createContext,useContext} from 'react';export const TestContext=createContext({me:null});export const useMe=()=>useContext(TestContext);`}));
}}]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const wait=n=>page.waitForFunction(n=>window.calls.length>=n,n);
 const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const settle=(i,value,fail=false)=>page.evaluate(({i,value,fail})=>{const c=window.calls[i];fail?c.reject(Error(value)):c.resolve(value);},{i,value,fail});
 const checkbox=page.getByRole('checkbox',{name:'Получать напоминания'});
 await wait(1);assert.equal(await checkbox.count(),0);
 await settle(0,{enabled:'false'});await page.getByRole('alert').waitFor();
 assert.equal(await checkbox.count(),0);
 await page.getByRole('button',{name:'Обновить настройку'}).click();await wait(2);
 await settle(1,{enabled:false});await checkbox.waitFor();
 assert.equal(await checkbox.isChecked(),false);
 await checkbox.evaluate(node=>{node.click();node.click();});await wait(3);
 assert.deepEqual(await page.evaluate(()=>window.calls.slice(2).map(c=>[c.method,c.body])),[['PUT',{enabled:true}]]);
 await settle(2,'network interrupted',true);await wait(4);
 assert.equal(await checkbox.count(),0);
 await settle(3,{enabled:true});await checkbox.waitFor();
 assert.equal(await checkbox.isChecked(),true);
 await page.getByText('Результат сохранения не подтверждён.',{exact:false}).waitFor();
 await checkbox.click();await wait(5);
 await settle(4,{enabled:false});await wait(6);
 await settle(5,'offline',true);await page.getByRole('alert').waitFor();
 assert.equal(await checkbox.count(),0);
 await page.getByRole('button',{name:'Обновить настройку'}).click();await wait(7);
 await page.evaluate(()=>window.setOwner('B'));await wait(8);
 assert.equal(await page.evaluate(()=>window.calls[6].signal.aborted),true);
 await settle(6,{enabled:true});await tick();assert.equal(await checkbox.count(),0);
 await settle(7,{enabled:false});await checkbox.waitFor();assert.equal(await checkbox.isChecked(),false);
 await checkbox.click();await wait(9);
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));await tick();
 await settle(8,{enabled:true});await tick();
 assert.equal(await page.evaluate(()=>window.calls.length),9);
 assert.equal(await page.evaluate(()=>window.calls[8].signal.aborted),true);
 assert.equal(await checkbox.count(),0);assert.deepEqual(errors,[]);
 console.log('PASS: insurance reminder verification, retry, scope and single-flight writes');
}finally{await browser.close();}
