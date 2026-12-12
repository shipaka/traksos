// Layout exercises the real Search component; transport is purely synthetic.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';
import {readFile} from 'node:fs/promises';
const stubs={
 '../api.ts':`export class ApiError extends Error {}
  export const getToken=()=>window.mock.token, getSessionEpoch=()=>window.mock.epoch;
  export const get=async path=>{window.mock.reads.push(path);if(window.mock.fail)throw Error('Учебная ошибка сети');return window.mock.response};
  export const post=async(path,body)=>{window.mock.writes.push({path,body});return {ok:true}};
  export const del=async()=>null, rub=n=>Math.round(n/100)+' ₽';
  export const onEvent=fn=>{window.mock.listener=fn;return ()=>{if(window.mock.listener===fn)window.mock.listener=null}};`,
 '../ui.tsx':`export const useAction=()=>({busy:false,run:f=>f()});export const useToast=()=>()=>{};`,
 './roadsideMap.tsx':`export const RoadsideMap=()=>null;`
};
const fixture=await build({
 stdin:{sourcefile:'pc-search-layout-fixture.tsx',resolveDir:process.cwd(),loader:'tsx',contents:`
 import {useState} from 'react';
 import {createRoot} from 'react-dom/client';
 import {Search} from './web/src/screens/search.tsx';
 window.mock={token:'sandbox-only',epoch:1,reads:[],writes:[],response:{offers:[],autoPick:false}};
 function Match({id}){
   const [collapsed,setCollapsed]=useState(false),[version,changeVersion]=useState(0);
   window.mock.remount=()=>changeVersion(n=>n+1);
   return <Search key={version} d={{id,you:'client',service:'electric',search:{candidates:4}}} onChosen={()=>{}} collapsed={collapsed} onCollapsedChange={setCollapsed}/>;
 }
 function Host(){
   const [id,select]=useState('case-A');window.mock.next=()=>select('case-B');
   return <Match key={id} id={id}/>;
 }
 createRoot(document.getElementById('root')).render(<Host/>);
 `},bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'synthetic-search-layout',setup(b){
   b.onResolve({filter:/./},a=>Object.hasOwn(stubs,a.path)?{path:a.path,namespace:'stub'}:undefined);
   b.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:'js'}));
 }}]
});
const baseline=process.argv.includes('--baseline');
const specs=baseline?[[1440,900,'reduce',1],[390,844,'reduce',1]]
 :[[900,768,'reduce',1],[1280,800,'no-preference',1],[1440,900,'reduce',1],[1920,1080,'no-preference',1],[2560,1440,'reduce',2],[390,844,'reduce',1],[568,320,'reduce',1]];
const css=await Promise.all(['web/src/styles.css','web/src/screens/orderCinematic.css'].map(p=>readFile(p,'utf8')));
const browser=await chromium.launch(process.env.CHROMIUM_EXECUTABLE?{executablePath:process.env.CHROMIUM_EXECUTABLE}:{});
try{
 for(const [width,height,reducedMotion,deviceScaleFactor] of specs){
  const p=await browser.newPage({viewport:{width,height},reducedMotion,deviceScaleFactor,locale:'ru-RU'});
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.route('http://search-fixture.test/**',r=>r.fulfill({status:200,contentType:'text/html',body:
    '<!doctype html><html class="traksos-browser" lang="ru"><body><div class="app role-client"><main id="root" style="width:min(100%,1000px);box-sizing:border-box;margin:auto;padding:14px"></main></div></body></html>'}));
  await p.goto('http://search-fixture.test/');
  for(const rules of css)await p.addStyleTag({content:rules});
  await p.addScriptTag({content:fixture.outputFiles[0].text});
  const radar=p.locator('.search-card .radar'),toggle=p.getByRole('button',{name:'Свернуть поиск'});
  await radar.waitFor();await p.waitForFunction(()=>window.mock.reads.length>=1);
  const shot=async state=>{
   if(process.env.QA_SHOTS&&[390,1440].includes(width))
    await p.screenshot({type:'jpeg',quality:32,path:process.env.QA_SHOTS+'/'+state+'-'+width+'.jpg',animations:'disabled'});
  };
  const current=async()=>p.evaluate(()=>({width:window.innerWidth,scroll:document.documentElement.scrollWidth}));
  const data=[{id:'one',name:'Учебный мастер 1',price:500000,eta_minutes:25,diffPct:0,status:'active'},
     {id:'two',name:'Учебный мастер 2',price:580000,eta_minutes:33,diffPct:1,status:'active'}];
  const snapshot=async items=>p.evaluate(offers=>{
    window.mock.response={offers,autoPick:true,until:new Date(Date.now()+125000).toISOString()};
    window.mock.listener({type:'order',orderId:'case-A'});
  },items);
  if(baseline){
   await snapshot(data);await p.getByText('Учебный мастер 2',{exact:true}).waitFor();await shot('before');
   console.log('PASS baseline, actual Search render',width);await p.close();continue;
  }
  const desktop=width>=900;
  assert.equal(await toggle.isVisible(),desktop);
  const sweep=radar.locator('.sweep');
  if(desktop){
   const anim=await sweep.evaluate(e=>{const s=getComputedStyle(e);return [s.animationName,s.animationDuration,s.animationTimingFunction,s.animationIterationCount]});
   if(reducedMotion==='no-preference')assert.deepEqual(anim,['pc-client-search-radar','8s','linear','infinite']);
   else assert.equal(anim[0],'none');
   assert.equal(await radar.locator('.blip:visible').count(),0,'unanswered candidates are not offer markers');
   await toggle.press('Enter');const open=p.getByRole('button',{name:'Раскрыть поиск'});
   await open.waitFor();assert.equal(await open.getAttribute('aria-expanded'),'false');
   assert.equal(await open.evaluate(e=>e===document.activeElement),true);
   await radar.waitFor({state:'hidden'});await snapshot(data);
   await p.getByRole('status').filter({hasText:'2 отклика'}).waitFor();
   assert.equal(await p.getByRole('button',{name:'Посмотреть условия'}).count(),0,'hidden offers are absent from keyboard/screen reader tree');
   await p.evaluate(()=>window.mock.remount());
   await p.getByRole('status').filter({hasText:'2 отклика'}).waitFor();
   await radar.waitFor({state:'hidden'});
   if(width===1440)await shot('collapsed');
   await open.press('Enter');await radar.waitFor();
   assert.equal(await radar.locator('.blip.on:visible').count(),2);
   assert.equal(await toggle.getAttribute('aria-expanded'),'true');
  }else{
   await snapshot(data);await p.getByText('Учебный мастер 2',{exact:true}).waitFor();
   assert.notEqual(await sweep.evaluate(e=>getComputedStyle(e).animationName),'pc-client-search-radar');
  }
  const g=await current();assert.ok(g.scroll<=g.width,g.scroll+'>'+g.width);
  await shot('after');
  const card=p.locator('.offer').filter({hasText:'Учебный мастер 2'});
  await card.getByRole('button',{name:'Посмотреть условия',exact:true}).click();
  const review=p.getByRole('dialog',{name:'Условия отклика'});await review.getByText('Учебный мастер 2',{exact:true}).waitFor();
  await p.keyboard.press('Escape');await review.waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>window.mock.writes.length),0);
  if(desktop){
   await toggle.press('Enter');
   await p.evaluate(()=>window.mock.next());await toggle.waitFor();
   assert.equal(await toggle.getAttribute('aria-expanded'),'true','different order must not inherit collapsed state');
  }
  assert.deepEqual(errors,[]);
  console.log('PASS desktop/mobile Search disclosure, second offer and order boundary',width,height,reducedMotion,deviceScaleFactor);
  await p.close();
 }
}finally{await browser.close();}
