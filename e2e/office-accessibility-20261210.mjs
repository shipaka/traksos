// Browser regression for a local disposable sandbox; incident responses are synthetic.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {issueSandboxTicket,SANDBOX_LANDING} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL, secret=process.env.SANDBOX_SHARED_SECRET;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local synthetic sandbox only');
const out=process.env.QA_LOG??'e2e/shots/office-accessibility';
await fs.mkdir(out+'/shots',{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const log=(data)=>fs.appendFile(out+'/evidence.jsonl',JSON.stringify(data)+'\n');
async function context(w,h){
 const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<900,hasTouch:w<900,userAgent:w<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 return c;
}
async function auth(p,role){
 const ticket=issueSandboxTicket(role,secret,Date.now());
 await p.goto(base+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket),{waitUntil:'domcontentloaded'});
 await p.waitForFunction(h=>location.hash===h,SANDBOX_LANDING[role],{timeout:15000});
 await p.locator('header.top .sandbox-test-badge').first().waitFor({timeout:15000});
 const consent=p.locator('.tr-offer-consent[role=dialog]:visible');
 await p.waitForTimeout(430);
 for(let i=0;i<5&&await consent.count();i++){
    await consent.first().locator('input[type=checkbox]').check();
    await consent.first().getByRole('button',{name:'Принимаю',exact:true}).click();
    await p.waitForTimeout(220);
 }
 const cookie=p.getByRole('button',{name:'Понятно',exact:true});
 if(await cookie.count()) await cookie.first().click({timeout:2000}).catch(()=>{});
}
import pg from 'pg';
import assert from 'node:assert/strict';
import {SANDBOX_USER_PHONE} from '../server/src/services/sandboxTickets.ts';
const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
const own=(await db.query('select id from users where phone=$1',[SANDBOX_USER_PHONE.owner])).rows[0].id;
const v=(await db.query('select id from vehicles where owner_id=$1 limit 1',[own])).rows[0].id;
const order=(await db.query("insert into orders(client_id,created_by,vehicle_id,service,status,description,address,brand,model,year,lat,lng,payment_method) values($1,$1,$2,'tow','searching','Учебный рейс','Учебная набережная, 46','Scania','R440',2012,59.93,30.36,'cash') returning id,number",[own,v])).rows[0];
const timestamp='2026-12-10T12:00:00.000Z';
const ops=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222'].map(correlationId=>({correlationId,component:'orders',operationKind:'other',outcome:'unknown',disposition:'manual_review',startedAt:timestamp,updatedAt:timestamp,deadlineAt:timestamp,retriesCompleted:0,retryNotBefore:null}));
try {
 for(const [w,h] of [[320,568],[1440,900]]){
  const c=await context(w,h),p=await c.newPage();p.setDefaultTimeout(7500);const m=p.locator('main').first();
  try{
   await p.route('**/api/admin/operation-incidents**',r=>{const u=new URL(r.request().url());if(u.pathname==='/api/admin/operation-incidents')return r.fulfill({json:{scope:'open',coverage:'registered_operations_only',items:ops,truncated:false,matchingCount:2}});
    const operation=ops.find(o=>u.pathname.endsWith(o.correlationId));return r.fulfill({json:{operation,events:[{eventId:'33333333-3333-4333-8333-333333333333',occurredAt:timestamp,kind:'started',reason:'started'}],truncated:false}});});
   await auth(p,'admin');await p.waitForTimeout(3300);
   await p.evaluate(()=>location.hash='#/admin/section/dispatch');
   const label='Активные заявки';
   const list=m.getByRole('region',{name:label,exact:true});
   const link=list.getByRole('link',{name:'Открыть заявку №'+order.number,exact:true});await link.waitFor();
   assert.equal(await list.getAttribute('tabindex'),null);assert.equal(await link.getAttribute('href'),'#/order/'+order.id);
   assert.ok(await link.evaluate(e=>{
     const r=e.getBoundingClientRect(),b=e.closest('.dispatcher-table-scroll').getBoundingClientRect();
     return r.left>=b.left-1&&r.right<=b.right+1;
   }));
   await list.scrollIntoViewIfNeeded();
   await p.screenshot({path:out+'/shots/dispatch-'+w+'.png'});
   await p.evaluate(()=>location.hash='#/admin/section/diagnostics');
   await m.getByText('Инциденты операций',{exact:true}).first().click();
   const area=m.getByRole('region',{name:'Инциденты операций'});
   await area.getByRole('button',{name:'Обновить список инцидентов'}).click();await area.getByText('Показано: 2.',{exact:false}).waitFor();
   for(const op of ops){
    assert.equal(await area.getByRole('button',{name:'Скопировать UUID операции '+op.correlationId,exact:true}).count(),1);
    assert.equal(await area.getByRole('button',{name:'Открыть историю операции '+op.correlationId,exact:true}).count(),1);
   }
   const opener=area.getByRole('button',{name:'Открыть историю операции '+ops[1].correlationId,exact:true});
   await opener.focus();await opener.press('Enter');const title=area.getByRole('heading',{name:'Текущее состояние при запросе истории',exact:true});await title.waitFor();
   await p.waitForFunction(()=>document.activeElement?.textContent==='Текущее состояние при запросе истории');
   await p.screenshot({path:out+'/shots/incident-'+w+'.png'});
   await area.getByRole('button',{name:'Закрыть историю',exact:true}).click();
   await p.waitForFunction(id=>document.activeElement?.getAttribute('aria-label')==='Открыть историю операции '+id,ops[1].correlationId);
   await log({w,region:label,tabStop:false,actionLabels:4,historyFocus:'heading then exact opener'});
  }finally{await c.close();}
 }
}finally{await browser.close();await db.end();}
