// Standalone synthetic React/Playwright regression; no real requests.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {AdminRegionalDemand} from './web/src/screens/adminRegionalDemand.tsx';
    window.mock={token:'synthetic-A',pending:[]};
    function App(){
      const [me,setMe]=useState({id:'A',roles:['admin']});
      window.changeSession=(token,user)=>{window.mock.token=token;flushSync(()=>setMe(user));};
      return <TestContext.Provider value={{me}}><AdminRegionalDemand/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'synthetic-only',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts')return {path:'api',namespace:'stub'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'stub'};
    });
    b.onLoad({filter:/./,namespace:'stub'},a=>({resolveDir:process.cwd(),loader:'tsx',contents:a.path==='ui'?
      "import {createContext,useContext} from 'react';export const TestContext=createContext({me:null});export const useMe=()=>useContext(TestContext);":
      "export class ApiError extends Error{constructor(status){super('synthetic');this.status=status}};export const getToken=()=>window.mock.token;export const get=path=>new Promise((resolve,reject)=>window.mock.pending.push({path,resolve,reject}));"}));
  }}]
});
const hash='a'.repeat(64);
const scope={scopeId:'scope-a',pointId:'point-a',region:'spb',zone:'spb',service:'electric',scopeHash:hash,
  radiusKm:30,cadenceSeconds:3600,brand:null,cargo:null,groupTrip:false,maxLocationAgeMs:600000,cashDebtLimit:300000,
  review:{minRecordedAbsences:2,minObservedBuckets:2,minZeroNearbyBuckets:1}};
const from='2026-01-01T00:00:00.000Z',until='2026-01-01T03:00:00.000Z';
const cohort=night=>({scope:{region:'spb',zone:'spb',service:'electric',night,from,until},
  coverage:'partial',reason:'stored_creation_cohort_only',counts:{total:0,dispatched:0,awaitingOwner:0,cancelled:0,completed:0,other:0,
  absence:{not_connected:0,temporarily_unavailable:0,no_response:0,offers_withdrawn:0,unknown:0}}});
const report={coverage:'partial',asOf:'2026-01-02T00:00:00.000Z',region:'spb',zone:'spb',service:'electric',pointId:'point-a',
  configuration:scope,demand:{day:cohort(false),night:cohort(true)},
  supply:{scope:'fixed_point_all_hours',history:{scopeHash:hash,coverage:'partial',expectedBuckets:3,observedBuckets:0,
    unavailableBuckets:0,missingBuckets:3,zeroNearbyBuckets:0,minNearby:null,maxNearby:null,meanNearby:null}},
  review:{day:{state:'below_review_threshold',recordedAbsences:0},night:{state:'below_review_threshold',recordedAbsences:0},
    pointHistory:{state:'insufficient_samples',incomplete:true},regionalAdequacy:'not_assessed',regionalShortage:'not_confirmed'}};
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const load=page.getByRole('button',{name:'Загрузить области'});
  const wait=n=>page.waitForFunction(n=>window.mock.pending.length===n,n);
  const resolve=(i,value)=>page.evaluate(({i,value})=>window.mock.pending[i].resolve(value),{i,value});
  const settle=()=>page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  const view=page.getByRole('region',{name:'Отчёт развития регионов'});
  const choose=async()=>{
    await page.getByLabel('Область наблюдения').selectOption('scope-a');
    await page.getByLabel('Начало периода (UTC)').fill('2026-01-01T00:00');
    await page.getByLabel('Конец периода (UTC)').fill('2026-01-01T03:00');
  };
  const request=()=>page.getByRole('button',{name:'Показать отчёт'}).click();
  await load.click();await wait(1);await resolve(0,{scopes:[scope]});await choose();
  await page.getByLabel('Начало периода (UTC)').fill('2026-01-01T00:01');await request();
  await page.getByRole('alert').filter({hasText:'кратны интервалу'}).waitFor();
  assert.equal(await page.evaluate(()=>window.mock.pending.length),1);
  await page.getByLabel('Начало периода (UTC)').fill('2026-01-01T00:00');await request();await wait(2);
  const path=await page.evaluate(()=>window.mock.pending[1].path);
  const parsed=new URL(path,'https://synthetic.invalid');
  assert.equal(parsed.pathname,'/api/admin/regional-demand/scopes/scope-a/report');
  assert.equal(parsed.searchParams.get('from'),from);assert.equal(parsed.searchParams.get('until'),until);
  await resolve(1,{...report,pointId:'wrong-point'});
  await page.getByRole('alert').filter({hasText:'Некорректный или устаревший'}).waitFor();
  assert.equal(await view.count(),0);
  await request();await wait(3);await resolve(2,report);await view.waitFor();
  await page.getByLabel('Конец периода (UTC)').fill('2026-01-01T04:00');
  assert.equal(await view.count(),0);
  await page.getByLabel('Конец периода (UTC)').fill('2026-01-01T03:00');await request();await wait(4);
  await page.evaluate(()=>window.changeSession('synthetic-B',{id:'A',roles:['admin']}));
  assert.equal(await page.getByLabel('Область наблюдения').count(),0);
  await resolve(3,report);await settle();assert.equal(await view.count(),0);
  await load.click();await wait(5);await resolve(4,{scopes:[scope]});await choose();await request();await wait(6);
  await page.evaluate(()=>window.changeSession('synthetic-C',{id:'B',roles:['client']}));
  await page.getByText('Раздел доступен администратору.').waitFor();
  await resolve(5,report);await settle();
  assert.equal(await view.count(),0);assert.equal(await load.count(),0);
  assert.deepEqual(errors,[]);
  console.log('Regional controller: synthetic validation and session isolation scenarios passed');
}finally{await browser.close();}
