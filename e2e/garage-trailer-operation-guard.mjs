// Actual garage trailer component with deterministic API stubs, no real writes.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const endpoint='/api/me/mini-trailers';
const stubs={
 '../api.ts':`export function api(method,path,body){return new Promise((resolve,reject)=>window.calls.push({method,path,body,resolve,reject}));}`,
 './miniTimeline.tsx':`export function TrailerTimeline(){return null;}`
};
const bundle=await build({stdin:{sourcefile:'garage-trailer-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {GarageTrailers} from './web/src/screens/garageTrailers.tsx';
 window.calls=[];
 createRoot(document.getElementById('root')).render(<GarageTrailers/>);
`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'garage-api-stubs',setup(p){
   p.onResolve({filter:/./},a=>{if(Object.hasOwn(stubs,a.path))return {path:a.path,namespace:'stub'};});
   p.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
 }}]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 const wait=n=>page.waitForFunction(n=>window.calls.length>=n,n);
 const settle=(i,value,fail=false)=>page.evaluate(({i,value,fail})=>{const x=window.calls[i];fail?x.reject(Error(value)):x.resolve(value);},{i,value,fail});
 const button=name=>page.getByRole('button',{name,exact:true});
 const refresh=button('Обновить'),save=button('Сохранить');
 await wait(1);
 await page.getByRole('status').waitFor();
 await settle(0,'offline',true);
 await page.getByRole('alert').waitFor();
 assert.equal(await page.getByText('Прицепы ещё не добавлены.').count(),0);
 assert.equal(await save.isDisabled(),true);
 await refresh.click();await wait(2);
 const archived={id:'a',brand:'Schmitz',model:'S01',year:2015,plate:'',archived_at:'2026-01-01',revision:2,truck_id:null,truck_label:null};
 await settle(1,{items:[archived]});
 await page.getByText('Активных прицепов нет.').waitFor();
 await page.getByLabel('Показать архив').check();
 await page.getByText('Schmitz S01 2015',{exact:true}).waitFor();
 assert.equal(await page.getByText('Активных прицепов нет.').count(),0);
 await page.getByLabel('Показать архив').uncheck();
 await page.getByLabel('Марка',{exact:true}).fill('Krone');
 await save.evaluate(node=>{node.click();node.click();});
 await wait(3);
 assert.deepEqual(await page.evaluate(()=>window.calls.slice(2).map(x=>[x.method,x.path])),[['POST',endpoint]]);
 await settle(2,{ok:true});await wait(4);
 await settle(3,'refresh offline',true);
 await page.getByText('Изменение принято, но список не удалось обновить. Нажмите «Обновить».').waitFor();
 assert.equal(await save.isDisabled(),true);
 await refresh.click();await wait(5);
 const active={...archived,id:'b',brand:'Krone',model:'',archived_at:null,revision:1};
 await settle(4,{items:[archived,active]});
 await page.getByText('Krone 2015',{exact:true}).waitFor();
 await page.getByLabel('Марка',{exact:true}).fill('Kogel');
 await save.click();await wait(6);
 await settle(5,'write uncertain',true);
 await page.getByText('Не удалось подтвердить операцию. Обновите список перед повтором.').waitFor();
 assert.equal(await save.isDisabled(),true);
 await refresh.click();await wait(7);
 await settle(6,{items:[archived,active]});
 await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Сохранить').disabled);
 assert.equal(await page.getByLabel('Марка',{exact:true}).inputValue(),'Kogel');
 assert.deepEqual(errors,[]);
 console.log('PASS: trailer garage loading, archive filter, single write, refresh failure and explicit recovery');
}finally{await browser.close();}
