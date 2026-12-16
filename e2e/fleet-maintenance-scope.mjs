// Actual maintenance panels with delayed mock HTTP, no real fleet writes.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const stubs={
 '../api.ts':`export class ApiError extends Error{constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
 export function api(method,path,body,options){return new Promise((resolve,reject)=>window.calls.push({method,path,body,signal:options.signal,resolve,reject,conflict:()=>reject(new ApiError(409,'stale_maintenance_reminder_days','conflict'))}));}`,
 '../ui.tsx':`import React,{createContext,useContext} from 'react';export const TestContext=createContext({me:null});export const useMe=()=>useContext(TestContext);export function Field({label,children}){return <label>{label}{children}</label>;}`
};
const bundle=await build({stdin:{sourcefile:'fleet-maintenance-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {FleetMaintenanceDatesPanel,FleetMaintenanceReminderPanel} from './web/src/screens/fleetMaintenancePanel.tsx';
 import {TestContext} from './web/src/ui.tsx';
 window.calls=[];
 function App(){const [owner,setOwner]=useState('owner-A'),[vehicle,setVehicle]=useState('A');window.setOwner=setOwner;window.setVehicle=setVehicle;return <TestContext.Provider value={{me:owner?{id:owner}:null}}><FleetMaintenanceDatesPanel vehicleId={vehicle}/><FleetMaintenanceReminderPanel/></TestContext.Provider>;}
 createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'maintenance-stubs',setup(p){
 p.onResolve({filter:/./},a=>{const key=a.path==='./web/src/ui.tsx'?'../ui.tsx':a.path;if(Object.hasOwn(stubs,key))return {path:key,namespace:'stub'};});
 p.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:a.path==='../ui.tsx'?'tsx':'js',resolveDir:process.cwd()}));
}}]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const a='/api/vehicles/A/maintenance-dates',b='/api/vehicles/B/maintenance-dates',r='/api/fleet/maintenance-reminders';
 const wait=(method,path,n)=>page.waitForFunction(({method,path,n})=>window.calls.filter(c=>c.method===method&&c.path===path).length>=n,{method,path,n});
 const settle=(method,path,index,value,fail=false)=>page.evaluate(({method,path,index,value,fail})=>{const c=window.calls.filter(c=>c.method===method&&c.path===path)[index];fail?c.reject(Error(value)):c.resolve(value);},{method,path,index,value,fail});
 const tick=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 const count=(method,path)=>page.evaluate(({method,path})=>window.calls.filter(c=>c.method===method&&c.path===path).length,{method,path});
 const aborted=(method,path,index)=>page.evaluate(({method,path,index})=>window.calls.filter(c=>c.method===method&&c.path===path)[index].signal.aborted,{method,path,index});
 const dates=(id,dueOn)=>({items:[{id,kind:'maintenance',dueOn,source:'owner_confirmed'}]});
 const date=page.getByLabel('Следующее ТО',{exact:true}),reminder=page.getByLabel('За сколько дней напоминать',{exact:true});
 await wait('GET',a,1);await wait('GET',r,1);
 assert.equal(await date.count(),0);assert.equal(await page.getByText('Обновление данных…',{exact:true}).count(),2);
 await settle('GET',a,0,dates('1','2030-01-01'));await settle('GET',r,0,{leadDays:[30,7]});
 await date.waitFor();await reminder.waitFor();
 assert.equal(await date.inputValue(),'2030-01-01');
 // A keyboard/programmatic form submit must not bypass the disabled button.
 await date.evaluate(node=>node.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 await tick();assert.equal(await count('PUT',a),0,'Unchanged date generated an unnecessary revision');
 const saveSettings=page.getByRole('button',{name:'Сохранить настройки'});
 assert.equal(await saveSettings.isDisabled(),true);
 await reminder.fill('7,30,7');assert.equal(await saveSettings.isDisabled(),true);
 await reminder.fill('14, 0');assert.equal(await saveSettings.isEnabled(),true);
 await date.fill('2031-02-03');
 const saveDate=page.getByRole('button',{name:'Сохранить срок'}).first();
 await saveDate.evaluate(node=>{node.click();node.click();});await wait('PUT',a,1);
 assert.equal(await count('PUT',a),1);
 assert.deepEqual(await page.evaluate(p=>window.calls.find(c=>c.method==='PUT'&&c.path===p).body,a),{kind:'maintenance',dueOn:'2031-02-03',expectedRevisionId:'1'});
 await page.evaluate(()=>window.setVehicle('B'));await wait('GET',b,1);
 assert.equal(await date.count(),0);assert.equal(await aborted('PUT',a,0),true);
 await settle('PUT',a,0,{ok:true});await tick();assert.equal(await count('GET',a),1);
 await settle('GET',b,0,dates('2','2032-03-04'));await date.waitFor();
 assert.equal(await date.inputValue(),'2032-03-04');
 await saveSettings.click();await wait('PUT',r,1);
 assert.deepEqual(await page.evaluate(p=>window.calls.find(c=>c.method==='PUT'&&c.path===p).body,r),{leadDays:[14,0],expectedLeadDays:[30,7]});
 await page.evaluate(()=>window.setOwner('owner-B'));await wait('GET',b,2);await wait('GET',r,2);
 assert.equal(await date.count(),0);assert.equal(await reminder.count(),0);
 assert.equal(await aborted('PUT',r,0),true);
 await settle('PUT',r,0,{ok:true});await tick();assert.equal(await count('GET',r),2);
 await settle('GET',b,1,dates('3','2033-04-05'));await settle('GET',r,1,{leadDays:[1]});
 await date.waitFor();await reminder.waitFor();assert.equal(await date.inputValue(),'2033-04-05');assert.equal(await reminder.inputValue(),'1');
 const inspection=page.getByLabel('Следующий техосмотр',{exact:true});
 await inspection.fill('2035-01-01');
 await date.fill('2034-05-06');await saveDate.click();await wait('PUT',b,1);
 await settle('PUT',b,0,'offline',true);await wait('GET',b,3);
 await settle('GET',b,2,dates('3','2033-04-05'));await date.waitFor();
 assert.equal(await date.inputValue(),'2034-05-06','Uncertain write retains proposed date');
 assert.equal(await inspection.inputValue(),'2035-01-01','Other unsaved date survives read');
 await page.getByText('Сохранение не подтверждено.',{exact:false}).waitFor();
 await page.getByText('Текущий срок на сервере: 05.04.2033',{exact:false}).waitFor();
 assert.equal(await count('PUT',b),1,'No automatic retry');
 await saveDate.click();await wait('PUT',b,2);
 await settle('PUT',b,1,{item:dates('4','2034-05-06').items[0]});await wait('GET',b,4);
 await settle('GET',b,3,dates('4','2034-05-06'));await date.waitFor();
 assert.equal(await date.inputValue(),'2034-05-06');
 assert.equal(await saveDate.isDisabled(),true);
 await page.getByText('Настройка сохранена и проверена.',{exact:true}).waitFor();
 assert.equal(await inspection.inputValue(),'2035-01-01','Other unsaved date survives successful save');
 await date.fill('2036-06-07');await saveDate.click();await wait('PUT',b,3);
 await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));await tick();
 await settle('PUT',b,2,{ok:true});await tick();
 assert.equal(await count('GET',b),4);assert.equal(await date.count(),0);assert.equal(await reminder.count(),0);
 assert.equal(await aborted('PUT',b,2),true);
 // A fresh session with concurrent settings changes: preserve draft, block stale
 // submission, require explicit rebase, then confirm by read-back.
 await page.evaluate(()=>window.setOwner('owner-C'));await wait('GET',b,5);await wait('GET',r,3);
 await settle('GET',b,4,dates('5',null));await settle('GET',r,2,{leadDays:[30,7]});
 await reminder.waitFor();await reminder.fill('14, 0');
 await page.getByRole('button',{name:'Обновить интервалы напоминаний'}).click();await wait('GET',r,4);
 await settle('GET',r,3,{leadDays:[21,3]});await reminder.waitFor();
 assert.equal(await reminder.inputValue(),'14, 0');
 await page.getByText('Интервалы на сервере изменились',{exact:false}).waitFor();
 assert.equal(await saveSettings.isDisabled(),true);
 await reminder.evaluate(node=>node.form.dispatchEvent(new Event('submit',{bubbles:true,cancelable:true})));
 await tick();assert.equal(await count('PUT',r),1,'Stale draft must not submit');
 await page.getByRole('button',{name:'Применить черновик к новым интервалам'}).click();
 assert.equal(await saveSettings.isEnabled(),true);
 await saveSettings.click();await wait('PUT',r,2);
 assert.deepEqual(await page.evaluate(p=>window.calls.filter(c=>c.method==='PUT'&&c.path===p)[1].body,r),{leadDays:[14,0],expectedLeadDays:[21,3]});
 await settle('PUT',r,1,{leadDays:[14,0]});await wait('GET',r,5);
 await settle('GET',r,4,{leadDays:[14,0]});await reminder.waitFor();
 await page.getByText('Настройка сохранена и проверена.',{exact:true}).waitFor();
 assert.equal(await saveSettings.isDisabled(),true);
 // The server can detect another edit even without an intervening manual GET.
 await reminder.fill('7');
 await saveSettings.click();await wait('PUT',r,3);
 assert.deepEqual(await page.evaluate(p=>window.calls.filter(c=>c.method==='PUT'&&c.path===p)[2].body,r),{leadDays:[7],expectedLeadDays:[14,0]});
 await page.evaluate(p=>window.calls.filter(c=>c.method==='PUT'&&c.path===p)[2].conflict(),r);
 await wait('GET',r,6);await settle('GET',r,5,{leadDays:[30,0]});await reminder.waitFor();
 assert.equal(await reminder.inputValue(),'7');
 await page.getByText('Версия изменилась.',{exact:false}).waitFor();
 assert.equal(await saveSettings.isDisabled(),true);
 await tick();assert.equal(await count('PUT',r),3,'Conflict must not auto-replay');
 await page.getByRole('button',{name:'Отменить изменение'}).click();
 assert.equal(await reminder.inputValue(),'30, 0');
 assert.equal(await saveSettings.isDisabled(),true);
 assert.deepEqual(errors,[]);
 console.log('PASS: maintenance scope, revision, uncertain write, no-op settings and auth fencing');
}finally{await browser.close();}
