import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
const entry=`
import {createRoot} from 'react-dom/client';
import {PlannedVisitPricePanel} from './web/src/screens/plannedVisitPricePanel.tsx';
const start='2026-12-13T10:02:00Z';
const row={id:'training',side:window.mode==='review'?'owner':'performer',version:2,startsAt:start,endsAt:'2026-12-13T11:02:00Z'};
window.fixture={writes:[],reads:0,
 data:window.mode==='review'?{kind:'planned_price',priceId:'training-price',reviewed:false,capacity:{},proposal:{amount:{callOut:10000,callOutWithFee:10000,clientFee:0,hour:null},interval:{startsAt:start,endsAt:row.endsAt,prepMinutes:0,travelMinutes:1,afterMinutes:1}}}:{kind:'planned_price_empty',limits:{floor:10000,ceil:990000,usual:25000},hour:null,minPrep:0}};
createRoot(document.getElementById('root')).render(<PlannedVisitPricePanel row={row} scope={{scopeId:'scope-training'}} userId="test-only" disabled={false}/>);
`;
const stubs={
 '../api.ts': 'export const getSessionEpoch=()=>0;export const get=async()=>window.fixture.data;export const post=async(path,payload)=>{window.fixture.writes.push({path,payload});throw Error("Учебный потерянный ответ");};',
 './privateRead20261124.ts':'export const usePrivateRead=()=>({data:window.fixture.data,loading:false,error:null,reload:async()=>{window.fixture.reads++;}});',
 './plannedVisitPriceValidation.ts':'export const checkPrice=x=>x;export const checkPriceProposal=x=>x;export const checkPriceReview=x=>x;',
 './plannedVisitCheckoutValidation.ts':'export const checkReadiness=x=>x;export const readinessMessage=x=>x;'
};
const r=await build({stdin:{sourcefile:'planned-cutoff-fixture.tsx',contents:entry,resolveDir:process.cwd(),loader:'tsx'},
 bundle:true,format:'iife',jsx:'automatic',write:false,plugins:[{name:'synthetic-local-api',setup(b){
 b.onResolve({filter:/./},x=>Object.hasOwn(stubs,x.path)?{path:x.path,namespace:'stub'}:undefined);
 b.onLoad({filter:/./,namespace:'stub'},x=>({contents:stubs[x.path],loader:'js'}));
}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const epoch=new Date('2026-12-13T10:00:00Z');
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await browser.newContext({viewport:{width,height},serviceWorkers:'block',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{for(const mode of ['timer','clock-jump','uncertain','review']){
   const p=await c.newPage();p.setDefaultTimeout(4500);const errors=[],requests=[];
   p.on('pageerror',e=>errors.push(e.message));
   await p.route('**/*',r=>{requests.push(r.request().url());return r.abort();});
   await p.clock.install({time:epoch});
   await p.setContent('<meta name="viewport" content="width=device-width, initial-scale=1"><main id="root"></main>');
   await p.evaluate(m=>{window.mode=m;},mode);
   await p.addScriptTag({content:r.outputFiles[0].text});
   const button=p.getByRole('button',{name:mode==='review'?'Ознакомился с ценой и интервалом':'Предложить цену и интервал',exact:true});
   const writes=()=>p.evaluate(()=>window.fixture.writes.length);
   await button.waitFor();
   if(mode!=='review'){
    await p.getByLabel('Цена выезда, ₽').fill('250');
    await p.getByLabel(/Сборы, минут/).fill('0');
    await p.getByLabel('Дорога до машины, минут').fill('1');
    await p.getByLabel('Запас после работ, минут').fill('1');
   }
   assert.ok(await button.isEnabled());
   if(mode==='timer'){
    await p.clock.fastForward(61_000);
    await p.getByRole('status').getByText(/На сборы и дорогу уже не хватает/).waitFor();
    assert.ok(await button.isDisabled());assert.equal(await writes(),0);
   }else if(mode==='clock-jump'||mode==='review'){
    await p.clock.setFixedTime(new Date(epoch.getTime()+(mode==='review'?121_000:61_000)));
    assert.ok(await button.isEnabled(),'fixture leaves the old painted button active');
    await button.press('Enter');
    await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.disabled&&/Предложить цену|Ознакомился/.test(b.textContent)));
    assert.equal(await writes(),0,'live handler must block stale write even before timers run');
   }else{
    await button.press('Enter');
    await p.getByRole('alert').getByText('Учебный потерянный ответ',{exact:true}).waitFor();
    const retry=p.getByRole('button',{name:'Повторить предложение или решение'});
    assert.ok(await retry.isEnabled());assert.equal(await writes(),1);
    await p.clock.fastForward(61_000);
    await p.getByRole('status').getByText(/Окно выезда для прежнего предложения прошло/).waitFor();
    assert.ok(await retry.isDisabled());
    await p.getByRole('button',{name:'Проверить цену без повтора'}).press('Enter');
    assert.equal(await p.evaluate(()=>window.fixture.reads),1);assert.equal(await writes(),1);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
   console.log('PASS planned price live cutoff',mode,width,height);
   await p.close();
 }}finally{await c.close();}
}}finally{await browser.close();}
