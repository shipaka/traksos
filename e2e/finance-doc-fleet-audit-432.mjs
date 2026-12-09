// Actual task panel and scoped STO CSS; isolated synthetic read-only transport.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const stubs={
 '../api.ts':`export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
 export const getToken=()=>window.token;
 export const get=()=>{throw Error('unexpected GET')};export const post=()=>{window.writes++;throw Error('unexpected POST')};`,
 './staffCabinetRefresh.tsx':`export const useStaffRead=()=>({data:{scopeId:'scope-A',items:[],nextCursor:null},loading:false,error:null,reload:async()=>{}});`,
 './fleetTaskReceiptStore.ts':`export const fleetTaskReceiptSlot=async()=> 'synthetic-slot';export const fleetTaskReceiptStore=async()=>null;`
};
const bundle=await build({stdin:{sourcefile:'fleet-draft-test.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
 import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
 import {FleetMechanicTaskPanel} from './web/src/screens/fleetMechanicTaskPanel.tsx';
 window.token='test-owner-A';window.writes=0;
 function App(){const [actor,setActor]=useState('A');window.switchActor=setActor;window.token='test-owner-'+actor;return <FleetMechanicTaskPanel path="/api/test/tasks" role="owner" expectedScope="scope-A"/>;}
 createRoot(document.getElementById('root')).render(<App/>);
`},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'read-only-task-fixture',setup(p){p.onResolve({filter:/./},a=>{if(Object.hasOwn(stubs,a.path))return {path:a.path,namespace:'stub'};});p.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));}}]});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:320,height:568}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');await page.addScriptTag({content:bundle.outputFiles[0].text});
 const show=page.getByRole('button',{name:'Рабочие задания',exact:true});
 const title=page.getByLabel('Название задания'),description=page.getByLabel('Что необходимо сделать');
 await show.click();
 await title.fill('   ');
 await page.getByText('Название не может состоять только из пробелов.',{exact:true}).waitFor();
 assert.equal(await title.getAttribute('aria-invalid'),'true');
 assert.equal(await page.getByRole('button',{name:'Назначить задание',exact:true}).isEnabled(),false);
 await title.fill('Проверить прицеп');await description.fill('Учебный черновик');
 const due=page.getByLabel('Срок (необязательно)');
 await due.fill('2020-01-01');
 await page.getByText('Срок уже прошёл по МСК. Для назначения потребуется подтверждение.',{exact:true}).waitFor();
 page.once('dialog',dialog=>dialog.dismiss());
 await page.getByRole('button',{name:'Назначить задание',exact:true}).click();
 assert.equal(await page.evaluate(()=>window.writes),0);
 assert.equal(await title.inputValue(),'Проверить прицеп');
 await due.fill('');
 await page.getByRole('button',{name:'Скрыть задания'}).click();assert.equal(await title.isVisible(),false);
 await show.click();assert.equal(await title.inputValue(),'Проверить прицеп');assert.equal(await description.inputValue(),'Учебный черновик');
 await page.evaluate(()=>window.switchActor('B'));await show.click();await title.waitFor();
 assert.equal(await title.inputValue(),'');assert.equal(await description.inputValue(),'');assert.equal(await page.evaluate(()=>window.writes),0);
 assert.deepEqual(errors,[]);
 await page.setContent('<html class="traksos-browser"><body><div class="app role-service"><div class="desktop-content"><div class="tr-inner-hero" data-route="base/me">Карточка СТО</div><main><div class="card" role="alert">Ошибка чтения<button>Повторить загрузку</button></div><div class="base-setup-intro">Дублирующее вступление</div></main></div></div></body></html>');
 await page.evaluate(()=>document.documentElement.classList.add('traksos-browser'));
 await page.addStyleTag({content:await readFile('web/src/approvedInnerExperience.css','utf8')});
 for(const viewport of [{width:320,height:568},{width:568,height:320},{width:1440,height:900}]){
   await page.setViewportSize(viewport);
   assert.equal(await page.getByRole('button',{name:'Повторить загрузку'}).isVisible(),true);
   assert.equal(await page.locator('.base-setup-intro').isVisible(),false);
 }
 console.log('PASS audit 432: fleet draft collapse/account change and STO error CSS scope');
}finally{await browser.close();}
