// Browser/real PostgreSQL regression for an explicitly disposable seeded sandbox.
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {issueSandboxTicket,SANDBOX_LANDING} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL, secret=process.env.SANDBOX_SHARED_SECRET;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local synthetic sandbox only');
const out=process.env.QA_LOG??'e2e/shots/partner-case-focus';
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
const who=async role=>(await db.query('select id from users where phone=$1',[SANDBOX_USER_PHONE[role]])).rows[0].id;
const own=await who('owner'),ins=await who('insurer'),insp=await who('inspection');
const vehicles=(await db.query("insert into vehicles(owner_id,brand,model,year,plate) values($1,'Scania','R450 учебная',2024,'А045АА78'),($1,'DAF','XF 530 учебная',2023,'А046АА78') returning id",[own])).rows;
const ids={};for(const [role,id,kind,stage,v] of [['insurer',ins,'insurance','received',vehicles[0].id],['inspection',insp,'inspection',null,vehicles[1].id]]){
 ids[role]=(await db.query("insert into vehicle_service_requests(owner_id,requested_by,vehicle_id,kind,status,insurance_stage,assigned_to,comment) values($1,$1,$2,$3,'sent_to_partner',$4,$5,'Учебное дело веб партии') returning id",[own,v,kind,stage,id])).rows[0].id;
}
const focus=p=>p.evaluate(()=>[document.activeElement?.tagName,document.activeElement?.textContent?.trim().slice(0,100)]);
try{
 for(const [role,w,h] of [['insurer',320,568],['insurer',1440,900],['inspection',390,844]]){
  const c=await context(w,h),p=await c.newPage();p.setDefaultTimeout(7500);const m=p.locator('main');
  try {
   if(role==='insurer')await db.query("update vehicle_service_requests set insurance_stage='received' where id=$1",[ids.insurer]);
   await auth(p,role);await p.waitForTimeout(3300);
   if(role==='insurer'){
    const link=m.locator('a[href="#/insurance/request/'+ids.insurer+'"]:visible').first();await link.waitFor();await link.click();
    await m.getByRole('heading',{name:/Scania R450/}).waitFor();assert.equal(await p.locator('.tr-inner-hero[data-route^="insurance/request/"]').count(),0);
    if(w===320){
      await m.getByRole('link',{name:/К списку страховых/}).click();
      await p.waitForFunction(id=>document.activeElement?.getAttribute('href')==='#/insurance/request/'+id,ids.insurer);
      await log({role,w,step:'returned to existing exact link',focus:await focus(p)});
      await link.click();
    }
    await m.getByRole('heading',{name:/Scania R450/}).waitFor();
    await p.evaluate(()=>window.scrollTo(0,0));
    await p.screenshot({path:out+'/shots/insurer-'+w+'.png'});
    const button=m.getByRole('button',{name:'Принять в работу',exact:true});await button.focus();await button.press('Enter');
    await p.waitForFunction(()=>document.activeElement?.matches('.insurance-live-copy > strong')&&document.activeElement?.textContent?.includes('Подготовка предложений'));
    const stage=(await db.query('select insurance_stage from vehicle_service_requests where id=$1',[ids.insurer])).rows[0].insurance_stage;
    assert.equal(stage,'preparing');await log({role,w,step:'accepted and focused',focus:await focus(p),stage});
    if(w===320){
      await m.getByRole('link',{name:/К списку страховых/}).click();
      await p.waitForFunction(()=>document.activeElement?.tagName==='H2'&&document.activeElement?.textContent?.includes('Рабочая очередь'));
      await log({role,w,step:'returned to fallback when case moved',focus:await focus(p)});
    }
   }else{
    await p.evaluate(id=>location.hash='#/inspections/'+id,ids.inspection);
    const submit=m.getByRole('button',{name:'Внести результат техосмотра'});await submit.waitFor();
    for(const s of ['Проверка документов','Осмотр транспортного средства','Результат проверки'])await m.getByLabel(s,{exact:true}).check();
    await m.getByPlaceholder('Фактические результаты проверки').fill('Учебный завершённый результат.');
    await submit.focus();await submit.press('Enter');
    await p.waitForFunction(()=>document.activeElement?.textContent==='Заявка завершена в TrakSOS');
    assert.equal((await db.query('select status from vehicle_service_requests where id=$1',[ids.inspection])).rows[0].status,'completed');
    await log({role,w,step:'authoritative result focus',focus:await focus(p)});
    await p.screenshot({path:out+'/shots/inspection-'+w+'.png'});
   }
  }finally{await c.close();}
 }
}finally{await browser.close();await db.end();}
