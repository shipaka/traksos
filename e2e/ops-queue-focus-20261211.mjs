// Desktop/mobile read-only regression against isolated synthetic accounts.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const output=process.env.QA_CAPTURE_DIR;if(output)await mkdir(output,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='a613e000-5d26-4b46-b5aa-000000000001';
try{for(const role of ['admin','moderator']){
 const dispatch=role==='admin',kind=dispatch?'dispatch-live':'moderator-queue';
 const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(auth.status,200);const {token}=await auth.json();
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
 if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const sockets=[],writes=[],errors=[];
  let hold=null,change='same',demandFail=false,liveReads=0,demandReads=0;
  await c.addInitScript(({token,role})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);},{token,role});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==base)return r.abort();
    if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET'){writes.push(req.method()+' '+u.pathname);return r.abort();}
    if(dispatch&&u.pathname==='/api/admin/demand'){
      demandReads++;return r.fulfill(demandFail?{status:503,json:{message:'Учебный временный отказ истории'}}:
       {json:{incidents:[],unresolvedNoPerformer:{total:0,items:[]}}});
    }
    const log=!dispatch&&u.pathname==='/api/mod/cases'&&u.searchParams.get('status')==='resolved';
    if(!(dispatch&&u.pathname==='/api/admin/live')&&!log)return r.continue();
    if(dispatch)liveReads++;
    if(hold){const current=hold;hold=null;await new Promise(r=>current.resume=r);}
    if(change==='failed')return r.fulfill({status:503,json:{message:'Учебный временный отказ очереди'}});
    const rows=change==='removed'?[]:dispatch
      ?[{id,number:6301,is_sos:true,status:'searching',address:'Учебная улица',service:'electric',
         client_name:'Учебный клиент',created_at:'2026-12-10T12:00:00Z',events:[],active_total:1}]
      :[{id,number:6401,title:'Учебное дело',createdAt:'2026-12-10T12:00:00Z',openedBy:'Александров'.repeat(4),kindName:'Спор',decidedAt:'2026-12-10T12:00:00Z',decisionName:'Учебное решение'}];
    return r.fulfill({json:dispatch?rows:{counts:{},items:rows}});
  });
  const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  if(dispatch)await p.clock.install();
  const until=async f=>{for(let i=0;i<190&&!f();i++)await new Promise(r=>setTimeout(r,50));assert.ok(f(),role+' '+width);};
  const focused=locator=>locator.evaluate(e=>document.activeElement===e);
  const links=p.locator('[data-refresh-row="'+kind+'"]');
  const status=p.locator('[data-refresh-status="'+kind+'"]');
  const retry=p.locator('[data-refresh-retry="'+kind+'"]');
  const frame=async label=>{if(output)await p.screenshot({path:output+'/'+role+'-'+width+'-'+label+'.png'});};
  const refresh=async()=>{
    const checkpoint={resume:null};const socketsBefore=sockets.length;
    hold=checkpoint;
    if(dispatch)await p.clock.fastForward(30_001);
    else await sockets.at(-1).close({code:1011,reason:'synthetic reconnect'});
    await until(()=>typeof checkpoint.resume==='function'&&(dispatch||sockets.length>socketsBefore));
    await links.waitFor({state:'hidden'});
    return checkpoint.resume;
  };
  try{
   await p.goto(base+(dispatch?'/#/admin/section/dispatch':'/#/moderation/cases'));
   const selected=p.getByRole('button',{name:dispatch?'Обновить данные':'Журнал решений',exact:true}).first();
   if(!dispatch)await selected.press('Enter');
   await links.waitFor();await until(()=>sockets.length>0);
   if(!dispatch){
     await selected.focus();
     for(let i=0;i<18&&!(await focused(links));i++)await p.keyboard.press('Tab');
     assert.ok(await focused(links),'Tab reaches the case');
     assert.ok(await links.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
       const r=e.getBoundingClientRect(),badge=e.querySelector('.pill').getBoundingClientRect();
       const targetVisible=[.15,.5,.85].every(f=>e.contains(document.elementFromPoint(r.left+r.width*.5,r.top+r.height*f)));
       resolve(badge.right<=r.right&&badge.left>=r.left&&e.scrollWidth<=e.clientWidth+1&&targetVisible);
     })))),'long name does not clip case type or conceal keyboard focus under the menu');
     assert.equal(await links.locator('.pill').innerText(),'Спор');
     await frame('long-name');
   }else await links.focus();
   let done=await refresh();
   assert.ok(await focused(status),'while rows are absent, maintain a local focus target');
   await frame('pending');done();await links.waitFor();
   assert.ok(await focused(links),'same row must regain focus');
   await frame('restored');

   done=await refresh();
   const target=dispatch?p.locator('.dispatcher-desk').getByRole('searchbox'):selected;
   await target.focus();done();await links.waitFor();
   assert.ok(await focused(target),'must not steal focus after the person moves it');

   await links.focus();done=await refresh();change='failed';done();
   await retry.waitFor();assert.ok(await focused(retry));
   assert.equal(await links.count(),0);await frame('error');
   change='same';await retry.press('Enter');await links.waitFor();
   assert.ok(await focused(status),'manual retry should not leave focus on BODY');

   await links.focus();done=await refresh();change='removed';done();
   await status.filter({hasText:dispatch?/Активные заявки:/:/Подтверждённый снимок:/}).waitFor();
   assert.ok(await focused(status),'missing row must leave focus in the queue');
   if(dispatch){
     change='same';demandFail=true;await selected.press('Enter');
     const banner=p.getByRole('button',{name:'Повторить запросы к серверу'});
     await banner.waitFor();await links.waitFor();
     const before=[liveReads,demandReads];demandFail=false;
     await banner.press('Enter');await banner.waitFor({state:'hidden'});
     await until(()=>demandReads===before[1]+1);
     assert.equal(liveReads,before[0],'healthy active queue must not be reread when retrying history');
     assert.equal(await links.count(),1);
     const desk=p.locator('.dispatcher-desk'), search=desk.getByRole('searchbox',{name:'Поиск заявки'});
     const clear=desk.getByRole('button',{name:'Сбросить поиск',exact:true});
     const sos=desk.getByRole('button',{name:/^SOS/});
     assert.ok(await clear.isDisabled());
     await sos.click();
     const calls=[liveReads,demandReads];
     for(const mode of ['keyboard','pointer']){
       await search.fill('несуществующая улица');
       await desk.getByText('По выбранному фильтру заявок нет.',{exact:true}).waitFor();
       assert.ok(await clear.isEnabled());
       assert.ok((await clear.boundingBox()).height>=44);
       const colors=await clear.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor];});
       const luminance=css=>css.match(/\d+/g).slice(0,3).map(v=>Number(v)/255)
         .map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
         .reduce((acc,v,i)=>acc+v*[.2126,.7152,.0722][i],0);
       assert.ok((luminance(colors[0])+.05)/(luminance(colors[1])+.05)>=4.5);
       await clear.evaluate(e=>e.scrollIntoView({block:'center'}));
       await frame('search-clear-'+mode);
       if(mode==='keyboard'){
         await search.focus();await p.keyboard.press('Tab');assert.ok(await focused(clear));
         await p.keyboard.press('Enter');
       }else await clear.click();
       assert.equal(await search.inputValue(),'');
       assert.ok(await focused(search)&&await clear.isDisabled());
       await links.waitFor();assert.equal(await sos.getAttribute('aria-pressed'),'true');
     }
     assert.deepEqual([liveReads,demandReads],calls,'search reset is local');
     console.log('PASS dispatch explicit search reset',width,height);
   }
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS ops queue focus',role,width,height);
  }finally{await c.close();}
  await checkCaseRetry({role,width,height,token});
 }
}}finally{await browser.close();}

async function checkCaseRetry({role,width,height,token}){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const caseId='a613e000-5d26-4b46-b5aa-000000000033';
 const errors=[],writes=[];
 let calls=0,mode='failed',release=null;
 try{
  await c.addInitScript(({token,role})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);},{token,role});
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({status:503,json:{message:'Only explicit reload in this fixture'}});
   if(req.method()!=='GET'){writes.push(req.method()+' '+u.pathname);return r.abort();}
   if(u.pathname!=='/api/mod/cases/'+caseId)return r.continue();
   calls++;
   if(mode==='held')await new Promise(resolve=>release=resolve);
   if(mode==='failed')return r.fulfill({status:503,json:{message:'Учебный временный отказ'}});
   return r.fulfill({json:{id:caseId,number:6410,kindName:'Спор',kind:'dispute',title:'Учебное дело',
    createdAt:'2026-12-11T12:00:00Z',status:'open',priority:2,log:[],decisions:{reject:'Отклонить'}}});
  });
  const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
  const retry=p.getByRole('button',{name:'Повторить загрузку случая',exact:true});
  const heading=p.getByRole('heading',{name:'Спор №6410',exact:true});
  const back=p.getByRole('link',{name:/^← Очередь$/});
  const focus=locator=>locator.evaluate(e=>document.activeElement===e);
  const fullyVisible=locator=>locator.evaluate(e=>{
   const r=e.getBoundingClientRect();
   return r.top>=0&&r.bottom<=innerHeight&&[.25,.5,.75].every(f=>{
    const target=document.elementFromPoint(r.left+r.width*.5,r.top+r.height*f);
    return target===e||e.contains(target);
   });
  });
  const frame=async label=>{if(output)await p.screenshot({path:output+'/'+role+'-'+width+'-case-'+label+'.png'});};
  const page=base+'/#/admin/case/'+caseId;
  await p.goto(page);await retry.waitFor();await retry.focus();await retry.press('Enter');await retry.waitFor();
  assert.equal(calls,2);assert.ok(await focus(retry),'retry button retains focus on repeated failure');
  assert.ok(await fullyVisible(retry));await frame('error');
  mode='ok';await p.keyboard.press('Enter');await heading.waitFor();
  assert.equal(calls,3);assert.ok(await focus(heading),'successful retry focuses the reopened case heading');
  assert.ok(await fullyVisible(heading));await frame('success');
  await p.keyboard.press('Tab');assert.ok(await focus(p.getByRole('button',{name:'Срочно',exact:true})));

  mode='failed';await p.reload();await retry.waitFor();await retry.focus();
  mode='held';await p.keyboard.press('Enter');
  for(let i=0;i<100&&!release;i++)await new Promise(r=>setTimeout(r,30));
  assert.equal(typeof release,'function');
  await retry.waitFor({state:'hidden'});await back.focus();assert.ok(await focus(back));
  mode='ok';release();await heading.waitFor();
  assert.equal(calls,5);assert.ok(await focus(back),'never steal deliberate focus while the case is loading');
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS case retry: repeated failure, heading, next Tab, no focus steal',role,width,height);
 }finally{release?.();await c.close();}
}
