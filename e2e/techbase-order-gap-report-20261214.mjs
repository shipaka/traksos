// Real React control and read-state hook; isolated transport, no production requests.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
const origin='http://techbase-gap-ui.invalid';
const bundle=await build({stdin:{sourcefile:'techbase-gap-entry.tsx',loader:'tsx',resolveDir:process.cwd(),
 contents:"import React from 'react'; import {createRoot} from 'react-dom/client'; import {OrderTechBaseContext} from './web/src/screens/orderTechBaseContext.tsx'; createRoot(document.getElementById('root')).render(<OrderTechBaseContext orderId='11111111-2222-4333-8444-555555555555'/>);"},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'techbase-gap-transport',setup(b){
  b.onResolve({filter:/^\.\.\/api\.ts$/},a=>({path:a.path,namespace:'gap-test'}));
  b.onResolve({filter:/^\.\/techMaterialVersion\.tsx$/},a=>({path:a.path,namespace:'gap-test'}));
  b.onLoad({filter:/.*/,namespace:'gap-test'},a=>({loader:'js',contents:a.path.includes('techMaterialVersion')?
   "export function techMaterialPath(){return null;}":
   "export class ApiError extends Error{constructor(status){super(String(status));this.status=status;}} export const onEvent=()=>()=>{}; export const get=path=>window.fixture('GET',path); export const post=(path,body)=>window.fixture('POST',path,body);"}));
 }}]});
const name='Сообщить, что не хватает материала', id='11111111-2222-4333-8444-555555555555';
const root='/api/techbase/orders/'+id;
const js=bundle.outputFiles[0].text;
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage();page.setDefaultTimeout(7500);
 const errors=[];page.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.route('**/*',r=>r.request().url()===origin+'/'?
    r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'}):r.abort());
  await page.goto(origin+'/');
  await page.evaluate(()=>{
   window.calls=[];
   window.fixture=(method,path,body)=>new Promise((resolve,reject)=>window.calls.push({method,path,body,resolve,reject}));
  });
  await page.addScriptTag({content:js});
  const wait=async n=>page.waitForFunction(n=>window.calls.length===n,n);
  const settle=(i,value)=>page.evaluate(([i,value])=>window.calls[i].resolve(value),[i,value]);
  const calls=()=>page.evaluate(()=>window.calls.map(({method,path,body})=>[method,path,body??null]));
  const show=page.getByRole('button',{name:'Материалы по машине из заявки',exact:true});
  const hide=page.getByRole('button',{name:'Скрыть материалы по заявке',exact:true});
  const send=page.getByRole('button',{name,exact:true});
  await show.waitFor();assert.deepEqual(await calls(),[]);
  await show.press('Enter');await wait(1);
  await settle(0,{id,context:null,materials:[]});
  await page.getByText(/не подтверждены марка, модель и год/).waitFor();
  assert.equal(await send.count(),0);assert.deepEqual(await calls(),[['GET',root+'/materials',null]]);
  await hide.press('Enter');await show.press('Enter');await wait(2);
  await settle(1,{id,context:{make:'QA Truck',model:'QA Series',year:2011},materials:[]});
  await send.waitFor();
  assert.equal((await calls()).length,2,'viewing the gap is not a POST');
  await send.evaluate(button=>{button.click();button.click();});
  await wait(3);assert.equal(await page.getByRole('button',{name:'Отправляем…'}).getAttribute('aria-disabled'),'true');
  await page.evaluate(()=>window.calls[2].reject(Error('synthetic timeout')));
  await page.getByText(/Не удалось подтвердить отправку/).waitFor();
  assert.equal((await calls()).length,3,'no automatic retry after uncertain network outcome');
  await send.press('Enter');await wait(4);await settle(3,{recorded:true});
  await page.getByText(/Пробел зарегистрирован/).waitFor();
  assert.equal(await send.getAttribute('aria-disabled'),'true');
  const output=await calls();
  assert.deepEqual(output.slice(2),[['POST',root+'/material-gap',{}],['POST',root+'/material-gap',{}]]);
  assert.deepEqual(errors,[]);
  console.log('PASS explicit gap report, uncertain response and manual deduplicable retry',width,height);
 }finally{await c.close();}
}}finally{await b.close();}
