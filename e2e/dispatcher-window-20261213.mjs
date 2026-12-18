import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import pg from 'pg';
import {issueSandboxTicket,SANDBOX_USER_PHONE} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.PUBLIC_URL,rev=process.env.TRAKSOS_BUILD_REV,ds=process.env.DATABASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);assert.match(ds,/^postgres:\/\/postgres@127\.0\.0\.1:\d+\/(traksos_dispatcher_sandbox|traksos_workdesk_sandbox)$/);
assert.equal(process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO,'true');
const h=await fetch(base+'/api/health').then(x=>x.json());assert.ok(h.sandbox&&h.db);if(rev&&/^[a-f0-9]{40}$/.test(rev))assert.equal(h.buildRevision,rev);
const enroll=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('admin',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(enroll.status,200);const token=(await enroll.json()).token;
const hdr={authorization:'Bearer '+token};const me=await fetch(base+'/api/me',{headers:hdr}).then(x=>x.json());assert.ok(me.roles.includes('admin'));
for (const type of ['privacy','client']){
 const r=await fetch(base+'/api/offers/current/'+type,{headers:hdr});
 const offer=await r.json();if(!offer?.id)continue;
 const ack=await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers:{...hdr,'content-type':'application/json'},body:'{}'});
 assert.equal(ack.status,200,type);
}

const db=new pg.Client({connectionString:ds});await db.connect();
const seed=await db.query(`insert into orders(number,client_id,created_by,service,status,is_sos,address,description,created_at)
 select 890000+g,id,id,'electric','working',true,'Учебный адрес '||g,'Только аудит очереди',now()-g*interval '4 seconds'
 from users cross join generate_series(1,100) g where phone=$1 returning number`,[SANDBOX_USER_PHONE.owner]);
assert.equal(seed.rowCount,100);
const omitted=await db.query(`insert into orders(number,client_id,created_by,service,status,is_sos,address,description)
 select 890101,id,id,'electric','awaiting_owner',false,'Учебный, ВНЕ снимка','Только аудит очереди' from users where phone=$1 returning number,status`,[SANDBOX_USER_PHONE.owner]);
assert.equal(omitted.rowCount,1);
const address='УчебныйМеждународныйТерминал'.repeat(5);
await db.query(`insert into orders(number,client_id,created_by,service,status,is_sos,address,description) select 890201,id,id,'tow','no_performer',false,$2,'Учебная история' from users where phone=$1`,[SANDBOX_USER_PHONE.owner,address]);
await db.end();
const snapshot=await fetch(base+'/api/admin/live',{headers:hdr}).then(x=>x.json());
const demand=await fetch(base+'/api/admin/demand?days=7&wait=10',{headers:hdr}).then(x=>x.json());
assert.equal(snapshot.length,100);assert.ok(snapshot.every(x=>x.active_total===101&&x.number!==890101));
assert.ok(demand.unresolvedNoPerformer.items.some(x=>x.number===890201));
console.log(JSON.stringify({snapshot:snapshot.length,active:snapshot[0].active_total,omitted:omitted.rows[0],history:demand.unresolvedNoPerformer.items.map(x=>x.number)}));

const getSearch=async (view,q='')=>{
 const res=await fetch(base+'/api/admin/live/search?'+new URLSearchParams({view,q}),{headers:hdr});
 assert.equal(res.status,200);return await res.json();
};
for(const [v,q] of [['all','№ 890101'],['owner',''],['owner','УЧЕБНЫЙ вне снимка']]){
 const rows=await getSearch(v,q);
 assert.deepEqual(rows.map(x=>[x.number,x.active_total]),[[890101,1]]);
}
assert.deepEqual(await getSearch('sos','№890101'),[]);
assert.deepEqual(await getSearch('all','не существующая улица'),[]);
assert.equal((await getSearch('sos')).length,100);
const wrong=await fetch(base+'/api/admin/live/search?view=invalid',{headers:hdr});
assert.equal(wrong.status,400);
const guest=await fetch(base+'/api/admin/live/search?view=owner');
assert.equal(guest.status,401);
const viewer=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(viewer.status,200);
const notAdmin=await fetch(base+'/api/admin/live/search?view=owner',{headers:{authorization:'Bearer '+(await viewer.json()).token}});
assert.equal(notAdmin.status,403);
console.log('PASS exact-number and Cyrillic address, all active / owner / SOS, no match, invalid filter and admin scope.');

const b=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM,args:['--disable-dev-shm-usage']}:{});
const out=process.env.QA_SHOTS;
if(out)await fs.mkdir(out,{recursive:true});
try{
 for (const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const touch=width<900;
  const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await ctx.newPage();p.setDefaultTimeout(11000);const errors=[],writes=[],globalQueries=[];
  try{
   p.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(t=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.token',t);},token);
   await ctx.route('**/*',async r=>{
     const q=r.request(),u=new URL(q.url());if(u.origin!==base)return r.abort();
     if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.continue();
     if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
     if(u.pathname==='/api/admin/live/search')globalQueries.push([u.searchParams.get('view'),u.searchParams.get('q')]);
     return r.continue();
   });
   await p.goto(base+'/#/admin/section/dispatch');
   const desk=p.locator('.dispatcher-desk'),live=desk.locator('[data-refresh-status="dispatch-live"]');
   await desk.getByRole('heading',{name:'Диспетчерская',exact:true}).waitFor();
   const total=desk.getByText(/^Получено 100 из 101 активных заявок/);
   await total.waitFor();
   const table=desk.locator('.dispatcher-table-wrap');await table.waitFor();
   const search=desk.getByRole('searchbox',{name:'Поиск заявки'});
   await search.fill('№ 890100');await desk.getByRole('link',{name:'Открыть заявку №890100',exact:true}).waitFor();
   assert.equal(await table.locator('tbody a').count(),1);
   await search.fill('№ 890101');
   const partial=desk.getByText('В полученном снимке совпадений нет. Вне снимка могут быть подходящие заявки.',{exact:true});
   const expand=desk.getByRole('button',{name:'Искать по всем активным заявкам',exact:true});
   await partial.waitFor();
   await expand.press('Enter');
   const exact=desk.getByRole('link',{name:'Открыть заявку №890101',exact:true});
   await exact.waitFor();assert.equal(await table.locator('tbody a').count(),1);
   await desk.getByText('По всей очереди: 1 из 1 совпадений.',{exact:true}).waitFor();
   assert.equal(await search.inputValue(),'№ 890101');
   assert.deepEqual(globalQueries,[['all','№ 890101']]);
   const back=desk.getByRole('button',{name:'Вернуться к текущему снимку',exact:true});
   assert.equal(await back.evaluate(e=>document.activeElement===e),true);
   await back.press('Enter');await partial.waitFor();
   const clear=desk.getByRole('button',{name:'Сбросить поиск',exact:true});
   // Keep the entire real button between the sticky header and navigation in
   // the short landscape viewport; then use an ordinary pointer click.
   await clear.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest'}));
   const range=await clear.evaluate(e=>{const r=e.getBoundingClientRect();return [r.left,r.right,innerWidth];});
   assert.ok(range[0]>=0&&range[1]<=range[2]+1,JSON.stringify(range));
   await clear.click();assert.equal(await search.inputValue(),'');
   const filters=desk.getByRole('button',{name:/Ждут владельца в снимке/});
   await filters.press('Enter');await partial.waitFor();await expand.press('Enter');
   await exact.waitFor();assert.deepEqual(globalQueries,[['all','№ 890101'],['owner','']]);
   const learn=desk.getByRole('link',{name:'Открыть заявку №890201',exact:true});
   await learn.waitFor();
   const assertHistoryLayout=async (row,mode)=>{
     await row.waitFor();
     const layout=await row.evaluate(e=>{
       const title=e.querySelector('b'),detail=e.querySelector('span.note');
       const text=title.firstChild,length=text.textContent.indexOf(' ');
       const digits=document.createRange();digits.setStart(text,0);digits.setEnd(text,length<0?text.length:length);
       const h=title.getBoundingClientRect(),d=detail.getBoundingClientRect();
       return {numberLines:digits.getClientRects().length,below:d.top>=h.bottom-1,tag:e.tagName};
     });
     assert.equal(layout.numberLines,1,mode+': history order number stays on one line');
     assert.equal(layout.below,true,mode+': history address stays below its heading');
     assert.equal(layout.tag,mode==='offline'?'DIV':'A');
   };
   await assertHistoryLayout(learn,'online');
   const geometry=await learn.evaluate(e=>{
     const r=e.getBoundingClientRect(),s=e.querySelector('span').getBoundingClientRect();
     return {documentWidth:document.documentElement.scrollWidth,viewport:innerWidth,link:r.width,right:r.right,textRight:s.right};
   });
   assert.equal(geometry.documentWidth,width,JSON.stringify(geometry));
   assert.ok(geometry.textRight<=geometry.right+1&&geometry.right<=width+1,JSON.stringify(geometry));
   if(out&&[568,1440].includes(width)){await learn.evaluate(e=>e.scrollIntoView({block:'center'}));await p.screenshot({path:out+'/'+width+'-history.jpg',quality:70});}
   await live.scrollIntoViewIfNeeded();
   await ctx.setOffline(true);
   await desk.getByText(/Нет связи\. Ниже последний подтверждённый снимок/).waitFor();
   await p.waitForFunction(()=>document.querySelector('[data-refresh-status="dispatch-live"]').textContent.includes('Последний подтверждённый снимок'));
   assert.equal(await desk.locator('a[href^="#/order/"]').count(),0);
   await assertHistoryLayout(desk.locator('.dispatcher-history-row').filter({hasText:'№890201'}),'offline');
   if(out&&[320,1440].includes(width))await p.screenshot({path:out+'/'+width+'-offline.jpg',quality:70});
   const refreshed=p.waitForResponse(r=>r.url().includes('/api/admin/live/search?')&&r.status()===200);
   await ctx.setOffline(false);
   await refreshed;await exact.waitFor();await desk.getByText('По всей очереди: 1 из 1 совпадений.',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS full scope, preserved query/focus, long address, view count and verified offline/reconnect',width,height);
  }finally{await ctx.close();}
 }

 // Run after the partial-snapshot fixtures: adding three rows before that
 // regression would invalidate its deliberate 100/101 boundary.
 const stageDb=new pg.Client({connectionString:ds});await stageDb.connect();
 let fixed;
 try{
  const timeResult=await stageDb.query('select now() as checkpoint');
  fixed=timeResult.rows[0].checkpoint.toISOString();
  const staged=await stageDb.query(`insert into orders(number,client_id,created_by,service,status,address,description,created_at,en_route_at)
    select 890300+g,id,id,'electric','en_route','Учебный расчёт выезда','Проверка времени этапа',$2::timestamptz-interval '2 hours',
           case when g=1 then $2::timestamptz-interval '21 minutes 10 seconds' end
    from users cross join generate_series(1,3) g where phone=$1 returning number`,[SANDBOX_USER_PHONE.owner,fixed]);
  assert.equal(staged.rowCount,3);
  await stageDb.query(`insert into order_events(order_id,type,created_at)
    select id,'depart',$1::timestamptz-case number when 890301 then interval '55 minutes' else interval '37 minutes 10 seconds' end
    from orders where number in (890301,890302)`,[fixed]);
  await stageDb.query(`insert into order_events(order_id,type,created_at)
    select id,'note',$1::timestamptz-g*interval '3 seconds' from orders cross join generate_series(1,6) g
    where number between 890301 and 890303`,[fixed]);
 }finally{await stageDb.end();}
 const stagedRows=await getSearch('all','Учебный расчёт выезда');
 const stageTimes=stagedRows.sort((x,y)=>x.number-y.number).map(x=>{
  assert.ok(x.events.length===5&&x.events.every(e=>e.type==='note'));
  return [x.number,x.en_route_at,x.depart_event_at];
 });
 const before=(minutes,seconds=0)=>new Date(Date.parse(fixed)-(minutes*60+seconds)*1000).toISOString();
 assert.deepEqual(stageTimes,[[890301,before(21,10),before(55)],[890302,null,before(37,10)],[890303,null,null]]);
 assert.deepEqual(await getSearch('alerts','Учебный расчёт выезда'),[]);
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await ctx.newPage();p.setDefaultTimeout(11000);const errors=[],writes=[];
  try{
   await p.clock.setFixedTime(new Date(fixed));
   p.on('pageerror',err=>errors.push(String(err)));
   await ctx.addInitScript(t=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.token',t);},token);
   await ctx.route('**/*',r=>{
    const q=r.request(),u=new URL(q.url());if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.continue();
    if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
    return r.continue();
   });
   await p.goto(base+'/#/admin/section/dispatch');
   const desk=p.locator('.dispatcher-desk');
   await desk.getByRole('heading',{name:'Диспетчерская',exact:true}).waitFor();
   await desk.getByRole('searchbox',{name:'Поиск заявки'}).fill('Учебный расчёт выезда');
   const lookup=desk.getByRole('button',{name:'Искать по всем активным заявкам',exact:true});
   await lookup.press('Enter');
   // The inner locator starts at each row, not at an ancestor desk.
   const row=n=>desk.getByRole('row').filter({has:p.getByRole('link',{name:'Открыть заявку №'+n,exact:true})});
   await row(890301).getByText('Текущий этап: 21 мин',{exact:true}).waitFor();
   await row(890302).getByText('Текущий этап: 37 мин',{exact:true}).waitFor();
   await row(890303).getByText('Время этапа не подтверждено',{exact:true}).waitFor();
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS verified departure age, historical event and unknown time',width,height);
  }finally{await ctx.close();}
 }
}finally{await b.close();}
