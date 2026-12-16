// Local synthetic fixture only: never touches a real clipboard, share target,
// logged-in account, or maps service. Exercise the exact production controls.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';

const bundle=await build({
 stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
  import React from 'react';
  import {createRoot} from 'react-dom/client';
  import {setToken} from './web/src/api.ts';
  import {AddressNavigation} from './web/src/screens/AddressNavigation.tsx';
  import {DestinationCard} from './web/src/screens/DestinationCard.tsx';
  const root=createRoot(document.querySelector('#root'));
  window.routeFixture=(kind,id,step)=>root.render(kind==='job'
   ?<AddressNavigation key={id} address={step==='B'?'Учебный адрес B':'Учебный адрес A'}/>
   :<DestinationCard key={id} point={{lat:59,lng:30,address:'Учебный адрес A'}}/>);
  window.switchFixtureAuth=n=>setToken('synthetic-'+n);
 `},
 define:{__API_URL__:'""','process.env.NODE_ENV':'"production"'},
 bundle:true,jsx:'automatic',format:'iife',platform:'browser',write:false,
});
const origin='https://destination-action-fixture.invalid/';
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
try{
 for(const [width,height] of [[1440,900],[390,844]]){
  const context=await browser.newContext(width<500
   ?{...devices['Pixel 7'],viewport:{width,height},serviceWorkers:'block'}
   :{viewport:{width,height},serviceWorkers:'block'});
  try{
   const unexpected=[];
   await context.route('**/*',route=>{
    if(route.request().url()===origin)return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'});
    unexpected.push(route.request().url());return route.abort();
   });
   await context.addInitScript(()=>{
    window.destinationMock={copy:[],share:[],prompts:[]};
    const m=window.destinationMock;
    Object.defineProperty(navigator,'clipboard',{value:{writeText:value=>new Promise((resolve,reject)=>m.copy.push({value,resolve,reject}))},configurable:true});
    Object.defineProperty(navigator,'share',{value:value=>new Promise((resolve,reject)=>m.share.push({value,resolve,reject})),configurable:true});
    window.prompt=(_label,value)=>{m.prompts.push(value);return '';};
   });
   const p=await context.newPage(),errors=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.goto(origin);
   await p.addScriptTag({content:bundle.outputFiles[0].text});
   const copy=p.getByRole('button',{name:'Скопировать адрес',exact:true});
   const share=p.getByRole('button',{name:'Поделиться точкой',exact:true});
   const refresh=async(kind,id,step='A')=>{
    // Frame after the commit is needed even for two jobs with identical names
    // and addresses: the replacement must actually have reached the DOM.
    const action=kind==='job'?copy:share;
    const former=await action.count()?await action.elementHandle():null;
    await p.evaluate(args=>window.routeFixture(...args),[kind,id,step]);
    if(former)await p.waitForFunction(old=>!old.isConnected,former);
    await action.waitFor({state:'visible'});
   };
   const settle=async(type,index,ok=false)=>{
    await p.evaluate(([type,index,ok])=>{
     const action=window.destinationMock[type][index];
     if(!action)throw Error('Missing fixture action: '+type+'/'+index);
     if(ok)action.resolve();else action.reject(Error('synthetic late rejection'));
     return new Promise(requestAnimationFrame);
    },[type,index,ok]);
   };
   const state=()=>p.evaluate(()=>{const m=window.destinationMock;return {copies:m.copy.map(x=>x.value),shares:m.share.length,prompts:m.prompts};});
   await p.evaluate(()=>window.switchFixtureAuth('A'));

   await refresh('job','fixture-job-1');await copy.click();
   await refresh('job','fixture-job-2');await settle('copy',0);
   assert.deepEqual(await state(),{copies:['Учебный адрес A'],shares:0,prompts:[]},'different job with the same address');

   await refresh('point','fixture-order-1');await share.click();
   await refresh('point','fixture-order-2');await settle('share',0);
   assert.deepEqual(await state(),{copies:['Учебный адрес A'],shares:1,prompts:[]},'stale share must not start a copy');

   await refresh('job','fixture-job-3');await copy.click();
   await p.evaluate(()=>{window.switchFixtureAuth('B');window.switchFixtureAuth('A');});
   await settle('copy',1);
   assert.equal((await state()).prompts.length,0,'same token after auth switch must not inherit actions');

   await refresh('job','fixture-job-4','B');await copy.click();await copy.click();
   await settle('copy',3,true);await settle('copy',2);
   await p.getByRole('status').getByText('Адрес скопирован.',{exact:true}).waitFor();
   assert.equal((await state()).prompts.length,0,'older completion must not undo new action');
   await copy.click();await settle('copy',4);
   assert.deepEqual((await state()).prompts,['Учебный адрес B'],'current manual fallback still works');
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS synthetic destination actions, stale job/auth and fresh fallback',width);
  }finally{await context.close();}
 }
}finally{await browser.close();}
