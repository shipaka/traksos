// Run against the disposable TrakSOS sandbox with a seeded owner and Chromium.
// The only modified responses are synthetic garage/trailer/history reads.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
import assert from 'node:assert/strict';
const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET,out=process.env.QA_LOG??'e2e/shots/mini-garage-filter';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local synthetic sandbox only');
const model='Actros 1851 LS GigaSpace 4x2 Euro VI · учебная модификация кабины';
const row={id:'11111111-1111-4111-8111-111111111111',brand:'Mercedes-Benz',model,plate:'А001АА78'};
const trailer={id:'22222222-2222-4222-8222-222222222222',brand:'Учебный полуприцеп',model:'Точное длинное имя модели',plate:'Р002АА78',archived_at:null};
await fs.mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const result=[];
try{
 for(const [w,h] of [[320,568],[390,844],[1440,900]]){
  const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<900,hasTouch:w<900,userAgent:w<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  const p=await c.newPage();p.setDefaultTimeout(7500);const seen=[];
  await c.route('**/*',r=>{const uri=new URL(r.request().url());if(uri.origin!==base)return r.abort(); if(uri.pathname==='/api/me/mini-garage')return r.fulfill({json:{items:[row]}});if(uri.pathname==='/api/me/mini-trailers')return r.fulfill({json:{items:[trailer]}});if(uri.pathname==='/api/me/mini-reports'){seen.push(uri.search);return r.fulfill({json:{items:[],next:null}});}return r.continue();});
  const ticket=issueSandboxTicket('owner',secret,Date.now());
  await p.goto(base+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket));
  await p.waitForURL(u=>u.hash==='#/fleet');
  await p.locator('header.top .sandbox-test-badge').first().waitFor();
  const consent=p.locator('.tr-offer-consent[role=dialog]:visible');
  await p.waitForTimeout(500);
  for(let i=0;i<5&&await consent.count();i++){
    await consent.first().locator('input[type=checkbox]').check();await consent.first().getByRole('button',{name:'Принимаю',exact:true}).click();await p.waitForTimeout(220);
  }
  const cookie=p.getByRole('button',{name:'Понятно',exact:true});if(await cookie.count())await cookie.first().click({timeout:2000}).catch(()=>{});
  await p.evaluate(id=>location.hash='#/mini-diagnostic/'+id,row.id);
  const field=p.getByRole('combobox',{name:'Техника из гаража',exact:true});await field.waitFor();
  await field.locator('option[value="'+row.id+'"]').waitFor({state:'attached'});
  await p.getByText('Пока нет синхронизированных записей.',{exact:true}).waitFor();
  const geo=await field.evaluate(e=>{const b=e.getBoundingClientRect();return {w:Math.round(b.width),right:Math.round(b.right),scroll:document.documentElement.scrollWidth,viewport:innerWidth};});
  const summary=p.locator('.mini-garage-selection');const printed=await summary.count()?await summary.innerText():'';
  await field.scrollIntoViewIfNeeded();await p.screenshot({path:out+'/mini-'+w+'.png'});
  {
   assert.equal(await field.inputValue(),row.id);assert.ok(geo.right<=geo.viewport&&geo.scroll===geo.viewport,JSON.stringify(geo));assert.ok(printed.includes(model)&&printed.includes(row.plate));
   await field.selectOption('trailer-'+trailer.id);await p.waitForFunction(()=>document.querySelector('.mini-garage-selection')?.textContent?.includes('Точное длинное имя модели'));
   assert.ok(seen.some(s=>new URLSearchParams(s).get('vehicleId')===row.id));assert.ok(seen.some(s=>new URLSearchParams(s).get('trailerId')===trailer.id));
   await field.selectOption('');await p.getByText('Пока нет синхронизированных записей.',{exact:true}).waitFor();assert.equal(await summary.count(),0);assert.ok(seen.some(s=>s===''));
  }
  result.push({w,geo,printed,queries:seen});await fs.writeFile(out+'/evidence.json',JSON.stringify(result,null,2));await c.close();
 }
}finally{await browser.close();}
