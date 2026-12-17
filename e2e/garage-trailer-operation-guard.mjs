// Actual garage trailer component with deterministic API stubs, no real writes.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const endpoint='/api/me/mini-trailers';
const stubs={
 '../api.ts':`export function onEvent(){return ()=>{};}
export class ApiError extends Error { constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;} }
export function api(method,path,body){return new Promise((resolve,reject)=>window.calls.push({method,path,body,resolve,reject}));}`,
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
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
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
 const archived={id:'a',brand:'Schmitz',model:'S01',year:2015,plate:'РТ 0842 78',archived_at:'2026-01-01',revision:2,truck_id:null,truck_label:null};
 await settle(1,{items:[archived]});
 await page.getByText('Активных прицепов нет.').waitFor();
 await page.getByLabel('Показать архив').check();
 await page.getByText('Schmitz S01 2015',{exact:true}).waitFor();
 const filter=page.getByRole('searchbox',{name:'Поиск прицепов',exact:true});
 for(const [width,height] of [[320,568],[390,844],[1440,900]]){
   await page.setViewportSize({width,height});
   for(const input of ['рт084278','РТ-0842-78','2015','SCHMITZ S01']){
     await filter.fill(input);
     await page.getByText('Schmitz S01 2015',{exact:true}).waitFor();
   }
   await filter.fill('2016');
   assert.equal(await page.getByText('Schmitz S01 2015',{exact:true}).count(),0);
   assert.equal(await page.evaluate(()=>window.calls.length),2,'search may not cause a network request');
 }
 await filter.fill('');
 await page.setViewportSize({width:390,height:844});
 assert.equal(await page.getByText('Активных прицепов нет.').count(),0);
 await page.getByLabel('Показать архив').uncheck();
 await page.getByLabel('Марка',{exact:true}).fill('Krone');
 const year=page.getByLabel('Год',{exact:true});
 await year.focus();await page.keyboard.insertText('20130');
 assert.equal(await year.inputValue(),'20130','pasted overflow year must not become a valid 2013');
 assert.equal(await year.getAttribute('aria-invalid'),'true');
 assert.equal(await save.isDisabled(),true);
 await year.press('Enter');
 assert.equal(await page.evaluate(()=>window.calls.length),2,'invalid year must not write a trailer');
 for(const [value,valid] of [['',true],['1959',false],['1960',true],['2100',true],['2101',false]]){
   await year.fill(value);
   assert.equal(await save.isEnabled(),valid,'year boundary '+value);
   assert.equal(await year.getAttribute('aria-invalid'),valid?null:'true');
   if(!valid)await year.press('Enter');
   assert.equal(await page.evaluate(()=>window.calls.length),2,'boundary must not write a trailer');
 }
 await year.fill('2013');
 assert.equal(await save.isEnabled(),true);
 await save.evaluate(node=>{node.click();node.click();});
 await wait(3);
 assert.deepEqual(await page.evaluate(()=>window.calls.slice(2).map(x=>[x.method,x.path])),[['POST',endpoint]]);
 assert.equal(await page.evaluate(()=>window.calls[2].body.year),2013);
 await settle(2,{ok:true});await wait(4);
 await settle(3,'refresh offline',true);
 await page.getByText('Изменение принято, но список не удалось обновить. Нажмите «Обновить».').waitFor();
 assert.equal(await save.isDisabled(),true);
 await refresh.click();await wait(5);
 const active={...archived,id:'b',brand:'Krone',model:'',archived_at:null,revision:1,truck_id:'t3',truck_label:'MAN TGS'};
 await settle(4,{items:[archived,active]});
 await page.getByText('Krone 2015',{exact:true}).waitFor();
 const archiveDialog=page.waitForEvent('dialog');
 const archiveClick=page.locator('#garage-trailer-b').getByRole('button',{name:'В архив',exact:true}).click();
 const decision=await archiveDialog;
 await decision.dismiss();
 await archiveClick;
 assert.match(decision.message(),/Сцепка с тягачом «MAN TGS» будет завершена/);
 assert.equal(await page.evaluate(()=>window.calls.length),5,'dismissing the archive warning must not write or refresh');
 await page.locator('#garage-trailer-b').getByText('Сцепка: MAN TGS',{exact:true}).waitFor();
 console.log('PASS: year boundaries and dismissing archive with a current coupling');
 await page.getByLabel('Марка',{exact:true}).fill('Kogel');
 await save.click();await wait(6);
 await settle(5,'write uncertain',true);
 await page.getByText('Не удалось подтвердить операцию. Обновите список перед повтором.').waitFor();
 assert.equal(await save.isDisabled(),true);
 await refresh.click();await wait(7);
 await settle(6,{items:[archived,active]});
 await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent==='Сохранить').disabled);
 assert.equal(await page.getByLabel('Марка',{exact:true}).inputValue(),'Kogel');
 // A fresh revision must not silently overwrite changes from another device.
 // An uncommitted add draft is still present: explicitly approve the switch.
 await button('Изменить').click({trial:true});
 page.once('dialog',async dialog=>{
   assert.match(dialog.message(),/Отбросить несохранённые изменения прицепа/);
   await dialog.accept();
 });
 await button('Изменить').click();
 await page.getByLabel('Марка',{exact:true}).fill('Draft edit');
 await refresh.click();await wait(8);
 await settle(7,{items:[archived,{...active,brand:'Server edit',revision:2}]});
 await page.getByRole('alert').getByText('Карточка изменилась. Черновик сохранён', {exact:false}).waitFor();
 assert.equal(await page.getByText('Редактировать прицеп',{exact:true}).count(),1);
 assert.equal(await page.getByLabel('Марка',{exact:true}).inputValue(),'Draft edit');
 assert.equal(await save.isDisabled(),true);
 await page.getByLabel('Марка',{exact:true}).press('Enter');
 assert.equal(await page.evaluate(()=>window.calls.length),8);
 page.once('dialog',async dialog=>{
   assert.match(dialog.message(),/Отбросить несохранённые изменения прицепа/);
   await dialog.accept();
 });
 await button('Отмена').click();
 await page.getByText('Добавить прицеп',{exact:true}).waitFor();
 // Even if transport resolves after sign-out, no private snapshot or
 // follow-up read can escape into the replacement session.
 await page.getByLabel('Марка',{exact:true}).fill('New trailer');
 await save.click();await wait(9);
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
 await page.getByText('Сессия изменилась. Откройте раздел снова.').waitFor();
 await settle(8,{ok:true});
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await page.evaluate(()=>window.calls.length),9);
 assert.equal(await page.getByText('Server edit 2015',{exact:true}).count(),0);
 assert.equal(await page.getByLabel('Марка',{exact:true}).count(),0);
 assert.equal(await refresh.count(),0);
 assert.deepEqual(errors,[]);
 console.log('PASS: trailer garage loading, archive filter, single write, refresh failure, revision and session isolation');
}finally{await browser.close();}

// Confirm the existing vehicle creation receipt through the real Garage page.
await import('./garage-create-receipt-20261213.mjs');

// Check per-trailer history panes and protection of unsaved drafts.
await import("./garage-trailer-drafts-history-20261213.mjs");

await import("./garage-trailer-read-recovery-20261213.mjs");
