// QA24H-50. Real local PostgreSQL for the history GET; the archive response is simulated.
import {chromium,devices} from 'playwright';
import pg from 'pg';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket,SANDBOX_LANDING,SANDBOX_USER_PHONE} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET,out=process.env.QA_LOG??'e2e/shots/garage-trailer-history';
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local sandbox only');
await mkdir(out,{recursive:true});
const db=new pg.Client({connectionString:process.env.DATABASE_URL});await db.connect();
const owner=(await db.query('select id from users where phone=$1',[SANDBOX_USER_PHONE.owner])).rows[0].id;
const truck=(await db.query('select id from vehicles where owner_id=$1 limit 1',[owner])).rows[0].id;
const id=randomUUID(),ids=Array.from({length:101},randomUUID),point=ids[0];
await db.query("insert into garage_trailers(id,owner_id,brand,model,year,plate) values($1,$2,'Учебный прицеп','QA50',2021,'QA50')",[id,owner]);
await db.query("insert into garage_couplings(id,owner_id,trailer_id,truck_id,started_at,ended_at) select k,$2,$3,$4,'2022-02-01T00:00:00.123456Z','2022-02-01T00:00:00.123456Z' from unnest($1::uuid[]) k",[ids,owner,id,truck]);
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
try{await Promise.all([[320,568],[390,844],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
 const p=await c.newPage();p.setDefaultTimeout(10000);
 const shot=name=>p.screenshot({path:out+'/'+name+'-'+width+'.png'});
 try{
  const ticket=issueSandboxTicket('owner',secret,Date.now());
  await p.goto(base+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket),{waitUntil:'domcontentloaded'});
  await p.waitForFunction(x=>location.hash===x,SANDBOX_LANDING.owner);
  const consent=p.locator('.tr-offer-consent[role=dialog]:visible');await p.waitForTimeout(450);
  for(let i=0;i<5&&await consent.count();i++){await consent.first().locator('input[type=checkbox]').check();await consent.first().getByRole('button',{name:'Принимаю',exact:true}).click();await p.waitForTimeout(220);}
  const ack=p.getByRole('button',{name:'Понятно',exact:true});if(await ack.count())await ack.first().click().catch(()=>{});
  await p.evaluate(()=>location.hash='#/garage');
  const area=p.locator('#garage-trailers-section'),card=area.locator('#garage-trailer-'+id);
  const start=card.getByRole('button',{name:'История сцепок',exact:true});
  const panel=card.getByRole('region',{name:'История сцепок',exact:true});
  let fail=true;
  await p.route('**/api/me/mini-trailers/*/couplings*',async r=>{
    if(!fail)return r.continue();
    fail=false;await new Promise(t=>setTimeout(t,750));return r.fulfill({status:503,json:{error:'fixture'}});
  });
  await start.focus();await start.press('Enter');
  await panel.getByRole('status').getByText('Загружаем историю сцепок…',{exact:true}).waitFor();
  const error=panel.getByRole('alert');await error.waitFor();
  const err=await error.boundingBox();
  assert.ok(err.y>=0&&err.y+err.height<=height,JSON.stringify({width,err}));
  await shot('coupling-retry');
  const read1=p.waitForResponse(r=>new URL(r.url()).pathname.endsWith('/couplings')&&r.status()===200);
  await panel.getByRole('button',{name:'Повторить загрузку истории'}).click();
  const first=await(await read1).json();assert.equal(first.items.length,100);assert.ok(first.next);
  const more=panel.getByRole('button',{name:'Показать более ранние сцепки'});
  await more.waitFor();await p.waitForFunction(id=>document.activeElement?.id===id,'trailer-couplings-'+id);
  const read2=p.waitForResponse(r=>new URL(r.url()).searchParams.get('after')===first.next&&r.status()===200);
  await more.scrollIntoViewIfNeeded();await more.click();
  const second=await(await read2).json();assert.equal(second.items.length,1);assert.equal(second.next,null);
  assert.deepEqual([...new Set([...first.items,...second.items].map(x=>x.id))].sort(),ids.sort());
  await more.waitFor({state:'detached'});
  await card.getByRole('button',{name:'Свернуть историю сцепок',exact:true}).click();
  let archived=false,post=0;
  await p.route('**/api/me/mini-trailers',r=>r.fulfill({json:{items:[{id,brand:'Учебный прицеп',model:'QA50',year:2021,plate:'QA50',archived_at:archived?'2026-12-10T00:00:00Z':null,revision:archived?2:1,truck_id:null,truck_label:null}]}}));
  await p.route('**/api/me/mini-trailers/*/archive',async r=>{post++;archived=true;return r.fulfill({json:{id,archived_at:'2026-12-10T00:00:00Z',revision:2}})});
  p.on('dialog',d=>d.accept());
  const archive=card.getByRole('button',{name:'В архив',exact:true});await archive.focus();await archive.press('Enter');
  const receipt=area.getByText('Прицеп перенесён в архив.',{exact:true});
  await receipt.waitFor();await p.waitForFunction(()=>document.activeElement?.textContent==='Прицеп перенесён в архив.');
  assert.equal(post,1);assert.equal(await card.count(),0);
  await shot('archive-receipt');
  console.log(JSON.stringify({width,height,history:first.items.length+second.items.length,archive:'exact receipt focused',fixture:point}));
 }finally{await c.close();}
}));}finally{await browser.close();await db.end();}
