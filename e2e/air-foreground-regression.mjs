// Isolated Chromium regression of the actual DriverAir React component.
// Synthetic reads are controlled explicitly; no real account, SMS or network writes.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const stubs={
  '../api.ts':`
    export function getToken(){return 'synthetic-driver-token';}
    export class ApiError extends Error {}
    export const getSessionEpoch=()=>0;
    export function get(path){
      return new Promise((resolve,reject)=>window.__airTest.requests.push({path,resolve,reject}));
    }
    export async function post(){throw Error('Unexpected write in read-only Air regression');}
  `,
  '../ui.tsx':`
    export function useMe(){return {me:{id:'synthetic-driver',roles:['client','driver']}};}
    export function Back(){return null;}
  `
};
const bundle=await build({
  stdin:{sourcefile:'air-regression-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
    import {createRoot} from 'react-dom/client';
    import {DriverAir} from './web/src/screens/driverAir.tsx';
    window.__airTest={requests:[],visible:true,online:true};
    Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__airTest.visible?'visible':'hidden'});
    Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>window.__airTest.online});
    createRoot(document.getElementById('root')).render(<DriverAir/>);
  `},
  bundle:true,write:false,outfile:'air-foreground.js',platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'air-isolated-api',setup(b){
    b.onResolve({filter:/./},a=>a.importer.endsWith('/web/src/screens/driverAir.tsx')&&Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'air-stub'}:undefined);
    b.onLoad({filter:/./,namespace:'air-stub'},a=>({contents:stubs[a.path],loader:'tsx'}));
  }}]
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  // Control the production polling interval without freezing browser render frames.
  await page.evaluate(()=>{
    const nativeSet=window.setInterval.bind(window),nativeClear=window.clearInterval.bind(window);
    const callbacks=new Map();let next=-1;
    window.__airPolls=callbacks;
    window.setInterval=(callback,delay,...args)=>{
      if(delay!==12000||typeof callback!=='function')return nativeSet(callback,delay,...args);
      const id=next--;callbacks.set(id,()=>callback(...args));return id;
    };
    window.clearInterval=id=>{if(callbacks.has(id)){callbacks.delete(id);return;}nativeClear(id);};
  });
  const tick=()=>page.evaluate(()=>window.__airPolls.forEach(callback=>callback()));
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const log=page.getByRole('log',{name:'Сообщения эфира'});
  const composer=page.getByRole('textbox',{name:'Сообщение в эфир'});
  const count=()=>page.evaluate(()=>window.__airTest.requests.length);
  const waitCount=n=>page.waitForFunction(n=>window.__airTest.requests.length===n,n);
  const answer=(index,value)=>page.evaluate(({index,value})=>{
    const request=window.__airTest.requests[index];
    if(request.path!=='/api/air/messages')throw Error('Unexpected GET: '+request.path);
    request.resolve(value);
  },{index,value});
  const message=(id,body)=>({id,author:'Синтетический водитель',body,isBot:false,createdAt:'2026-11-25T12:00:00Z'});
  const snapshot=(tail,body,canPost=true)=>({
    messages:[...Array.from({length:20},(_,i)=>message('stable-'+i,'Сообщение '+i)),message(tail,body)],
    botEnabled:false,canModerate:false,canConfigure:false,canPost,publicForDrivers:true
  });
  const gap=()=>log.evaluate(el=>el.scrollHeight-el.clientHeight-el.scrollTop);
  const waitBottom=()=>page.waitForFunction(()=>{
    const el=document.querySelector('[role="log"]');
    return el.scrollHeight-el.clientHeight-el.scrollTop<5;
  });
  const visibility=visible=>page.evaluate(visible=>{
    window.__airTest.visible=visible;
    document.dispatchEvent(new Event('visibilitychange'));
  },visible);
  const connectivity=online=>page.evaluate(online=>{
    window.__airTest.online=online;
    window.dispatchEvent(new Event(online?'online':'offline'));
  },online);
  await waitCount(1);
  await answer(0,snapshot('tail-a','Первый хвост'));
  await log.getByText('Первый хвост',{exact:true}).waitFor();
  await composer.waitFor();
  await waitBottom();

  // The bounded feed stays at 21 rows. A new tail must still follow the end.
  await tick();
  await waitCount(2);
  // Repeated ticks and redundant online notification must not replace a pending read.
  await tick();
  await tick();
  await connectivity(true);
  assert.equal(await count(),2,'Slow pending poll was superseded by another read');
  await answer(1,snapshot('tail-b','Новый хвост '+('длинная строка '.repeat(70))));
  await log.getByText(/^Новый хвост/).waitFor();
  assert.equal(await log.locator('.card.flat').count(),21);
  await waitBottom();

  // A reader deliberately scrolled up must not be thrown to the newest row.
  await log.evaluate(el=>{el.scrollTop=0;el.dispatchEvent(new Event('scroll'));});
  assert.ok(await gap()>96,'Fixture must have an independently scrollable log');
  await tick();
  await waitCount(3);
  await answer(2,snapshot('tail-c','Хвост при чтении старых сообщений'));
  await log.getByText('Хвост при чтении старых сообщений',{exact:true}).waitFor();
  assert.ok(await gap()>96,'New tail moved an older-message reader to the bottom');

  // Suspend a pending poll, resume immediately without waiting another 12s,
  // resolve the newer response first, then release the obsolete permissions.
  await tick();
  await waitCount(4);
  await visibility(false);
  await composer.waitFor({state:'hidden'});
  await tick();
  assert.equal(await count(),4,'Hidden tab started a background poll');
  await visibility(true);
  await waitCount(5);
  await answer(4,snapshot('fresh','Свежий снимок',false));
  await log.getByText('Свежий снимок',{exact:true}).waitFor();
  await answer(3,snapshot('obsolete','Устаревший снимок',true));
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await log.getByText('Устаревший снимок',{exact:true}).count(),0);
  assert.equal(await log.getByText('Свежий снимок',{exact:true}).count(),1);
  assert.equal(await composer.count(),0,'Stale response restored revoked compose permission');

  await connectivity(false);
  await page.getByRole('alert').getByText(/Нет связи с сервером/).waitFor();
  await tick();
  assert.equal(await count(),5,'Offline tab started a poll');
  await connectivity(true);
  await waitCount(6);
  await answer(5,snapshot('online','После восстановления связи'));
  await log.getByText('После восстановления связи',{exact:true}).waitFor();
  await composer.waitFor();

  // Reopening with the SAME tail still rebuilds the cleared scrollable DOM.
  // A bottom reader must not be left at the top simply because no ID changed.
  await log.evaluate(el=>{el.scrollTop=el.scrollHeight;el.dispatchEvent(new Event('scroll'));});
  await waitBottom();
  await visibility(false);
  await composer.waitFor({state:'hidden'});
  await visibility(true);
  await waitCount(7);
  await answer(6,snapshot('online','После восстановления связи'));
  await composer.waitFor();
  await log.getByText('После восстановления связи',{exact:true}).waitFor();
  await waitBottom();
  // A failed/expired request releases the slot; the next tick can recover.
  await tick();
  await waitCount(8);
  await page.evaluate(()=>window.__airTest.requests[7].reject(new Error('Response deadline exceeded')));
  await page.getByRole('alert').getByText('Response deadline exceeded').waitFor();
  await tick();
  await waitCount(9);
  await answer(8,snapshot('recovered','Эфир восстановлен'));
  await log.getByText('Эфир восстановлен',{exact:true}).waitFor();
  await composer.waitFor();
  assert.deepEqual(errors,[]);
  console.log('PASS Air: bounded tail, reading position, foreground generation, offline/reconnect, same-tail rehydration');
}finally{await browser.close();}
