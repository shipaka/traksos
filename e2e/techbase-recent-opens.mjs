import assert from 'node:assert/strict';
import {build,transform} from 'esbuild';
import {readFile} from 'node:fs/promises';
import {chromium} from 'playwright';

for(const name of ['techbase','techMaterialVersion']){
 await transform(await readFile('web/src/screens/'+name+'.tsx','utf8'),{loader:'tsx'});
}
const bundle=await build({stdin:{sourcefile:'recent-test.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import React from 'react';
 import {createRoot} from 'react-dom/client';
 import {PublicTechBase} from './web/src/screens/publicTechBase.tsx';
 import {useTechBaseRecent,openedTechBaseReference,techBaseRecentKey} from './web/src/screens/techBaseRecent.ts';
 window.testState={token:'staff-a',epoch:1};
 window.remember=()=>openedTechBaseReference('master',techBaseRecentKey('master'),{id:'private-scheme',version:'r1'});
 window.swap=()=>{window.testState.epoch++;window.testState.token='staff-b';window.dispatchEvent(new Event('traksos-auth-session-change'));};
 let show=true;
 const root=createRoot(document.querySelector('#root'));
 function PrivateRecent(){const refs=useTechBaseRecent('master');return <output id="private-recent">{refs.map(ref=>ref.id).join(',')}</output>;}
 function render(){root.render(<><button id="leave" onClick={()=>{show=!show;render();}}>Поменять экран</button>{show&&<PublicTechBase/>}<PrivateRecent/></>);}
 render();
 `},bundle:true,jsx:'automatic',write:false,platform:'browser',format:'iife',loader:{'.css':'empty'},plugins:[{name:'mock-transport-and-graphics',setup(b){
 b.onResolve({filter:/(api\.ts|publicActrosPlacement\.tsx|techFigureZoom\.tsx|publicTechBase\.css)$/},a=>({path:a.path,namespace:'mock'}));
 b.onLoad({filter:/.*/,namespace:'mock'},a=>({contents:a.path.includes('api.ts')?
   "export const API_URL='';export const getToken=()=>window.testState.token;export const getSessionEpoch=()=>window.testState.epoch;":
   a.path.endsWith('.css')?'':a.path.includes('Placement')?'export const renderPublicActrosPlacement=()=>null;':'export const TechFigureZoom=()=>null;'}));
}}]});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const summary=n=>({id:'material-'+n,version:'r1',title:'Материал '+n,make:'TrakSOS',models:['Truck'],system:'Пневматика',codes:['DTC'+n]});
const rows=Array.from({length:7},(_,i)=>summary(i+1));
try{
 for(const width of [320,1440]){
  const page=await browser.newPage({viewport:{width,height:700}});
  const requests=[];
  let published=rows;
  let holdFirstCard=true,releaseFirstCard;
  const firstCardGate=new Promise(resolve=>{releaseFirstCard=resolve;});
  await page.route('https://recent-test.invalid/**',async route=>{
   const url=new URL(route.request().url()),path=url.pathname;requests.push(path);
   if(path==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div>'});
   if(path==='/api/public/techbase')return route.fulfill({json:{cards:published}});
   const m=path.match(/\/materials\/material-(\d+)\/r1$/);
   const item=m&&published.find(row=>row.id==='material-'+m[1]&&m[1]!=='7');
   if(item&&m[1]==='1'&&holdFirstCard){holdFirstCard=false;await firstCardGate;}
   return route.fulfill(item?{json:{...item,applicability:'Модель',description:'Описание',location:'Место',firstChecks:'Проверка',illustrationLabel:'Схема',diagram:['Шаг']}}:{status:404});
  });
  await page.goto('https://recent-test.invalid/');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const result=page.locator('.public-techbase-index'),history=page.getByRole('region',{name:'Недавно открывали',exact:true});
  await result.getByRole('button',{name:'Материал 1',exact:true}).waitFor();
  assert.equal(await history.count(),0);
  // Hold a synthetic exact-card response while the guest starts typing a new
  // unsent query. The eventual card must not pull the keyboard away.
  const searchField=page.getByRole('searchbox',{name:'Марка, модель или код ошибки',exact:true});
  const listsBefore=requests.filter(path=>path==='/api/public/techbase').length;
  await Promise.all([page.waitForRequest(req=>new URL(req.url()).pathname==='/api/public/techbase/materials/material-1/r1'),
   result.getByRole('button',{name:'Материал 1',exact:true}).press('Enter')]);
  await searchField.fill('Следующий запрос');
  assert.ok(await searchField.evaluate(el=>document.activeElement===el));
  releaseFirstCard();
  await page.getByRole('article',{name:'Материал 1',exact:true}).waitFor();
  // Observe focus after the rendered card and its passive effects have settled.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  assert.equal(await searchField.inputValue(),'Следующий запрос');
  assert.ok(await searchField.evaluate(el=>document.activeElement===el),'late card must not steal draft search focus');
  assert.equal(requests.filter(path=>path==='/api/public/techbase').length,listsBefore);
  await searchField.fill('');
  // A normal keyboard opening still transfers focus to its card heading.
  await result.getByRole('button',{name:'Материал 2',exact:true}).press('Enter');
  const cardHeading=page.getByRole('article',{name:'Материал 2',exact:true}).getByRole('heading',{name:'Материал 2',exact:true});
  await cardHeading.waitFor();
  await page.waitForFunction(el=>document.activeElement===el,await cardHeading.elementHandle());
  console.log('PASS public TechBase late-card draft focus and normal open at',width);
  for(let n=1;n<=6;n++){
   await result.getByRole('button',{name:'Материал '+n,exact:true}).click();
   await page.getByRole('article',{name:'Материал '+n,exact:true}).waitFor();
  }
  assert.deepEqual(await history.getByRole('button').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label'))),[6,5,4,3,2].map(n=>'Повторно открыть: Материал '+n));
  await result.getByRole('button',{name:'Материал 7',exact:true}).click();
  await page.getByRole('alert').waitFor();
  assert.equal(await history.getByRole('button',{name:/Материал 7/}).count(),0);
  await page.locator('#leave').click();
  published=rows.filter(row=>row.id!=='material-6');
  await page.locator('#leave').click();
  await history.getByRole('button',{name:/Материал 5/}).waitFor();
  assert.equal(await history.getByRole('button',{name:/Материал 6/}).count(),0);
  const previous=requests.length;
  await history.getByRole('button',{name:/Материал 3/}).click();
  await page.getByRole('article',{name:'Материал 3',exact:true}).waitFor();
  assert.deepEqual(requests.slice(previous),['/api/public/techbase/materials/material-3/r1']);
  assert.match(await history.getByRole('button').first().getAttribute('aria-label'),/Материал 3$/);
  await page.evaluate(()=>window.remember());
  await page.waitForFunction(()=>document.querySelector('#private-recent').textContent==='private-scheme');
  await page.evaluate(()=>{
   const old=window.testState.token;window.swap();window.testState.token=old;
  });
  await page.waitForFunction(()=>!document.querySelector('#private-recent').textContent);
  assert.equal(await page.evaluate(()=>localStorage.length+sessionStorage.length),0);
  assert.equal(await history.getByRole('button',{name:/Материал 3/}).count(),1);
  console.log('PASS TechBase recent material opens at',width);
  await page.close();
 }
}finally{await browser.close();}
