// Read-only browser regression using local test identities and controlled GETs.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.BASE_URL,sec=process.env.SANDBOX_SHARED_SECRET;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const before=process.env.QA_VISUAL_BASELINE==='1',out=process.env.QA_LOG??'/tmp/dispatch-admin-moderation';
await mkdir(out,{recursive:true});
const auth={};
for(const role of ['admin','moderator']){
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,sec)})});
 assert.equal(r.status,200);
 const {token}=await r.json();auth[role]=token;
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const o=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
 if(o?.id)assert.ok((await fetch(base+'/api/offers/'+o.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const rooms={dispatch:'/#/admin/section/dispatch',adminmenu:'/#/admin/section/diagnostics',moderation:'/#/moderation/cases'};
const iso='2026-12-10T12:00:00.000Z',id=i=>'a613e000-5d26-4b46-b5aa-'+String(i).padStart(12,'0');
const records=[
 {number:6301,is_sos:true,status:'searching',address:'Учебная Невская улица'},
 {number:6302,is_sos:false,status:'awaiting_owner',address:'Учебная Парковая улица'},
 {number:6303,is_sos:false,status:'en_route',address:'Учебная Морская улица'},
].map((v,i)=>({...v,id:id(i+1),client_name:'Учебный клиент '+i,service:'master',created_at:new Date(Date.now()-600000).toISOString(),events:[],active_total:3}));
const active=loc=>loc.evaluate(e=>e===document.activeElement);
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(Object.keys(rooms).map(async group=>{
 const role=group==='moderation'?'moderator':'admin';
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',timezoneId:width===390?'Asia/Yekaterinburg':'Europe/Moscow',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(10000);
 try{
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await c.addInitScript(({t,role})=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);},{t:auth[role],role});
  let failed=false;
  await c.route('**/*',rr=>{
   const q=rr.request(),u=new URL(q.url());
   if(u.origin!==base||q.method()!=='GET')return rr.abort();
   if(u.pathname==='/api/admin/live')return rr.fulfill(failed?{status:503,json:{error:'Учебный 503'}}:{json:records});
   if(u.pathname==='/api/admin/demand')return rr.fulfill({json:{incidents:[],unresolvedNoPerformer:{total:0,items:[]}}});
   if(u.pathname==='/api/mod/cases'&&group==='moderation')return rr.fulfill({json:{counts:{},items:[{id:id(9),number:6401,title:'Учебное дело',createdAt:iso,openedBy:'Учебный клиент',priority:'normal',kindName:'Спор',decidedAt:iso,decisionName:'Учебное решение'}]}});
   return rr.continue();
  });
  await p.goto(base+rooms[group]);
  if(group==='dispatch'){
   const panel=p.locator('.dispatcher-desk');
   const search=panel.getByRole('searchbox'),rows=panel.getByRole('link',{name:/Открыть заявку №630/});
   await rows.first().waitFor();assert.match(await rows.first().getAttribute('aria-label'),/6301$/);
   const size=await search.evaluate(e=>[e.getBoundingClientRect().width,e.closest('.dispatcher-tools').getBoundingClientRect().width,
     (e.closest('.dispatcher-search-controls')??e).getBoundingClientRect().width]);
   if(!before&&width<900){
    assert.ok(size[2]>=size[1]-2,size.join('/'));
    assert.ok(size[0]>=size[2]/2,'search input must remain the wider control');
   }
   if(before&&[390,568].includes(width))assert.ok(size[0]<size[1]/3,size.join('/'));
   await search.fill('несуществующая улица');
   await panel.getByText('По выбранному фильтру заявок нет.',{exact:true}).waitFor();
   assert.equal(await rows.count(),0);
   if(!before){
    assert.ok(await panel.getByText(/Получено 3 из 3 активных заявок/).isVisible());
    assert.ok(await panel.getByText('По фильтру: 0 из 3 полученных.').isVisible());
   }else assert.ok(await panel.getByText(/Показано 3 из 3 активных заявок/).isVisible());
   await search.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   await p.screenshot({path:out+'/dispatch-'+width+'.png'});
   await search.fill('6302');await rows.first().waitFor();assert.equal(await rows.count(),1);
   if(!before)assert.ok(await panel.getByText('По фильтру: 1 из 3 полученных.').isVisible());
   await search.fill('');
   const summary=p.getByText('Настройки распределения и торгов',{exact:true});
   const details=summary.locator('..');
   assert.equal(await details.getAttribute('open'),null);
   const open=before?panel.getByRole('link',{name:'Распределение вызовов',exact:true}):panel.getByRole('button',{name:'Настройки распределения',exact:true});
   await open.press('Enter');
   assert.equal((await details.getAttribute('open'))!==null,!before);
   assert.equal(await active(summary),!before);
   assert.equal(new URL(p.url()).hash,'#/admin/section/dispatch');
   failed=true;await panel.getByRole('button',{name:'Обновить данные',exact:true}).press('Enter');
   const retry=panel.getByRole('button',{name:'Повторить запросы к серверу'});await retry.waitFor();
   assert.ok(await panel.getByText('Актуальный снимок недоступен',{exact:true}).isVisible());
   assert.equal(await rows.count(),0);
   failed=false;await retry.press('Enter');await rows.first().waitFor();
  }else if(group==='adminmenu'){
   const toggle=p.locator('button.admin-nav-toggle'),input=p.getByRole('searchbox',{name:'Поиск раздела администрации'});
   if(width<900)await toggle.press('Enter');
   await input.fill('распредел');
   const nav=p.getByRole('navigation',{name:'Разделы администрации'}),item=nav.getByRole('button',{name:'Распределение',exact:true});
   assert.equal(await nav.locator('button:visible').count(),1);
   await item.press('Enter');await p.waitForURL('**/#/admin/section/dispatch');
   await p.getByRole('heading',{name:'Диспетчерская',exact:true}).waitFor();
   await p.goBack();await p.waitForURL('**/#/admin/section/diagnostics');
   await input.waitFor();assert.equal(await input.inputValue(),'распредел');
   await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Поиск раздела администрации');
   if(width<900){await item.focus();await item.press('Escape');assert.equal(await toggle.getAttribute('aria-expanded'),before?'true':'false');assert.equal(await active(toggle),!before);}
   await p.screenshot({path:out+'/adminmenu-'+width+'.png'});
  }else{
   const log=p.getByRole('button',{name:'Журнал решений',exact:true}).first();
   await log.press('Enter');
   const row=p.getByRole('link').filter({hasText:'№6401 · Учебное дело'}).first();
   await row.waitFor();
   if(!before){const time=row.locator('time');assert.match(await time.innerText(),/15:00 МСК/);assert.equal(await time.getAttribute('datetime'),iso);}
   else assert.match(await row.innerText(),width===390?/17:00/:/15:00/);
   await row.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   await p.screenshot({path:out+'/moderation-'+width+'.png'});
  }
  assert.deepEqual(errors,[]);
  console.log('PASS',group,width,height,before?'before':'regression');
 }finally{await c.close();}
}));}finally{await browser.close();}
