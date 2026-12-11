// Read-only local sandbox acceptance for QA24H-47. Never use a live instance.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {issueSandboxTicket,SANDBOX_LANDING} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local sandbox only');
const shots=process.env.QA_LOG??'e2e/shots/mini-entry';
await fs.mkdir(shots,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
const id='11111111-1234-4111-8111-111111111111';
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const p=await c.newPage();p.setDefaultTimeout(12000);
 const counters={vehicles:0,trailers:0,history:[]};
 let failTrailers=true,failVehicles=false;
 await p.route('**/api/me/mini-garage',r=>{counters.vehicles++;return failVehicles?r.fulfill({status:503,json:{error:'fixture'}}):r.fulfill({json:{items:[{id,brand:'Scania',model:'R450',plate:'Учебный'}]}});});
 await p.route('**/api/me/mini-trailers',r=>{counters.trailers++;return failTrailers?r.fulfill({status:503,json:{error:'fixture'}}):r.fulfill({json:{items:[{id,brand:'Учебный прицеп',model:null,plate:null,archived_at:null}]}});});
 await p.route('**/api/me/mini-reports?*',r=>{counters.history.push(new URL(r.request().url()).search);return r.fulfill({json:{items:[],next:null}});});
 async function go(hash){await p.evaluate(x=>location.hash=x,hash);await p.waitForURL(u=>u.hash===hash);}
 try{
 const ticket=issueSandboxTicket('owner',secret,Date.now());
 await p.goto(base+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket),{waitUntil:'domcontentloaded'});
 await p.waitForFunction(hash=>location.hash===hash,SANDBOX_LANDING.owner);
 await p.locator('header.top .sandbox-test-badge').first().waitFor();
 const consent=p.locator('.tr-offer-consent[role=dialog]:visible');
 await p.waitForTimeout(430);
 for(let i=0;i<5&&await consent.count();i++){
    await consent.first().locator('input[type=checkbox]').check();
    await consent.first().getByRole('button',{name:'Принимаю',exact:true}).click();
    await p.waitForTimeout(220);
 }
 const cookie=p.getByRole('button',{name:'Понятно',exact:true});
 if(await cookie.count()) await cookie.first().click({timeout:2000}).catch(()=>{});
 await p.waitForTimeout(2000);
 await go('#/techbase/driver');
 const materials=p.getByRole('region',{name:'Поиск технических материалов'});
 await materials.getByLabel('Марка техники',{exact:true}).fill('Scania');
 await materials.getByLabel('Модель',{exact:true}).fill('R450');
 const move=materials.getByRole('button',{name:'Коды для выбранной техники',exact:true});
 await move.focus();await move.press('Enter');
 const codes=p.getByRole('region',{name:'Коды неисправностей'});
 await codes.waitFor();
 await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Поиск кодов для техники');
 const head=await codes.getByRole('heading',{name:'Коды неисправностей'}).boundingBox();
 const top=await p.locator('header.top').boundingBox();
 assert.ok(head.y>=top.y+top.height&&head.y<height,JSON.stringify({width,head,top}));
 assert.equal(await codes.getByLabel('Модель',{exact:true}).inputValue(),'R450');
 await p.screenshot({path:shots+'/codes-'+width+'.png'});
 await go('#/mini-diagnostic/'+id);
 await p.getByText('Пока нет синхронизированных записей.',{exact:true}).waitFor();
 const retry=p.getByRole('button',{name:'Повторить загрузку прицепов',exact:true});
 await retry.waitFor();
 assert.equal(await p.getByLabel('Техника из гаража').inputValue(),id);
 assert.deepEqual(counters.history,['?vehicleId='+id]);
 const title='Mini Diagnostic — мои диагностики';
 assert.equal(await p.getByRole('heading',{name:title,exact:true}).count(),1);
 const refresh=p.getByRole('button',{name:'Обновить подписку и мои диагностики',exact:true});
 const box=await refresh.boundingBox();
 const hit=await refresh.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));});
 assert.ok(box.y>=0&&box.y+box.height<height&&hit,JSON.stringify({width,box,hit}));
 await p.screenshot({path:shots+'/mini-partial-'+width+'.png'});
 failTrailers=false;await retry.click();
 await p.getByLabel('Техника из гаража').locator('option[value="trailer-'+id+'"]').waitFor({state:'attached'});
 assert.deepEqual([counters.vehicles,counters.trailers,counters.history.length],[1,2,1]);
 failVehicles=true;
 await go('#/mini-diagnostic/trailer-'+id);
 await p.getByRole('button',{name:'Повторить загрузку машин',exact:true}).waitFor();
 await p.getByText('Пока нет синхронизированных записей.',{exact:true}).waitFor();
 assert.deepEqual(counters.history,['?vehicleId='+id,'?trailerId='+id]);
 console.log(JSON.stringify({width,height,pass:true,counters}));
 }finally{await c.close();}
}));}finally{await browser.close();}
