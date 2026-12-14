// Real Search component, synthetic read/write transport only.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const stubs={
 '../api.ts': 'export class ApiError extends Error{constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}export const getToken=()=>window.fixture.token;export const getSessionEpoch=()=>window.fixture.epoch;export const get=path=>new Promise((resolve,reject)=>window.fixture.reads.push({path,resolve,reject}));export const post=(path,body)=>new Promise((resolve,reject)=>window.fixture.writes.push({path,body,resolve,reject}));export const del=path=>new Promise((resolve,reject)=>window.fixture.writes.push({path,method:"DELETE",resolve,reject}));export const rub=n=>Math.round(n/100)+" ₽";export const onEvent=fn=>{window.fixture.listener=fn;return ()=>{if(window.fixture.listener===fn)window.fixture.listener=null;};};',
 '../ui.tsx':'export const useAction=()=>({busy:false,run:async fn=>{try{return await fn()}catch{return undefined}}});export const useToast=()=>message=>window.fixture.toasts.push(message);',
 './roadsideMap.tsx':'export const RoadsideMap=()=>null;'
};
stubs['./web/src/api.ts']=stubs['../api.ts'];
// Resolve both import paths to one module identity for instanceof checks.
const canonicalStub=path=>path==='./web/src/api.ts'?'../api.ts':path;
const bundle=await build({
 stdin:{sourcefile:'search-guard-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:
   "import {useState} from 'react';import {createRoot} from 'react-dom/client';import {Search,OfferForm} from './web/src/screens/search.tsx';import {ApiError} from './web/src/api.ts';"+
   "window.fixture={token:'session-A',epoch:0,reads:[],writes:[],toasts:[],done:0};"+
   "function App(){const [d,setD]=useState({id:'synthetic-A',service:'electric'});window.changeOrder=(id,service,token)=>{if(window.fixture.token!==token)window.fixture.epoch++;window.fixture.token=token;setD({id,service})};return <Search d={{...d,search:{candidates:2},autoPick:true,auctionUntil:new Date(Date.now()+600000).toISOString()}} onChosen={()=>window.fixture.done++}/>;}"+
   "createRoot(document.getElementById('root')).render(<App/>);const host=document.createElement('div');host.id='performer-offer-fixture';document.body.appendChild(host);const offerRoot=createRoot(host);window.mountOfferForm=(orderId)=>offerRoot.render(<OfferForm orderId={orderId} compact limits={{usual:100000,floor:90000,ceil:120000}} myPrice={105000} onDone={()=>window.fixture.offerReads=(window.fixture.offerReads||0)+1}/>);window.rejectOfferConflict=i=>window.fixture.writes[i].reject(new ApiError(409,'too_late','Conflict'));"},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'synthetic-search',setup(b){
   b.onResolve({filter:/./},a=>Object.hasOwn(stubs,a.path)?{path:canonicalStub(a.path),namespace:'stub'}:undefined);
   b.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
 }}]
});
const browser=await chromium.launch({
 ...(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{}),
 ...(process.env.CHROMIUM_ARGS_JSON?{args:JSON.parse(process.env.CHROMIUM_ARGS_JSON)}:{}),
});
try{
 const [width,height]=(process.env.SEARCH_TEST_VIEWPORT??'390x844').split('x').map(Number);
 const page=await browser.newPage({viewport:{width,height}});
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
 const offer={id:'offer-one',name:'Тестовый мастер',price:500000,hour_price:200000,status:'active',diffPct:0,eta_minutes:20};
 const choose=page.getByRole('button',{name:'Посмотреть условия'});
 const dialog=page.getByRole('dialog',{name:'Условия отклика'});
 const confirm=dialog.getByRole('button',{name:'Подтвердить выбор'});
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
 await page.waitForFunction(()=>{const button=document.querySelector('.offer button');return !!button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true';});
 // Opening and canceling never write, and Escape restores the opener.
 await choose.click();
 await dialog.waitFor();
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),0);
 await page.keyboard.press('Escape');
 await dialog.waitFor({state:'detached'});
 assert.equal(await choose.evaluate(el=>document.activeElement===el),true);
 await choose.click();
 await reads(5);
 await event('order');await reads(6);
 await dialog.getByText('Проверяем актуальность отклика…',{exact:true}).waitFor();
 assert.equal(await confirm.isDisabled(),true);
 await resolve(5,[{...offer,price:650000}]);
 await dialog.getByRole('button',{name:'Посмотреть обновлённые условия'}).waitFor();
 assert.equal(await confirm.isDisabled(),true);
 assert.equal(await dialog.getByText('5000 ₽',{exact:true}).isVisible(),true,'old terms stay stable in review');
 await dialog.getByRole('button',{name:'Посмотреть обновлённые условия'}).click();
 assert.equal(await dialog.getByText('6500 ₽',{exact:true}).isVisible(),true);
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),0);
 // Two rapid confirmations cannot launch two writes.
 await confirm.evaluate(el=>{el.click();el.click();});
 await page.waitForFunction(()=>window.fixture.writes.length===1);
 assert.deepEqual(await page.evaluate(()=>window.fixture.writes[0].body),
   {reviewed:{price:650000,hourPrice:200000,etaMinutes:20}});
 assert.equal(await page.evaluate(()=>window.fixture.writes[0].path),'/api/orders/synthetic-A/offers/offer-one/choose');
 // Change the account/order while the write is pending; old success cannot
 // notify the new workspace or trigger its parent reload.
 await page.evaluate(()=>{localStorage.setItem('traksos.prio','cheap');window.changeOrder('synthetic-B','consult','session-B');});
 await reads(7);
 assert.equal(await page.evaluate(()=>window.fixture.reads[6].path),'/api/orders/synthetic-B/offers?sort=recommended');
 await resolve(6,[]);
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
   await page.waitForFunction(()=>{const button=document.querySelector('.offer button');return !!button&&!button.disabled&&button.getAttribute('aria-disabled')!=='true';});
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
 // Exercise the real performer form as well as the client-side search above.
 await page.evaluate(()=>window.mountOfferForm('performer-A'));
 const form=page.locator('#performer-offer-fixture');
 const withdraw=form.getByRole('button',{name:'Отозвать отклик'});
 await withdraw.waitFor();
 assert.equal(await form.getByRole('button',{name:/Беру за/}).count(),0);
 await form.getByRole('button',{name:'Изменить цену'}).click();
 const plus=form.getByRole('button',{name:'Увеличить цену на 50 ₽'});
 await plus.click();
 await form.getByRole('button',{name:'Предложить 1100 ₽'}).waitFor();
 await form.getByRole('button',{name:'Назад к отклику'}).click();
 await withdraw.waitFor();
 const before=await page.evaluate(()=>window.fixture.writes.length);
 await withdraw.evaluate(el=>{el.click();el.click();});
 await page.waitForFunction(n=>window.fixture.writes.length===n+1,before);
 assert.deepEqual(await page.evaluate(i=>({path:window.fixture.writes[i].path,method:window.fixture.writes[i].method}),before),
   {path:'/api/orders/performer-A/offers',method:'DELETE'});
 await page.evaluate(i=>window.rejectOfferConflict(i),before);
 await form.getByRole('status').filter({hasText:'Повторный отклик заблокирован'}).waitFor();
 assert.equal(await withdraw.count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.offerReads??0),0);
 const verify=form.getByRole('button',{name:'Сверить список предложений'});
 await verify.waitFor();
 assert.equal(await verify.evaluate(e=>e===document.activeElement),true);
 const readBefore=await page.evaluate(()=>window.fixture.reads.length);
 await verify.click();
 await reads(readBefore+1);
 assert.equal(await page.evaluate(i=>window.fixture.reads[i].path,readBefore),'/api/performer/auctions');
 await page.evaluate(i=>window.fixture.reads[i].reject(new Error('offline')),readBefore);
 await form.getByRole('alert').filter({hasText:'Не удалось сверить'}).waitFor();
 assert.equal(await withdraw.count(),0);
 await verify.click();await reads(readBefore+2);
 await page.evaluate(i=>window.fixture.reads[i].resolve([{order_id:'other-offer',my_price:105000,limits:{usual:100000,floor:90000,ceil:120000}}]),readBefore+1);
 await form.getByRole('alert').filter({hasText:'Карточка изменилась'}).waitFor();
 assert.equal(await withdraw.count(),0);
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),before+1);
 assert.equal(await page.evaluate(()=>window.fixture.offerReads),1);
 await verify.click();await reads(readBefore+3);
 await page.evaluate(i=>window.fixture.reads[i].resolve([{order_id:'performer-A',my_price:105000,limits:{usual:100000,floor:90000,ceil:120000}}]),readBefore+2);
 await withdraw.waitFor();
 assert.equal(await page.evaluate(()=>window.fixture.offerReads),1);
 assert.equal(await page.evaluate(()=>window.fixture.writes.length),before+1);
 // A different order is a new form, not a write retry against the old order.
 await page.evaluate(()=>window.mountOfferForm('performer-B'));
 await withdraw.waitFor();
 await withdraw.click();
 await page.waitForFunction(n=>window.fixture.writes.length===n+2,before);
 assert.equal(await page.evaluate(i=>window.fixture.writes[i].path,before+1),'/api/orders/performer-B/offers');
 await page.evaluate(i=>window.fixture.writes[i].resolve(null),before+1);
 await page.waitForFunction(()=>window.fixture.offerReads===2);
 assert.deepEqual(errors,[]);
 console.log('PASS Search: stale offers, recovery, retry, single choose, session fence and authoritative deadline',width+'×'+height);
}finally{await browser.close();}
