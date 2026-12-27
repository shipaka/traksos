// Actual Shop React component with synthetic API. No external traffic or real supplier/order calls.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const rootDir=new URL('../',import.meta.url).pathname;
const entry=[
 "import React,{useEffect,useState} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {AdminShop} from '../web/src/screens/shop.tsx';",
 "function App(){const [,refresh]=useState(0);useEffect(()=>{const f=()=>refresh(n=>n+1);window.addEventListener('hashchange',f);return ()=>window.removeEventListener('hashchange',f)},[]);return React.createElement(AdminShop);}",
 "createRoot(document.getElementById('root')).render(React.createElement(App));"
].join('\n');
const mockApi=[
 "export const API_URL='';export const getToken=()=>window.__ciToken;export const getSessionEpoch=()=>window.__ciSessionEpoch;",
 "export const authedImage=async()=>{throw Error('Unexpected image')};export const get=(path,options)=>window.__ciGet(path,options);",
 "export const post=(path,body)=>window.__ciPost(path,body);export const put=()=>{throw Error('Unexpected PUT')};export const del=()=>{throw Error('Unexpected DELETE')};",
 "export const rub=n=>String(n)+' ₽';export const fmtTime=()=>'';export const onEvent=()=>()=>{};"
].join('\n');
const mockUI=[
  "export const useToast=()=>()=>{};",
 "import React from 'react';",
 "export function useMe(){const [id,setId]=React.useState(window.__ciActor);React.useEffect(()=>{const update=()=>setId(window.__ciActor);window.addEventListener('ci-actor-change',update);return ()=>window.removeEventListener('ci-actor-change',update)},[]);return {me:id?{id,name:id,roles:window.__ciRole==='admin'?['admin']:['client'],company_inn:null}:null,mode:window.__ciRole};}",
 "export function useLoad(fn,deps){const [data,setData]=React.useState(null),[error,setError]=React.useState(null);const f=React.useRef(fn);f.current=fn;const reload=async()=>{try{setData(await f.current());setError(null)}catch(e){setData(null);setError(String(e.message))}};React.useEffect(()=>{setData(null);void reload()},deps);return {data,error,reload};}",
 "export function useAction(){const [busy,setBusy]=React.useState(false);const run=async fn=>{setBusy(true);try{return await fn()}catch{return null}finally{setBusy(false)}};return {busy,run};}",
 "export const go=path=>{location.hash='#/'+path};export const Loading=({error})=>React.createElement('div',{},error||'Загружаю…');export const Back=({to,label})=>React.createElement('a',{href:'#/'+to},label||'Назад');export const Field=({label,children})=>React.createElement('label',{},label,children);export const RubInput=()=>null;"
].join('\n');
const compiled=await build({stdin:{contents:entry,resolveDir:new URL('../e2e/',import.meta.url).pathname,sourcefile:'diagnostic-review-entry.tsx',loader:'tsx'},bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',jsx:'automatic',plugins:[{name:'mock-only-api-ui',setup(b){b.onResolve({filter:/\/api\.ts$/},()=>({path:'api',namespace:'mock-shop'}));b.onResolve({filter:/\/ui\.tsx$/},()=>({path:'ui',namespace:'mock-shop'}));b.onResolve({filter:/\/shopOffline\.ts$/},()=>({path:'offline',namespace:'mock-shop'}));b.onResolve({filter:/\/shopReferenceOffline\.ts$/},()=>({path:'reference',namespace:'mock-shop'}));b.onResolve({filter:/\/shopCatalogAdmin\.tsx$/},()=>({path:'admin',namespace:'mock-shop'}));b.onLoad({filter:/.*/,namespace:'mock-shop'},arg=>({contents:arg.path==='api'?mockApi:arg.path==='ui'?mockUI:arg.path==='offline'?'export const syncOfflineParts=async()=>({});export const searchOfflineParts=async()=>[];':arg.path==='reference'?'export const syncOfflineReferences=async()=>({});export const searchOfflineReferences=async()=>[];':'export const AdminShopCatalog=()=>null;',loader:'js',resolveDir:rootDir}));}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try {
 for (const role of ['admin','client']) {
  const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},locale:'ru-RU'});const errors=[];page.on('pageerror',e=>{errors.push(String(e));console.log('PAGE ERROR',String(e))});
  await page.route('**/*',r=>{const url=new URL(r.request().url());if(url.hostname!=='127.0.0.1')return r.abort();if(url.pathname==='/review-host')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});if(url.pathname==='/review.mjs')return r.fulfill({contentType:'text/javascript',body:compiled.outputFiles[0].text});return r.fulfill({status:404})});
  await page.goto('http://127.0.0.1:8080/review-host');
  await page.evaluate(role=>{
   window.__ciRole=role;window.__ciActor=role;window.__ciToken='fixture-'+role;window.__ciSessionEpoch=0;window.__ciPosts=[];
   window.__ciGet=async path=>path==='/api/admin/settings'?{shop:{enabled:true}}:path.startsWith('/api/shop')?{enabled:true,products:[],categories:{brakes:'Тормоза',suspension:'Подвеска'},delivery:{}}:[];
   window.__ciPost=async(path,body)=>{window.__ciPosts.push({path,body});if(role!=='admin')throw Error('403');return {vehicle:'DAF CF 75',vinEnd:null,current:[],list:[{brand:'DAF',article:'1279502',name:'Пружина',category:'brakes',rank:1}],missing:['000001'],categoryConflicts:[{brand:'DAF',article:'1279502',browseCategories:['brakes'],directoryCategory:'suspension'}],total:1};};
  },role);
  await page.addScriptTag({url:'http://127.0.0.1:8080/review.mjs',type:'module'});
  await page.getByRole('tab',{name:'Справочник'}).click({timeout:5000});await page.getByText('Заводские номера по карточке машины',{exact:true}).click();
  await page.getByPlaceholder('ID карточки автомобиля').fill('00000000-0000-4000-8000-000000000001');await page.getByRole('textbox',{name:'Номера из ведомости VIN'}).fill('1279502\n000001');await page.getByRole('button',{name:'Сверить с карточкой'}).click();
  if(role==='admin'){
   await page.getByText('Разные разделы в источниках',{exact:true}).waitFor();
   assert.equal(await page.getByText('Подробный архив: Тормоза',{exact:true}).count(),1);assert.equal(await page.getByText('Коммерческий справочник: Подвеска',{exact:true}).count(),1);assert.equal(await page.getByText('Классификация требует сверки. Это не подтверждает применяемость.',{exact:true}).count(),1);assert.ok(await page.getByRole('button',{name:/Подтвердить по VIN/}).isDisabled());
  }else{
   await page.waitForFunction(()=>window.__ciPosts.length===1);assert.equal(await page.getByText('Разные разделы в источниках',{exact:true}).count(),0);assert.equal(await page.getByRole('button',{name:/Подтвердить по VIN/}).count(),0);
  }
  assert.deepEqual(await page.evaluate(()=>window.__ciPosts.map(x=>[x.path,x.body.action])),[['/api/admin/shop/archive','preview']]);assert.deepEqual(errors,[]);await page.close();console.log('PASS actual AdminShop component '+role+' synthetic API response; no confirm/stock request');
 }
} finally {await browser.close()}
