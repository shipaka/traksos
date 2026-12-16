
import { build } from 'esbuild';
import { chromium } from 'playwright';
// Actual Work and LocationSharing React code; all network and GPS callbacks
// are isolated from real devices, SMS, accounts and payment services.
const stubs={"../api.ts":"export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}\nexport function get(path){\n if(path==='/api/performer/incoming')return new Promise(resolve=>window.__callReads.push({resolve,as:window.__mockMe.id}));\n if(path.includes('orders?as=performer'))\n  return Promise.resolve([{id:window.__mockMe.id+'-order',number:window.__mockMe.id==='master-1'?101:202,service:'electric',status:'accepted',address:'Склад тест'}]);\n if(path==='/api/performer/auctions')return Promise.resolve([]);\n if(path==='/api/performer/balance')return Promise.resolve({to_pay:window.__mockMe.id==='master-1'?10000:20000,cash_debt:0,paused:false});\n return Promise.resolve([]);\n}\nexport function post(path,body){window.__posts.push({path,body,as:window.__mockMe.id});return Promise.resolve({ok:true});}\nexport function put(){return Promise.resolve({ok:true});}\nexport const rub=v=>String(v??0)+' ₽';\nexport function onEvent(fn){window.__callListeners.add(fn);return ()=>window.__callListeners.delete(fn);}\nexport function getToken(){return window.__token;}\nexport function getSessionEpoch(){return window.__sessionEpoch;}\nexport function api(method,path,body,options){\n window.__posts.push({path,body,as:window.__mockMe.id});\n return new Promise((resolve,reject)=>{\n  const request={resolve,reject,signal:options.signal};window.__gpsRequests.push(request);\n });\n}","../dict.ts":"export const BRANDS=[];export const BRAND_LEVELS=[];\nexport const LINE={online:'Свободен',offline:'Не на линии',on_call:'На звонке',on_job:'На выезде',busy:'Перерыв'};\nexport const SERVICES={electric:{name:'Электрика'}};","../ui.tsx":"import {useEffect,useState} from 'react';\nexport function useMe(){return {me:window.__mockMe,mode:window.__mode,reload:async()=>{window.__reloads++;}};}\nexport function useAction(){return {busy:false,run:async(fn)=>fn()};}\nexport function useLoad(fn,deps=[]){\n const [data,setData]=useState(null);\n const reload=async()=>{const v=await fn();setData(v);};\n useEffect(()=>{let active=true;fn().then(v=>{if(active)setData(v)});return()=>{active=false}},deps);\n return {data,error:null,reload};\n}\nexport function go(path){window.__go=path;}\nexport function Loading(){return null;}\nexport function Field({children}){return <div>{children}</div>;}\nexport function RubInput(){return null;}\nexport function Back(){return null;}\nexport function LiveStrip(){return null;}\nexport function useToast(){return ()=>{};}","./search.tsx":"export function OfferForm(){return null;}","./ops.tsx":"export function WorkerNotices(){return null;}","../verifiedBadge.tsx":"export function VerifiedBadge(){return null;}","./ecuHandoffs.tsx":"export function EcuStationWorkspace(){return null;}","../vehicleVisual.tsx":"export function VehiclePhotoLink(){return null;}","./androidWorkspaces.tsx":"export function useMobileWorkspace(){return false;}export function AndroidPerformerWorkspace(){return null;}","./performerCabinet.tsx":"export function PerformerHub(){return null;}"};
const bundle=await build({
 stdin:{contents:"import React from 'react';\nimport {createRoot} from 'react-dom/client';\nimport {Work,LocationSharing,PerformerGpsProvider,IncomingCall} from './web/src/screens/performer.tsx';\nconst root=createRoot(document.getElementById('root'));\nwindow.__posts=[];window.__reloads=0;window.__gpsRequests=[];window.__callReads=[];window.__callListeners=new Set();\nwindow.__callEvent=e=>{for(const fn of window.__callListeners)fn(e);};\nwindow.__token=null;window.__sessionEpoch=0;window.__mode='performer';window.__visible='visible';\nObject.defineProperty(document,'visibilityState',{configurable:true,get:()=>window.__visible});\nwindow.__visibility=value=>{window.__visible=value;document.dispatchEvent(new Event('visibilitychange'));};\nwindow.__watchers=[];window.__cleared=[];window.__fixes=[];\nconst realNow=Date.now;let gpsOffset=0;Date.now=()=>realNow()+gpsOffset;\nwindow.__advanceGpsClock=ms=>{gpsOffset+=ms;};\nObject.defineProperty(navigator,'geolocation',{configurable:true,value:{\n watchPosition:(success,error,opts)=>{const id=window.__watchers.length+1;window.__watchers.push({id,success,error});return id;},\n clearWatch:id=>{window.__cleared.push(id);},\n getCurrentPosition:(success,error,opts)=>{window.__fixes.push({success,error,opts});}\n}});\nconst makeUser=(id,verification)=>({id,roles:['master'],name:id,\n performer:{kind:'master',line_status:'offline',verification,submitted_at:null,\n specialties:['electric'],brands:{},schedule:{on:false}}});\nwindow.__users={\n first:makeUser('master-1','pending'),second:makeUser('master-2','approved')\n};\nwindow.__render=(view,user='first',route='work',line='online',roleMode='performer',demo=false)=>{\n const next=window.__users[user].id+'-token';\n if(window.__token!==next){window.__token=next;window.__sessionEpoch+=1;window.dispatchEvent(new Event('traksos-auth-session-change'));}\n window.__mockMe={...window.__users[user],performer:{...window.__users[user].performer,line_status:view==='gps'?line:'offline'}};\n window.__mode=roleMode;\n if(demo)sessionStorage.setItem('traksos.sandboxMode','1');else sessionStorage.removeItem('traksos.sandboxMode');\n if(view==='calls'){root.render(React.createElement(IncomingCall));return;}\n root.render(React.createElement(PerformerGpsProvider,{routeSection:route},\n   React.createElement(view==='gps'?LocationSharing:Work)));\n};\nwindow.__render('work');",resolveDir:process.cwd(),sourcefile:'performer-line-proof.tsx',loader:'tsx'},
 bundle:true,write:false,outdir:'./e2e/.tmp-performer-line',platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'no-live-external-modules',setup(b){
   b.onResolve({filter:/./},args=>{
     if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'performer-line-stub'};
   });
   b.onLoad({filter:/./,namespace:'performer-line-stub'},args=>({
     resolveDir:process.cwd(),
     contents:stubs[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js'
   }));
 }}]
});
const source=bundle.outputFiles.find(f=>f.path.endsWith('.js'))?.text;
if(!source)throw Error('Cannot compile real performer React workspace');
const browser=await chromium.launch();
const check=(condition,message)=>{if(!condition)throw Error(message)};
try{
 const page=await browser.newPage({viewport:{width:1440,height:900},locale:'ru-RU'});
 const errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('https://gps.test/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'}));
 await page.goto('https://gps.test/');
 await page.addScriptTag({content:source});
 await page.getByRole('heading',{name:'master-1'}).waitFor();
 await page.getByText(/№101/).first().waitFor();

 // Verification is voluntary: the real desktop line controls must be usable
 // before the person has uploaded verification documents.
 await page.getByText('Пройдите проверку',{exact:true}).first().waitFor();
 const status=page.getByRole('button',{name:/Статус · Не на линии/});
 check(await status.isEnabled(),'Unverified master cannot open desktop line controls');
 await status.click();
 await page.getByRole('button',{name:/Свободен/}).click();
 await page.waitForFunction(()=>window.__posts.some(p=>p.path==='/api/performer/line'));
 const linePost=await page.evaluate(()=>window.__posts.find(p=>p.path==='/api/performer/line'));
 check(linePost.body.lineStatus==='online','Desktop line toggle did not use existing API');

 // Same route, different account: no previous user's orders or balance.
 await page.evaluate(()=>window.__render('work','second'));
 await page.getByText(/№202/).first().waitFor();
 check(await page.getByText(/№101/).count()===0,'Previous worker order leaked after switching account');
 await page.getByText('20000 ₽',{exact:false}).first().waitFor();
 check(await page.getByText('10000 ₽',{exact:false}).count()===0,'Old worker balance remained visible');

 // The provider stays mounted across approved work routes, and success
 // requires a server response. Real device GPS and network are stubbed.
 await page.evaluate(()=>window.__render('gps','first'));
 await page.waitForFunction(()=>window.__watchers.length===1);
 await page.evaluate(()=>window.__watchers[0].success({timestamp:Date.now(),coords:{latitude:59.9,longitude:30.2}}));
 await page.waitForFunction(()=>window.__gpsRequests.length===1);
 await page.getByText('Передаю свежие координаты серверу…',{exact:true}).waitFor();
 await page.evaluate(()=>window.__gpsRequests[0].resolve({ok:true}));
 await page.getByText(/Геолокация получена сервером/).waitFor();
 for(const route of ['order','menu','work']){
   await page.evaluate(route=>window.__render('gps','first',route),route);
   await page.getByText(/Геолокация получена сервером/).waitFor();
   check(await page.evaluate(()=>window.__watchers.length===1&&window.__cleared.length===0),
     'Navigation recreated GPS watcher on '+route);
 }
 // Hidden document stops physical collection and invalidates queued callbacks.
 await page.evaluate(()=>window.__visibility('hidden'));
 await page.waitForFunction(()=>window.__cleared.includes(1));
 await page.evaluate(()=>window.__watchers[0].success({timestamp:Date.now(),coords:{latitude:10,longitude:10}}));
 check(await page.evaluate(()=>window.__gpsRequests.length===1),'Hidden page uploaded a queued point');
 await page.evaluate(()=>window.__visibility('visible'));
 await page.waitForFunction(()=>window.__watchers.length===2);
 await page.evaluate(()=>window.__watchers[1].success({timestamp:Date.now(),coords:{latitude:59.8,longitude:30.1}}));
 await page.waitForFunction(()=>window.__gpsRequests.length===2);
 // Replace account while request is in flight; even a successful late reply
 // cannot mark the new user's position as delivered.
 await page.evaluate(()=>window.__render('gps','second'));
 await page.waitForFunction(()=>window.__watchers.length===3&&window.__cleared.includes(2)&&window.__gpsRequests[1].signal.aborted);
 await page.evaluate(()=>{
   window.__gpsRequests[1].resolve({ok:true});
   window.__watchers[1].success({timestamp:Date.now(),coords:{latitude:10,longitude:10}});
 });
 await page.getByText('Определяю место…',{exact:true}).waitFor();
 check(await page.evaluate(()=>window.__gpsRequests.length===2),'Old account callback uploaded a point');
 await page.evaluate(()=>window.__watchers[2].success({timestamp:Date.now(),coords:{latitude:60,longitude:31}}));
 await page.waitForFunction(()=>window.__gpsRequests.length===3);
 const latest=await page.evaluate(()=>window.__posts.filter(p=>p.path==='/api/performer/location').at(-1));
 check(latest.as==='master-2'&&latest.body.lat===60&&Number.isSafeInteger(latest.body.sampledAt),'New GPS watcher submitted wrong account or coordinates');
 await page.evaluate(()=>window.__gpsRequests[2].resolve({ok:true,accepted:false}));
 await page.getByText(/Сервер не подтвердил координаты/).waitFor();
 // Offline, wrong role, sandbox and non-work routes must not collect GPS.
 await page.evaluate(()=>window.__render('gps','second','work','offline'));
 await page.waitForFunction(()=>window.__cleared.includes(3));
 for(const args of [['work','online','client',false],['work','online','performer',true],['privacy','online','performer',false]]){
   await page.evaluate(args=>window.__render('gps','second',...args),args);
   await page.getByRole('status').or(page.getByText(/Тестовый режим: GPS устройства отключён/)).first().waitFor();
   check(await page.evaluate(()=>window.__watchers.length===3),'GPS started in excluded scope '+args.join('/'));
 }
 // A stationary, visible worker still obtains a new actual fix after 30s.
 await page.evaluate(()=>window.__render('gps','second'));
 await page.waitForFunction(()=>window.__watchers.length===4);
 await page.evaluate(()=>window.__watchers[3].success({timestamp:Date.now(),coords:{latitude:60,longitude:31}}));
 await page.waitForFunction(()=>window.__gpsRequests.length===4);
 await page.evaluate(()=>window.__gpsRequests[3].resolve({ok:true}));
 await page.getByText(/Геолокация получена сервером/).waitFor();
 const baseline=await page.evaluate(()=>window.__fixes.length);
 await page.evaluate(()=>window.__advanceGpsClock(31_000));
 await page.waitForFunction(n=>window.__fixes.length===n+1,baseline);
 const options=await page.evaluate(()=>window.__fixes.at(-1).opts);
 check(options.maximumAge===0,'Stationary refresh requested a cached position');
 await page.evaluate(()=>window.__fixes.at(-1).success({timestamp:Date.now(),coords:{latitude:60,longitude:31}}));
 await page.waitForFunction(()=>window.__gpsRequests.length===5);
 await page.evaluate(()=>window.__gpsRequests[4].resolve({ok:true}));
 await page.getByText(/Геолокация получена сервером/).waitFor();
 await page.evaluate(()=>window.__advanceGpsClock(31_000));
 await page.waitForFunction(n=>window.__fixes.length===n+2,baseline);
 await page.evaluate(()=>window.__visibility('hidden'));
 await page.waitForFunction(()=>window.__cleared.includes(4));
 await page.evaluate(()=>window.__fixes.at(-1).success({timestamp:Date.now(),coords:{latitude:61,longitude:31}}));
 check(await page.evaluate(()=>window.__gpsRequests.length===5),'Late one-shot fix uploaded after hiding workspace');

 // Actual IncomingCall and actual native bridge: account/revision fences and
 // listener lifetime across route remounts, with synthetic network only.
 await page.evaluate(()=>window.__render('calls','first'));
 await page.waitForFunction(()=>window.__callReads.length===1);
 await page.evaluate(()=>window.__render('calls','second'));
 await page.waitForFunction(()=>window.__callReads.length===2);
 await page.evaluate(()=>{
   const row=(id,brand)=>({order_id:id,service:'electric',brand,ring_until:new Date(Date.now()+120000).toISOString()});
   window.__callRow=row;
   window.__callReads[1].resolve([row('new-call','NEW-SESSION')]);
 });
 await page.getByRole('heading',{name:/NEW-SESSION/}).waitFor();
 await page.evaluate(()=>window.__callReads[0].resolve([window.__callRow('old-call','OLD-SESSION')]));
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 check(await page.getByRole('heading',{name:/OLD-SESSION/}).count()===0,'Old account incoming call leaked');
 check(await page.getByRole('heading',{name:/NEW-SESSION/}).count()===1,'Late snapshot erased new account');
 await page.evaluate(()=>window.__callEvent({type:'hello'}));
 await page.waitForFunction(()=>window.__callReads.length===3);
 await page.evaluate(()=>window.__callEvent({type:'call_missed',orderId:'new-call'}));
 await page.waitForFunction(()=>window.__callReads.length===4);
 await page.getByRole('alertdialog').waitFor({state:'hidden'});
 await page.evaluate(()=>{window.__callReads[2].resolve([window.__callRow('new-call','NEW-SESSION')]);window.__callReads[3].resolve([]);});
 await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
 check(await page.getByRole('alertdialog').count()===0,'Removed call resurrected from stale snapshot');
 // Remount the overlay as it happens when changing the outer route.
 await page.evaluate(()=>window.__render('work','second'));
 await page.getByRole('heading',{name:'master-2'}).waitFor();
 await page.evaluate(()=>window.__render('calls','second'));
 await page.waitForFunction(()=>window.__callReads.length===5);
 await page.evaluate(()=>window.__callReads[4].resolve([]));
 const dispatchNative=(action)=>window.dispatchEvent(new CustomEvent('traksos-native',{detail:{name:'callAction',data:{orderId:'native-call',action,handled:'false'}}}));
 await page.evaluate(dispatchNative,'invalid');
 await page.evaluate(dispatchNative,'decline');
 await page.waitForFunction(()=>window.__posts.filter(p=>p.path==='/api/orders/native-call/decline').length>=1);
 check(await page.evaluate(()=>window.__posts.filter(p=>p.path.startsWith('/api/orders/native-call/')).length===1),'Native callbacks duplicated or invalid action submitted');
 await page.evaluate(()=>window.__render('work','second'));
 await page.getByRole('heading',{name:'master-2'}).waitFor();
 await page.evaluate(dispatchNative,'decline');
 check(await page.evaluate(()=>window.__posts.filter(p=>p.path.startsWith('/api/orders/native-call/')).length===1),'Unmounted native callback still submitted a call action');
 check(errors.length===0,'Browser errors: '+errors.join('; '));
 console.log('PASS: real performer desktop, account isolation, GPS acknowledgment, route stability and scope');
} finally {await browser.close();}
