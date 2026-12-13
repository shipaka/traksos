// QA24H-48: regular guest browser only; the map feed and tiles are synthetic.
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const base=process.env.SANDBOX_BROWSER_BASE_URL;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local sandbox only');
const shots=process.env.QA_LOG??'e2e/shots/public-map-refresh';
await mkdir(shots,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
const pts=(name,lat,lng)=>({id:name==='Север Дизель'?'training-north':'training-west',kind:'service',name,lat,lng});
const north=pts('Север Дизель',59.9,30.3),oldWest=pts('Запад Дизель',59.9,30.3),newWest=pts('Запад Дизель',43.1,131.9);
const png='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>';
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>{const u=new URL(r.request().url());return u.origin===base?r.continue():u.hostname==='tile.openstreetmap.org'?r.fulfill({body:png,contentType:'image/svg+xml'}):r.abort();});
 let points=[north,oldWest];
 await c.route('**/api/public/partner-map',r=>r.fulfill({json:{source:'verified_stationary_opt_in',points}}));
 const p=await c.newPage();p.setDefaultTimeout(10000);
 const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
 const open=()=>p.getByRole('button',{name:width<900?'Открыть карту партнёров':'Развернуть карту партнёров',exact:true}).click();
 const close=()=>dialog.getByRole('button',{name:'Закрыть карту',exact:true}).click();
 const listTrigger=dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true});
 try{
   await p.goto(base+'/#/');
   const cookie=p.getByRole('button',{name:'Понятно',exact:true});if(await cookie.count())await cookie.first().click().catch(()=>{});
   await open();await listTrigger.click();
   await dialog.getByRole('button',{name:'Север Дизель',exact:true}).click();
   await dialog.getByRole('button',{name:'Скрыть карточку'}).click();
   await dialog.getByRole('button',{name:'Скрыть список СТО'}).click();
   await dialog.getByRole('button',{name:'Показать 2 партнёров поблизости',exact:true}).click();
   const panel=dialog.getByRole('group',{name:'Выбрать СТО из группы'});
   await panel.waitFor();
   points=[north,newWest];
   await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await panel.waitFor({state:'detached'});
   await dialog.getByText('Расположение партнёров изменилось.',{exact:false}).waitFor();
   await p.waitForFunction(()=>document.activeElement?.classList.contains('tr-network-list-trigger'));
   assert.equal(await dialog.getByRole('button',{name:'СТО Север Дизель',exact:true}).count(),1);
   await p.screenshot({path:shots+'/cluster-refreshed-'+width+'.png'});
   await close();await dialog.waitFor({state:'detached'});
   points=[{...north,lat:null},null];await open();
   const retry=dialog.getByRole('button',{name:'Повторить загрузку',exact:true});
   await retry.waitFor();assert.equal(await dialog.getByText('Пока нет СТО, разрешивших',{exact:false}).count(),0);
   assert.equal(await dialog.locator('.tr-network-marker').count(),0);
   points=[{...north,lat:60,lng:93},{...newWest,lat:null}];await retry.click();
   const partial=dialog.getByText('Данные сети получены частично.',{exact:false});
   await partial.waitFor();
   const directory=dialog.getByRole('button',{name:'Показать партнёров (1)',exact:true});
   const validMarker=dialog.getByRole('button',{name:'СТО Север Дизель',exact:true});
   await validMarker.waitFor();
   await p.screenshot({path:shots+'/partial-feed-'+width+'.png'});
   assert.ok(await directory.isVisible());
   points=[];await dialog.getByRole('button',{name:'Повторить загрузку точек',exact:true}).click();
   await dialog.getByText('Пока нет СТО, разрешивших',{exact:false}).waitFor();
   assert.equal(await partial.count(),0);
   console.log(JSON.stringify({width,height,group:'refreshed',feed:'invalid→partial→empty',validPointPreserved:true}));
 }finally{await c.close();}
}));}finally{await browser.close();}
