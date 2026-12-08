// Real Search component, synthetic read/write transport only.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const stubs={
 '../api.ts': 'export const getToken=()=>window.fixture.token;export const get=path=>new Promise((resolve,reject)=>window.fixture.reads.push({path,resolve,reject}));export const post=path=>new Promise((resolve,reject)=>window.fixture.writes.push({path,resolve,reject}));export const del=()=>Promise.resolve(null);export const rub=n=>Math.round(n/100)+" ₽";export const onEvent=fn=>{window.fixture.listener=fn;return ()=>{if(window.fixture.listener===fn)window.fixture.listener=null;};};',
 '../ui.tsx':'export const useAction=()=>({busy:false,run:async fn=>{try{return await fn()}catch{return undefined}}});export const useToast=()=>message=>window.fixture.toasts.push(message);',
 './roadsideMap.tsx':'export const RoadsideMap=()=>null;'
};
const bundle=await build({
 stdin:{sourcefile:'search-guard-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:
   "import {useState} from 'react';import {createRoot} from 'react-dom/client';import {Search} from './web/src/screens/search.tsx';"+
   "window.fixture={token:'session-A',reads:[],writes:[],toasts:[],done:0};"+
   "function App(){const [d,setD]=useState({id:'synthetic-A',service:'electric'});window.changeOrder=(id,service,token)=>{window.fixture.token=token;setD({id,service})};return <Search d={{...d,search:{candidates:2},autoPick:true,auctionUntil:new Date(Date.now()+600000).toISOString()}} onChosen={()=>window.fixture.done++}/>;}"+
   "createRoot(document.getElementById('root')).render(<App/>);"},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'synthetic-search',setup(b){
   b.onResolve({filter:/./},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'stub'}:undefined);
   b.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
 }}]
});
const browser=await chromium.launch();
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 // A synthetic intercepted origin provides genuine localStorage, unlike about:blank.
 await page.route('http://search-fixture.test/**',route=>route.fulfill({
   status:200,contentType:'text/html',body:'<!doctype html><html><body><div id="root"></div></body></html>'
 }));
 await page.goto('http://search-fixture.test/');
 await page.evaluate(()=>{
   const native=window.setInterval.bind(window);
   window.setInterval=(callback,delay,...args)=>{
     if(delay===10_000){window.tickSearch=()=>callback(...args);return native(()=>{},1_000_000);}
     return native(callback,delay,...args);
   };
 });
 await page.addScriptTag({content:bundle.outputFiles[0].text});
 const offer={id:'offer-one',name:'Тестовый мастер',price:500000,diffPct:0,eta_minutes:20};
 const choose=page.getByRole('button',{name:'Выбрать за 5000 ₽'});
 const reads=n=>page.waitForFunction(n=>window.fixture.reads.length===n,n);
 const resolve=(i,offers)=>page.evaluate(({i,offers})=>window.fixture.reads[i].resolve({offers}),{i,offers});
 const event=type=>page.evaluate(type=>window.fixture.listener({type,orderId:'synthetic-A'}),type);
 await reads(1);await resolve(0,[offer]);await choose.waitFor();
 assert.equal(await choose.isEnabled(),true);
 // Ordinary refresh retains visible cards, but cannot select stale availability.
 await event('order');await reads(2);
 await page.getByText('Проверяем актуальность откликов…').waitFor();
 // Slow request spans multiple polling ticks; do not starve its result.
 await page.evaluate(()=>{window.tickSearch();window.tickSearch();window.tickSearch();});
 assert.equal(await page.evaluate(()=>window.fixture.reads.length),2);
 assert.equal(await choose.isDisabled(),true);
 await choose.evaluate(el=>el.click());
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),0);
 // Connection recovery hides old offers, superseding pending response.
 await event('connection_restored');await reads(3);
 await choose.waitFor({state:'detached'});
 await resolve(1,[offer]);
 await page.evaluate(()=>window.fixture.reads[2].reject(Error('offline')));
 await page.getByRole('alert').waitFor();
 assert.equal(await choose.count(),0);
 await page.getByRole('button',{name:'Повторить',exact:true}).click();
 await reads(4);await resolve(3,[offer]);await choose.waitFor();
 // Once the pending read settles, periodic refresh is active again.
 await page.evaluate(()=>window.tickSearch());
 await reads(5);await resolve(4,[offer]);
 await page.waitForFunction(()=>!document.querySelector('.offer button')?.disabled);
 // Two rapid clicks cannot launch two write callbacks.
 await choose.evaluate(el=>{el.click();el.click();});
 await page.waitForFunction(()=>window.fixture.writes.length===1);
 assert.equal(await page.evaluate(()=>window.fixture.writes[0].path),'/api/orders/synthetic-A/offers/offer-one/choose');
 // Change the account/order while the write is pending; old success cannot
 // notify the new workspace or trigger its parent reload.
 await page.evaluate(()=>{localStorage.setItem('traksos.prio','cheap');window.changeOrder('synthetic-B','consult','session-B');});
 await reads(6);
 assert.equal(await page.evaluate(()=>window.fixture.reads[5].path),'/api/orders/synthetic-B/offers?sort=recommended');
 await resolve(5,[]);
 await choose.waitFor({state:'detached'});
 await page.evaluate(()=>window.fixture.writes[0].resolve({ok:true}));
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.deepEqual(await page.evaluate(()=>({done:window.fixture.done,toasts:window.fixture.toasts})),{done:0,toasts:[]});
 // The offers API, not the stale parent card, owns the deadline.
 const nextSnapshot=async (data)=>{
   const count=await page.evaluate(()=>window.fixture.reads.length);
   await page.evaluate(()=>window.tickSearch());
   await reads(count+1);
   await page.evaluate(({count,data})=>window.fixture.reads[count].resolve(data),{count,data});
   await choose.waitFor();
   await page.waitForFunction(()=>!document.querySelector('.offer button')?.disabled);
 };
 await nextSnapshot({offers:[offer],autoPick:true,until:new Date(Date.now()+120000).toISOString()});
 const countdown=page.getByText(/Выберите сами — или через \d+:\d{2} назначим лучшего/);
 await countdown.waitFor();
 const match=(await countdown.textContent()).match(/через (\d+):(\d{2})/);
 const seconds=Number(match[1])*60+Number(match[2]);
 assert.ok(seconds>=115&&seconds<=120,'Countdown must use the current offers deadline');
 await nextSnapshot({offers:[offer],autoPick:true,until:new Date(Date.now()-1000).toISOString()});
 await page.getByText('Время автоматического выбора истекло — ожидаем подтверждения сервера.').waitFor();
 assert.equal(await page.locator('.search-card .progress').count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),1,'Expired timer must not select an offer locally');
 for(const snapshot of [
   {offers:[offer],autoPick:true,until:null},
   {offers:[offer],autoPick:true,until:'invalid'},
   {offers:[offer],autoPick:false,until:new Date(Date.now()+120000).toISOString()}
 ]){
   await nextSnapshot(snapshot);
   await page.getByText('Выберите исполнителя — остальным сообщим сами').waitFor();
   assert.equal(await countdown.count(),0);
   assert.equal(await page.locator('.search-card .progress').count(),0);
 }
 assert.deepEqual(errors,[]);
 console.log('PASS Search: stale offers, recovery, retry, single choose, session fence and authoritative deadline');
}finally{await browser.close();}
