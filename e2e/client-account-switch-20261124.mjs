// Real customer Home, Orders, Garage and Profile with an isolated private API.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const api=`
 export const API_URL='';
 export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
 export function onEvent(callback) {
   window.__clientMock.subs.push(callback);
   return ()=>{window.__clientMock.subs=window.__clientMock.subs.filter(x=>x!==callback);};
 }
 export function get(path){
   return new Promise((resolve,reject)=>window.__clientMock.calls.push({
     path,user:window.__clientMock.user?.id,resolve,reject
   }));
 }
 export async function api(method,path){
   if(method==='GET')return get(path);
   throw Error('No real write in UI regression: '+method+' '+path);
 }
 export async function post(){throw Error('No real POST in UI regression');}
 export async function postOrder(){throw Error('No order creation in UI regression');}
 export async function patch(){throw Error('No profile write in UI regression');}
 export async function put(){throw Error('No update in UI regression');}
 export async function del(){throw Error('No delete in UI regression');}
 export function rub(v){return Math.round((v??0)/100)+' ₽';}
 export function fmtTime(v){return String(v??'');}
 export function fmtPhone(v){return String(v??'');}
 export function setToken(){}
 export function getToken(){return window.__draftSession?.token??null;}
 export function getSessionEpoch(){return window.__draftSession?.epoch??0;}
 export function disconnectWs(){}
`;
const ui=`
 import React from 'react';
 export function useMe(){return {me:window.__clientMock.user,mode:'client',reload:async()=>{}};}
 export function useAction(){return {busy:false,run:async fn=>fn()};}
 export function useLoad(){return {data:null,error:null,reload:async()=>{}};}
 export function Loading({error}){return <span role="status">{error??'Загружаю…'}</span>;}
 export function Field({label,children}){return <label>{label}{children}</label>;}
 export function Chips(){return null;}
 export function VehicleFields(){return null;}
 export function LiveStrip(){return null;}
 export function Back(){return null;}
 export function RubInput(){return null;}
 export function go(){}
`;
const dict=`
 export const SERVICES={electric:{name:'Электрик',hint:'Проверка проводки'},tow:{name:'Эвакуатор'}};
 export const STATUS={accepted:{name:'Принято',tone:'good'},completed:{name:'Завершено',tone:'good'},
   no_performer:{name:'Никто не взял',tone:'bad'}};
 export const TIERS={};
 export const SYMPTOMS=[];
 export const CONSULT_CONF={};
 export const ON_SITE={};
 export function seriesHint(){return '';}
`;
const stubs={
 '../api.ts':api,'./api.ts':api,'../dict.ts':dict,'../ui.tsx':ui,
 './base.tsx':`export function BookingRows(){return null;}
   export function BookingList(){return null;}
   export function isOpenBooking(){return false;}
   export const NEEDS={electric:'Электрика'};`,
 './fleet.tsx':'export function DriverRules(){return null;}',
 './vehicleServices.tsx':`export function VehicleServiceApplication(){return null;}
   export function VehicleServiceHistory(){return null;}`,
 '../native.ts':`export const native={isApp:false,appLockEnabled:()=>false};`,
 '../orderDraft.ts':`export const saveNewOrderDraft=async()=>null;
   export const readNewOrderDraft=async()=>null;
   export const clearNewOrderDraft=()=>{};`,
 '../insurancePresentation.ts':`export function insurancePresentation(){return {tone:'ok',label:'готово',next:''};}
   export function isOpenInsuranceRequest(status){return !['completed','cancelled','rejected'].includes(status);}`,
 '../vehicleVisual.tsx':'export function VehiclePhotoLink(){return null;}',
 '../approvedVisuals.ts':'export const APPROVED_VISUALS={workspaceTruck:"data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs="};',
 '../approvedEmptyScene.tsx':'export function ApprovedEmptyScene(){return null;}',
 '../approvedServiceIllustration.tsx':'export function ApprovedServiceIllustration(){return null;}',
 '../approvedOrderTruck.tsx':'export function ApprovedOrderTruck(){return null;}',
 './androidWorkspaces.tsx':`export function useMobileWorkspace(){return false;}
   export function AndroidClientWorkspace(){return null;}`,
};
const b=await build({
 stdin:{sourcefile:'client-account-switch-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
   import React,{useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {Home,Orders,Garage,Profile} from './web/src/screens/client.tsx';
   import {OrderVehiclePicker} from './web/src/screens/orderVehiclePicker.tsx';
   import * as encryptedDraft from './web/src/orderDraft.ts';
   window.__draftTest=encryptedDraft;
   const trucks=[{id:'truck-00000001',brand:'Scania',model:'R440',year:2012},{id:'truck-00000002',brand:'Scania',model:'R440',year:2012},{id:'truck-00000003',brand:'DAF',model:'XF',year:2020,plate:'А123ВС77'}];
   function Picker(){const [id,setId]=useState(trucks[0].id);return <><OrderVehiclePicker vehicles={trucks} value={id} onChange={setId}/><output aria-label="Выбранный ID">{id||'manual'}</output></>;}
   window.__clientMock={calls:[],subs:[],user:null};
   function App(){
     const [view,setView]=useState({page:'home',user:'A'});
     window.__clientRoute=setView;
     const id=view.user;
     window.__clientMock.user={
       id,name:'Имя '+id,roles:id==='driver'?['client','driver']:['client'],
       phone:id==='A'?'+79991111111':'+79992222222',
       owner_id:id==='driver'?'owner-synthetic':null,
       company_name:'Company '+id,company_inn:''
     };
     return view.page==='home'?<Home/>:
       view.page==='orders'?<Orders as="client"/>:
       view.page==='calendar'?<Orders as="client" calendarDate="2026-12-02" calendarPeriod="day"/>:
       view.page==='garage'?<Garage/>:view.page==='picker'?<Picker/>:<Profile/>;
   }
   createRoot(document.getElementById('root')).render(<App/>);
 `},
 bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 outdir:'./e2e/.tmp-client-account-switch',
 plugins:[{name:'stub-external-and-preserve-private-read',setup(b){
   b.onResolve({filter:/./},a=>{
     if(Object.hasOwn(stubs,a.path))return {path:a.path,namespace:'client-stub'};
   });
   b.onLoad({filter:/./,namespace:'client-stub'},a=>({resolveDir:process.cwd(),
     contents:stubs[a.path],loader:a.path.endsWith('.tsx')?'tsx':'js'
   }));
 }}]
});
const js=b.outputFiles.find(x=>x.path.endsWith('.js'));
if(!js)throw Error('Client account switch bundle did not produce JavaScript');
const browser=await chromium.launch();
try {
 const page=await browser.newPage({viewport:{width:1440,height:920}}),errors=[];
 page.on('pageerror',e=>errors.push(e.message));
 // Use an ordinary synthetic HTTPS origin for localStorage-backed profile settings.
 await page.route('https://traksos-client.test/**',route=>route.fulfill({
   status:200,contentType:'text/html',
   body:'<!doctype html><html lang="ru"><body><div id="root"></div></body></html>'
 }));
 await page.goto('https://traksos-client.test/');
 await page.addScriptTag({content:js.text});
 const draftResult=await page.evaluate(async()=>{
   const {saveNewOrderDraft,readNewOrderDraft,clearNewOrderDraft}=window.__draftTest;
   window.__draftSession={token:'synthetic-draft-token-A',epoch:1};
   const payload={service:'electric',regionId:'spb',zoneId:'spb',tier:'eco',night:false,group:false,verifiedOnly:true,plannedDate:'2026-12-08',vehicleId:'',car:{brand:'DAF',model:'XF',year:'2020'},description:'PRIVATE-DRAFT-TEST',address:'Synthetic address',destination:'',cargo:'tractor',loaded:'empty',driverOnSite:true,method:'online',site:{when:'today',time:'13:15'},roadside:false,roadName:'',roadKm:'',roadDirection:'',roadSide:'unknown'};
   const key='traksos.savedOrderDraft.v1';
   await saveNewOrderDraft('A',payload);
   const saved=await readNewOrderDraft('A','electric');
   if(!saved?.data.verifiedOnly||saved.data.plannedDate!==payload.plannedDate)throw Error('Missing local draft fields');
   if(localStorage.getItem(key).includes(payload.description))throw Error('Draft stored in plaintext');
   let blocked=false;
   try{await saveNewOrderDraft('A',{...payload,service:'air'});}catch{blocked=true;}
   if(!blocked||!(await readNewOrderDraft('A','electric')))throw Error('Unconfirmed service replacement lost draft');
   await clearNewOrderDraft('A','air');
   if(!(await readNewOrderDraft('A','electric')))throw Error('Other service removed existing draft');
   await saveNewOrderDraft('A',{...payload,service:'air'},true);
   if(await readNewOrderDraft('A','electric')||!(await readNewOrderDraft('A','air')))throw Error('Explicit service replacement failed');
   window.__draftSession={token:'synthetic-draft-token-B',epoch:2};
   if(await readNewOrderDraft('B','air'))throw Error('Foreign draft decrypted');
   window.__draftSession={token:'synthetic-draft-token-A',epoch:3};
   await clearNewOrderDraft('A','air');
   if(localStorage.getItem(key)!==null)throw Error('Explicit local removal failed');
   return true;
 });
 if(!draftResult)throw Error('Encrypted draft checks not completed');
 const wait=(path,user,n)=>page.waitForFunction(([p,u,n])=>
   window.__clientMock.calls.filter(x=>x.path===p&&x.user===u).length>=n,[path,user,n]);
 const answer=(path,user,n,result,fail=false)=>page.evaluate(([p,u,n,result,fail])=>{
   const req=window.__clientMock.calls.filter(x=>x.path===p&&x.user===u)[n];
   if(!req)throw Error('No request: '+p+' '+u+' '+n);
   fail?req.reject(Error(result)):req.resolve(result);
 },[path,user,n,result,fail]);
 const nav=(pageName,user)=>page.evaluate(v=>window.__clientRoute(v),{page:pageName,user});
 const order=(n)=>({id:'order-'+n,number:n,service:'electric',status:'accepted',
   created_at:'2026-11-24T00:00:00Z',address:'Учебная стоянка '+n});
 // Home: previous account's active delivery must never be visible after logout/login.
 await wait('/api/orders','A',1);
 await wait('/api/vehicle-service-requests','A',1);
 await answer('/api/orders','A',0,[order(101)]);
 await answer('/api/vehicle-service-requests','A',0,[]);
 await page.getByText('Заявка №101 · Электрик').waitFor();
 await nav('home','B');
 await wait('/api/orders','B',1);
 if(await page.getByText('Заявка №101 · Электрик').count())
   throw Error('Old customer order leaked after account switch');
 await answer('/api/orders','B',0,'offline',true);
 await answer('/api/vehicle-service-requests','B',0,[]);
 await page.getByRole('button',{name:'Повторить загрузку заявок'}).click();
 await wait('/api/orders','B',2);
 await answer('/api/orders','B',1,[order(202)]);
 await page.getByText('Заявка №202 · Электрик').waitFor();

 // Orders and bookings are independent GETs; one failed read is retryable.
 await nav('orders','B');
 await wait('/api/orders?as=client','B',1);await wait('/api/bookings','B',1);
 await answer('/api/orders?as=client','B',0,'offline history',true);
 await answer('/api/bookings','B',0,'offline bookings',true);
 await page.getByRole('button',{name:'Повторить загрузку записей'}).waitFor();
 await page.getByRole('button',{name:'Повторить загрузку заявок'}).click();
 await wait('/api/orders?as=client','B',2);
 await answer('/api/orders?as=client','B',1,[order(202)]);
 await page.getByText('№202 · Электрик').waitFor();

 // Calendar account isolation: use the actual calendar React component,
 // leave an old refresh unresolved and deliver it only after B has loaded.
 const calendarPath='/api/client/calendar?from=2026-12-02&to=2026-12-02';
 const appointment=n=>({timezone:'Europe/Moscow',from:'2026-12-02',to:'2026-12-02',truncated:false,items:[
   {id:'booking-'+n,number:n,kind:'service',service:'electric',day:'2026-12-02',
     brand:'DAF',model:'XF',requested_time:'11:00',confirmed_time:null,confirmation:'pending'}
 ]});
 await nav('calendar','A');await wait(calendarPath,'A',1);
 await answer(calendarPath,'A',0,appointment(301));
 await page.getByText('№301 · СТО: Электрика').waitFor();
 await page.getByRole('button',{name:'Обновить календарь'}).click();
 await wait(calendarPath,'A',2);
 await nav('calendar','B');await wait(calendarPath,'B',1);
 await answer(calendarPath,'B',0,appointment(302));
 await page.getByText('№302 · СТО: Электрика').waitFor();
 await answer(calendarPath,'A',1,appointment(399));
 await page.waitForFunction(()=>document.body.textContent.includes('№302 · СТО: Электрика'));
 if(await page.getByText('№399 · СТО: Электрика').count()||await page.getByText('№301 · СТО: Электрика').count())
   throw Error('Previous account calendar leaked into account B');
 // Garage A's private truck must not be briefly exposed to account B.
 await nav('garage','A');await wait('/api/vehicles','A',1);
 await answer('/api/vehicles','A',0,[]);
 await page.getByText('Ваш автопарк пока пуст').waitFor();
 const trailerPath='/api/me/mini-trailers';
 const trailer=(id,brand)=>({id,brand,model:'Тест',year:2020,plate:'',archived_at:null,revision:1,truck_id:null,truck_label:null});
 await wait(trailerPath,'A',1);
 await answer(trailerPath,'A',0,{items:[trailer('trailer-a','PRIVATE-TRAILER-A')]});
 await page.getByText('PRIVATE-TRAILER-A Тест 2020').waitFor();
 await page.getByRole('button',{name:'Обновить',exact:true}).click();
 await wait(trailerPath,'A',2);
 await nav('garage','B');await wait('/api/vehicles','B',1);
 await wait(trailerPath,'B',1);
 await answer(trailerPath,'B',0,{items:[trailer('trailer-b','PRIVATE-TRAILER-B')]});
 await page.getByText('PRIVATE-TRAILER-B Тест 2020').waitFor();
 await answer(trailerPath,'A',1,{items:[trailer('trailer-late','PRIVATE-TRAILER-LATE')]});
 if(await page.getByText(/PRIVATE-TRAILER-A|PRIVATE-TRAILER-LATE/).count())throw Error('Previous account trailer leaked into account B');
 await answer('/api/vehicles','B',0,'offline vehicles',true);
 await page.getByRole('button',{name:'Повторить загрузку транспорта'}).waitFor();
 await page.getByRole('button',{name:'Повторить загрузку транспорта'}).click();
 await wait('/api/vehicles','B',2);
 await answer('/api/vehicles','B',1,Array.from({length:31},(_,i)=>({id:'truck-'+i,brand:i===30?'Scania':'DAF',model:i===30?'R440':'XF',year:2018,plate:i===30?'А123ВС77':'Т'+String(i).padStart(3,'0')+'ММ77'})));
 await page.getByText('Показано машин: 31 из 31').waitFor();
 await wait('/api/vehicle-service-requests','B',2);
 await answer('/api/vehicle-service-requests','B',1,[{id:'active-insurance-B',kind:'insurance',status:'sent_to_partner',insurance_stage:'received',vehicle_id:'truck-30',plate:'А123ВС77'}]);
 const activeInsurance=page.getByRole('region',{name:'Активные страховые заявки'});
 await activeInsurance.getByRole('link',{name:/Открыть заявку и предложения/}).waitFor();
 if(await activeInsurance.getByRole('link').getAttribute('href')!=='#/insurance/request/active-insurance-B')throw Error('Active insurance link lost from collapsed garage');
 const search=page.getByRole('searchbox',{name:'Найти машину'});
 const historyReads=()=>page.evaluate(()=>window.__clientMock.calls.filter(x=>x.user==='B'&&x.path.startsWith('/api/vehicles/truck-')&&x.path.endsWith('/history')).length);
 if(await historyReads()!==0)throw Error('Closed garage cards requested all vehicle histories');
 await page.getByRole('button',{name:'Добавить машину',exact:true}).click();
 await page.getByRole('button',{name:'Прицепы',exact:true}).click();
 await search.fill('а123 вс77');
 await page.getByText('Показано машин: 1 из 31').waitFor();
 const truck=page.getByRole('button',{name:/Scania R440.*А123ВС77/});
 await truck.click();await wait('/api/vehicles/truck-30/history','B',1);
 if(await historyReads()!==1)throw Error('Opening one garage card loaded unrelated vehicle history');
 await truck.click();await search.fill('Несуществующая');
 await page.getByText('Машины по этому запросу не найдены.').waitFor();
 await page.getByRole('button',{name:'Сбросить поиск'}).click();
 await page.getByText('Показано машин: 31 из 31').waitFor();
 if(await historyReads()!==1)throw Error('Clearing garage search triggered hidden histories');

 // Profile password fields are ephemeral, not shared across users.
 await nav('profile','A');
 await page.getByRole('button',{name:'Сменить пароль'}).click();
 const original=page.locator('input[autocomplete="current-password"]');
 await original.fill('PRIVATE-A-CURRENT-PASSWORD');
 await nav('profile','B');
 // setState is asynchronous. Observe B's committed identity before asserting
 // that no private A form or values survived the account switch.
 await page.getByRole('textbox',{name:'Имя',exact:true}).waitFor();
 await page.waitForFunction(()=>document.querySelector('.account-profile-page form input')?.value==='Имя B');
 if(await page.locator('input[autocomplete="current-password"]').count())
   throw Error('Old account retained an open password form');
 const company=page.getByRole('textbox',{name:/Компания · если работаете/});
 if(await company.inputValue()!=='Company B')
   throw Error('Old company details leaked into profile B');
 await page.getByRole('button',{name:'Сменить пароль'}).click();
 if(await page.locator('input[autocomplete="current-password"]').inputValue()!=='')
   throw Error('New account inherited previous password value');
 // Owner controls are unknown during network failure; do not mislabel an
 // offline check as a restriction explicitly imposed by the fleet owner.
 await nav('home','driver');
 await wait('/api/fleet/rules','driver',1);
 await wait('/api/orders','driver',1);
 await wait('/api/vehicle-service-requests','driver',1);
 await answer('/api/orders','driver',0,[]);
 await answer('/api/vehicle-service-requests','driver',0,[]);
 await answer('/api/fleet/rules','driver',0,'offline fleet',true);
 await page.getByRole('button',{name:'Повторить проверку доступа'}).waitFor();
 await page.getByText('Не удалось проверить права — повторите запрос').first().waitFor();
 if(await page.getByText('Ограниченный доступ · разрешает владелец').count())
   throw Error('Offline fleet permissions misreported as a policy restriction');
 await page.getByRole('button',{name:'Повторить проверку доступа'}).click();
 await wait('/api/fleet/rules','driver',2);
 await answer('/api/fleet/rules','driver',1,{allow:{tow:true,service:true,consult:true,shop:true,
   insurance:true,inspection:true,repair:true}});
 await page.getByText('Тягач, полуприцеп или сцепка').waitFor();

 if(errors.length)throw Error('React runtime errors: '+errors.join('; '));
 // Actual production picker, controlled by the parent exactly as in NewOrder.
 for(const [width,height] of [[320,568],[1440,900]]){
    await page.setViewportSize({width,height});
    await nav('picker','B');
    const select=page.getByRole('combobox',{name:'Машина для заявки'});
    await select.waitFor();
    const search=page.getByRole('searchbox',{name:'Поиск машины для заявки'});
    const opts=await select.locator('option').allTextContents();
    if(opts[0]===opts[1]||!opts[0].includes('00000001')||!opts[1].includes('00000002'))throw Error('Indistinguishable garage trucks');
    await search.fill('А123ВС77');
    if(await select.inputValue()!=='truck-00000001')throw Error('Search silently changed selected truck');
    await select.selectOption('truck-00000003');
    if(await select.inputValue()!=='truck-00000003')throw Error('Plate search selected wrong truck');
    await search.fill('несуществующая машина');
    await page.getByText('Машины по этому запросу не найдены.',{exact:false}).waitFor();
    if(await select.inputValue()!=='truck-00000003')throw Error('Empty search cleared current truck');
    await select.selectOption('');
    if(await select.inputValue()!=='')throw Error('Manual vehicle choice unavailable');
    await search.fill('scania 2012');
    await select.selectOption('truck-00000002');
    if(await select.inputValue()!=='truck-00000002')throw Error('Duplicate truck resolved to wrong ID');
    await nav('profile','B');
    await select.waitFor({state:'detached'});
 }
 console.log('PASS client Home, Orders, Calendar, Garage, Profile account scope, vehicle picker and offline retries');
} finally {await browser.close();}
