// Actual Shop React component with synthetic API. No external traffic or real supplier/order calls.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const rootDir=new URL('../',import.meta.url).pathname;
const entry=[
 "import React,{useEffect,useState} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {Shop} from '../web/src/screens/shop.tsx';",
 "function App(){const [,refresh]=useState(0);useEffect(()=>{const f=()=>refresh(n=>n+1);window.addEventListener('hashchange',f);return ()=>window.removeEventListener('hashchange',f)},[]);return React.createElement(Shop);}",
 "createRoot(document.getElementById('root')).render(React.createElement(App));"
].join('\n');
const mockApi=[
 "export const API_URL='';export const getToken=()=>window.__ciToken;export const getSessionEpoch=()=>window.__ciSessionEpoch;",
 "export const authedImage=async()=>{throw Error('Unexpected image')};export const get=(path,options)=>window.__ciGet(path,options);",
 "export const post=()=>{throw Error('Unexpected POST')};export const put=()=>{throw Error('Unexpected PUT')};export const del=()=>{throw Error('Unexpected DELETE')};",
 "export const rub=n=>String(n)+' ₽';export const fmtTime=()=>'';export const onEvent=()=>()=>{};"
].join('\n');
const mockUI=[
  "export const useToast=()=>()=>{};",
 "import React from 'react';",
 "export function useMe(){const [id,setId]=React.useState(window.__ciActor);React.useEffect(()=>{const update=()=>setId(window.__ciActor);window.addEventListener('ci-actor-change',update);return ()=>window.removeEventListener('ci-actor-change',update)},[]);return {me:id?{id,name:id,roles:['client'],company_inn:null}:null,mode:'client'};}",
 "export function useLoad(fn,deps){const [data,setData]=React.useState(null),[error,setError]=React.useState(null);const f=React.useRef(fn);f.current=fn;const reload=async()=>{try{setData(await f.current());setError(null)}catch(e){setData(null);setError(String(e.message))}};React.useEffect(()=>{setData(null);void reload()},deps);return {data,error,reload};}",
 "export function useAction(){const [busy,setBusy]=React.useState(false);const run=async fn=>{setBusy(true);try{return await fn()}finally{setBusy(false)}};return {busy,run};}",
 "export const go=path=>{location.hash='#/'+path};export const Loading=({error})=>React.createElement('div',{},error||'Загружаю…');export const Back=({to,label})=>React.createElement('a',{href:'#/'+to},label||'Назад');export const Field=({label,children})=>React.createElement('label',{},label,children);export const RubInput=()=>null;"
].join('\n');
const compiled=await build({stdin:{contents:entry,resolveDir:new URL('../e2e/',import.meta.url).pathname,sourcefile:'diagnostic-review-entry.tsx',loader:'tsx'},bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',jsx:'automatic',plugins:[{name:'mock-only-api-ui',setup(b){b.onResolve({filter:/\/api\.ts$/},()=>({path:'api',namespace:'mock-shop'}));b.onResolve({filter:/\/ui\.tsx$/},()=>({path:'ui',namespace:'mock-shop'}));b.onResolve({filter:/\/shopOffline\.ts$/},()=>({path:'offline',namespace:'mock-shop'}));b.onResolve({filter:/\/shopReferenceOffline\.ts$/},()=>({path:'reference',namespace:'mock-shop'}));b.onResolve({filter:/\/shopCatalogAdmin\.tsx$/},()=>({path:'admin',namespace:'mock-shop'}));b.onLoad({filter:/.*/,namespace:'mock-shop'},arg=>({contents:arg.path==='api'?mockApi:arg.path==='ui'?mockUI:arg.path==='offline'?'export const syncOfflineParts=async()=>({});export const searchOfflineParts=async()=>[];':arg.path==='reference'?'export const syncOfflineReferences=async()=>({});export const searchOfflineReferences=async()=>[];':'export const AdminShopCatalog=()=>null;',loader:'js',resolveDir:rootDir}));}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const errors=[];
try{
 const page=await browser.newPage({serviceWorkers:'block',viewport:{width:390,height:844},locale:'ru-RU'});page.on('pageerror',error=>errors.push(String(error)));
 await page.route('**/*',r=>{const url=new URL(r.request().url());if(url.hostname!=='127.0.0.1')return r.abort();if(url.pathname==='/review-host')return r.fulfill({contentType:'text/html',body:'<!doctype html><meta charset="utf-8"><div id="root"></div>'});if(url.pathname==='/review.mjs')return r.fulfill({contentType:'text/javascript',body:compiled.outputFiles[0].text});return r.fulfill({status:404})});
 await page.goto('http://127.0.0.1:8080/review-host#/shop/parts');
 await page.evaluate(()=>{
  window.__ciActor='A';window.__ciToken='token-A';window.__ciSessionEpoch=0;window.__ciRequests=[];window.__ciGates={};window.__ciMode={};
  window.__ciGet=async path=>{
   const u=new URL(path,'http://127.0.0.1'); const q=u.searchParams.get('q');window.__ciRequests.push({actor:window.__ciActor,path:u.pathname,params:u.search});
   if(u.pathname==='/api/shop')return {enabled:true,checkoutIdempotencyVersion:1,products:[],categories:{light:'Свет',trailer_ebs:'ABS / EBS прицепов'},categoryGroups:[{id:'truck',title:'Грузовые автомобили',categories:['light','trailer_ebs']}],delivery:{}};
   if(u.pathname==='/api/vehicles')return [{id:'00000000-0000-4000-8000-000000000011',brand:'КамАЗ',model:'54901',year:2022}];
   if(u.pathname==='/api/me/mini-trailers')return {items:[]};
   if(u.pathname==='/api/shop/search')return {items:[],total:0,page:0,limit:24,fitmentVersion:1,technicalFilterVersion:1};
   if(u.pathname==='/api/shop/catalog/search'&&u.searchParams.get('reference')==='diagnostic'){
    const mode=window.__ciMode[q];const ref={brand:'HALDEX',article:q,family:'EB+ Gen1',sourceUrl:'https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/'};
    if(mode==='hold')return new Promise(resolve=>{window.__ciGates[q]=()=>resolve({enabled:true,diagnosticReferences:[ref]})});
    if(mode==='old')return {enabled:true,items:[{id:'old-product',name:'Старая карточка товара',price:9999}],total:1,page:0,limit:24};
    if(mode==='invalid')return {enabled:true,diagnosticReferences:[{...ref,sourceUrl:'javascript:alert(1)'}]};
    return {enabled:true,diagnosticReferences:[ref]};
   }
   throw Error('Unexpected GET '+path);
  };
 });
 await page.evaluate(()=>import('/review.mjs'));
 const open=page.getByRole('button',{name:'Проверить номер в справочнике диагностики',exact:true});
 const input=page.getByRole('textbox',{name:'Точный номер детали',exact:true});const submit=page.getByRole('button',{name:'Проверить номер',exact:true});
 const query=async(n,mode)=>{await page.evaluate(({n,mode})=>window.__ciMode[n]=mode,{n,mode});await input.fill(n);await submit.click()};
 const waitGate=async(n)=>page.waitForFunction(n=>typeof window.__ciGates[n]==='function',n);
 const release=async(n)=>page.evaluate(n=>window.__ciGates[n](),n);
 const settle=()=>page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await open.click();await query('810001101','hold');await waitGate('810001101');
 // Session switches while A's request is in flight. No automatic new-B request
 // of the old submitted article, and late A response must never appear.
 await page.evaluate(()=>{window.__ciActor='B';window.__ciToken='token-B';window.__ciSessionEpoch++;window.dispatchEvent(new Event('traksos-auth-external-change'));window.dispatchEvent(new Event('ci-actor-change'));});
 await release('810001101');await open.waitFor();await settle();
 assert.equal(await page.getByText('HALDEX · 810001101',{exact:true}).count(),0,'old A response hidden');
 assert.equal(await page.evaluate(()=>window.__ciRequests.filter(r=>r.actor==='B'&&r.path==='/api/shop/catalog/search'&&r.params.includes('810001101')).length),0,'never dispatch submitted A number under B session');
 await open.click();
 await query('810001102','hold');await waitGate('810001102');await input.fill('810001301');await release('810001102');await settle();
 assert.equal(await page.getByText('HALDEX · 810001102',{exact:true}).count(),0,'changed input must hide delayed result');
 await query('810001301','valid');await page.getByText('HALDEX · 810001301',{exact:true}).waitFor();
 assert.equal(await page.getByRole('button',{name:/В корзину|Добавить/}).count(),0,'reference only');
 assert.equal(await page.getByText(/Справочная запись, не товар/).count(),1);
 assert.equal(await page.getByRole('link',{name:/Источник производителя/}).getAttribute('href'),'https://www.haldex.com/en/europe/trailer-application-guide/ebs/eb-gen2gen1/eb-gen1-series/');
 // Cross-version old server has normal catalog response, not the diagnostic DTO.
 await query('810001302','old');await page.getByRole('alert').getByText('Сервер пока не поддерживает справочник диагностики').waitFor();
 assert.equal(await page.getByText('Старая карточка товара').count(),0);
 assert.equal(await page.getByText('HALDEX · 810001301',{exact:true}).count(),0);
 assert.equal(await page.getByRole('button',{name:/В корзину|Добавить/}).count(),0);
 // New-looking but malformed source payload must not become an unsafe link.
 await query('810001303','invalid');await page.waitForFunction(()=>window.__ciRequests.some(r=>r.path==='/api/shop/catalog/search'&&r.params.includes('810001303')));await settle();await page.getByRole('alert').getByText('Сервер пока не поддерживает справочник диагностики').waitFor();
 assert.equal(await page.locator('a[href^="javascript:"]').count(),0);
 assert.equal(await page.getByText('HALDEX · 810001303',{exact:true}).count(),0);
 // Move to an actual garage context while ref response is outstanding.
 await query('810001304','hold');await waitGate('810001304');
 await page.evaluate(()=>{location.hash='#/shop/parts?vehicleId=00000000-0000-4000-8000-000000000011';});
 await page.getByText('КамАЗ 54901 2022',{exact:true}).waitFor();await release('810001304');await settle();
 assert.equal(await input.count(),0,'reference screen unavailable in garage');assert.equal(await page.getByText('HALDEX · 810001304',{exact:true}).count(),0);
 assert.equal(await page.evaluate(()=>window.__ciRequests.filter(r=>r.path==='/api/shop/search'&&new URLSearchParams(r.params).get('q')?.startsWith('810001')).length),0,'reference input cannot trigger normal supplier search');
 assert.deepEqual(errors,[]);
 console.log('PASS actual React diagnostic reference: stale actor, edited query, old server DTO, unsafe link, scoped navigation, zero supplier queries');
}finally{await browser.close()}
