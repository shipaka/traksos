// Ordinary authenticated UI with mock database responses and no mutations.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
const health=await fetch(base+'/api/health').then(r=>r.json());
assert.ok(health.sandbox&&health.db);
const auth=async role=>{
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(r.status,200);const {token}=await r.json(),headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
 if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{headers,method:'POST',body:'{}'})).ok);
 return token;
};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const ids=Array.from({length:3},(_,i)=>'ba930000-0000-4000-8000-00000000000'+(i+1));
const t0=Date.parse('2026-12-10T12:00:00Z');
const rgb=s=>s.match(/\d+(?:\.\d+)?/g)?.slice(0,3).map(Number)??[];
const luminance=p=>p.map(v=>v/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
 .reduce((sum,x,i)=>sum+x*[.2126,.7152,.0722][i],0);
async function checkReadable(page, control, label, checkRing=true){
 await control.evaluate(e=>e.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'}));
 const box=await control.boundingBox();
 assert.ok(box,label+' must be in view');
 const sample=async(state)=>{
  const style=await control.evaluate(e=>{
   const s=getComputedStyle(e);
   return {fg:s.color,bg:s.backgroundColor,image:s.backgroundImage,hover:e.matches(':hover'),
    focus:e.matches(':focus-visible'),outline:s.outlineStyle,outlineWidth:parseFloat(s.outlineWidth)};
  });
  assert.equal(style.image,'none',label+' '+state+' must have one measurable background');
  assert.match(style.bg,/^rgb\(/,label+' '+state+' background must be opaque');
  const levels=[luminance(rgb(style.fg)),luminance(rgb(style.bg))].sort((a,b)=>a-b);
  const contrast=(levels[1]+.05)/(levels[0]+.05);
  assert.ok(contrast>=4.5,label+' '+state+' contrast '+contrast.toFixed(2));
  if(state==='hover')assert.equal(style.hover,true,label+' must receive pointer');
  if(state==='focus')assert.ok(style.focus&&(!checkRing||(style.outline!=='none'&&style.outlineWidth>=2)),label+' keyboard focus');
  console.log('PASS office contrast',label,state,contrast.toFixed(2));
 };
 await page.mouse.move(1,1);await control.evaluate(e=>e.blur());await page.waitForTimeout(200);
 await sample('normal');
 await page.mouse.move(box.x+box.width/2,box.y+box.height/2);
 await page.waitForTimeout(200);await sample('hover');
 await page.mouse.move(1,1);await page.keyboard.press('Tab');await control.focus();
 await page.waitForTimeout(200);await sample('focus');
 await control.evaluate(e=>e.blur());
}

try{
 for(const [role,width,height,tz] of [['moderator',390,844,'Europe/Moscow'],['moderator',390,844,'Asia/Yekaterinburg'],['moderator',1440,900,'Europe/Moscow'],['moderator',1440,900,'Asia/Yekaterinburg'],['admin',320,568,'Europe/Moscow'],['admin',390,844,'Europe/Moscow'],['admin',568,320,'Europe/Moscow'],['admin',899,700,'Europe/Moscow'],['admin',900,700,'Europe/Moscow'],['admin',962,768,'Europe/Moscow'],['admin',1024,768,'Europe/Moscow'],['admin',1440,900,'Europe/Moscow'],['admin',1920,1080,'Europe/Moscow']]){
  const token=await auth(role);
  const c=await b.newContext({viewport:{width,height},timezoneId:tz,locale:'ru-RU',serviceWorkers:'block',reducedMotion:width===1440?'no-preference':'reduce',...(width<=568?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  await c.addInitScript(({token,role})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.cookie','1');},{token,role});
  await c.routeWebSocket('**/ws?*',()=>{});
  let failFullSearch=false;
  const activeTotal=role==='admin'&&width===390?5:3;
  await c.route('**/*',r=>{
   const q=r.request(),u=new URL(q.url());
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET')return r.abort();
   if(u.pathname==='/api/admin/live')return r.fulfill({json:ids.map((id,i)=>({id,number:6301+i,is_sos:!i,status:['searching','awaiting_owner','en_route'][i],address:'Учебная улица',client_name:'Учебный клиент',service:'master',created_at:new Date(t0-600000).toISOString(),events:[],active_total:activeTotal}))});
   if(u.pathname==='/api/admin/live/search')return failFullSearch?r.fulfill({status:503,json:{error:'Временная недоступность'}}):r.fulfill({json:[{id:ids[1],number:6302,status:'awaiting_owner',is_sos:false,address:'Учебная улица',client_name:'Учебный клиент',service:'master',created_at:new Date(t0-600000).toISOString(),events:[],active_total:1}]});
   if(u.pathname==='/api/admin/demand')return r.fulfill({json:{incidents:[],unresolvedNoPerformer:{total:0,items:[]}}});
   if(u.pathname==='/api/mod/cases')return r.fulfill({json:{counts:{},items:[{id:ids[0],number:6401,title:'Учебное дело',createdAt:new Date(t0-3600000).toISOString(),openedBy:'Учебный клиент',priority:2,kindName:'Спор',decidedAt:new Date(t0-1800000).toISOString(),decisionName:'Учебное решение'}]}});
   return r.continue();
  });
  const page=await c.newPage();page.setDefaultTimeout(9000);if(role==='moderator')await page.clock.setFixedTime(t0);
  await page.goto(base+(role==='moderator'?'/#/moderation/cases':'/#/admin/section/dispatch'));
  if(role==='moderator'){
    const journal=page.getByRole('button',{name:'Журнал решений',exact:true}).first();
    await journal.click();
    const snap=page.locator('[data-refresh-status="moderator-queue"]').filter({hasText:'Подтверждённый снимок'}), row=page.getByRole('link').filter({hasText:'№6401 · Учебное дело'}).first();
    await snap.waitFor();await row.waitFor();await snap.evaluate(e=>e.scrollIntoView({block:'center'}));
    assert.match(await snap.innerText(),/10 дек., 15:00 МСК/);
    assert.match(await row.locator('time').innerText(),/14:30 МСК/);
    assert.equal(await snap.locator('time').getAttribute('datetime'),new Date(t0).toISOString());
    assert.equal(await journal.getAttribute('aria-pressed'),'true');
    if(tz==='Europe/Moscow')await checkReadable(page,journal,'journal '+width,width>=900);

  }else{
   const panel=page.locator('.dispatcher-desk'), row=panel.locator('tbody tr').first();
   const link=row.getByRole('link',{name:'Открыть заявку №6301',exact:true});
   const table=panel.locator('.dispatcher-table-scroll');
   await link.waitFor();
   const visible=el=>el.evaluate(async e=>{
     e.scrollIntoView({block:'center',inline:'nearest'});
     await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
     const b=e.getBoundingClientRect();
     return [.12,.5,.88].every(f=>e.contains(document.elementFromPoint(b.left+b.width*f,b.top+b.height/2)));
   });
   const checkRow=async()=>{
     // ResizeObserver can deliver the first queue measurement after the link
     // has entered the DOM on a slower runner. Wait for the measured layout
     // mode, not for the action to happen to fit on a lucky animation frame.
     await page.waitForFunction(()=>{
       const t=document.querySelector('.dispatcher-table-scroll');
       const wrap=t?.closest('.dispatcher-table-wrap');
       const width=t?.getBoundingClientRect().width??0;
       return width>0&&wrap?.hasAttribute('data-compact')===(width<872);
     });
     await table.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>{
       // Do not give the app credit for side-scrolling when testing the action.
       e.scrollLeft=0;resolve();
     }))));
     const geometry=await row.evaluate(e=>{
       const box=e.closest('.dispatcher-table-scroll').getBoundingClientRect();
       const items=[e.querySelector('a'),e.children[3].querySelector('.pill')].map(x=>{
         const r=x.getBoundingClientRect();return [r.left,r.right];
       });
       return {table:[box.left,box.right],items,compact:e.closest('.dispatcher-table-wrap').hasAttribute('data-compact')};
     });
     const [left,right]=geometry.table;
     assert.ok(geometry.items.every(([a,b])=>a>=left-1&&b<=right+1),
       'queue must show status and the entire action without horizontal scroll at '+width+': '+JSON.stringify(geometry));
     assert.ok(await visible(link),'action must receive pointer across its width at '+width);
   };
   const search=panel.getByRole('searchbox',{name:'Поиск заявки'});
   const allReceived=panel.getByRole('button',{name:'Все полученные 3',exact:true});
   const summary=panel.getByText(`Получено 3 из ${activeTotal} активных заявок.`,{exact:false});
   const count=async count=>{
     await panel.getByText(`По фильтру: ${count} из 3 полученных.`,{exact:true}).waitFor();
     assert.equal(await panel.locator('tbody tr').count(),count);
     assert.ok(await allReceived.isVisible(),'snapshot total remains labeled as received');
     assert.ok(await summary.isVisible(),'filtered count must not hide the source total');
   };
   await search.fill('несуществующая улица');
   await count(0);
   await search.fill('6302');
   await count(1);
   if(activeTotal===5){
     const result=panel.getByText('По всей очереди: 1 из 1 совпадений.',{exact:true});
     await panel.getByRole('button',{name:'Искать по всем активным заявкам'}).click();
     await result.waitFor();
     failFullSearch=true;
     await panel.getByRole('button',{name:'Обновить данные'}).click();
     await panel.getByText('Результат поиска по всей очереди недоступен.',{exact:true}).waitFor();
     assert.equal(await result.count(),0,'do not advertise a stale successful count after a failed request');
     assert.equal(await panel.locator('tbody tr').count(),0);
     failFullSearch=false;
     await panel.getByRole('button',{name:'Повторить поиск по всей очереди'}).click();
     await result.waitFor();
     await panel.getByRole('button',{name:'Вернуться к текущему снимку'}).click();
   }
   await search.fill('');
   await panel.locator('tbody tr').nth(2).waitFor();
   assert.equal(await panel.getByText(/По фильтру:/).count(),0);
   assert.ok(await summary.isVisible());
   console.log('PASS dispatcher received and filtered counts',width,height);
   await checkRow();
   assert.equal(await link.getAttribute('href'),'#/order/'+ids[0]);
   if([320,390,568,900,1440].includes(width))await checkReadable(page,link,'dispatch '+width);
   if(width===1920){
     await link.focus();await page.setViewportSize({width:1024,height:768});
     await panel.locator('.dispatcher-table-wrap[data-compact]').waitFor();
     assert.ok(await link.evaluate(e=>e===document.activeElement),'resizing must not replace the focused link');
     await checkRow();
   }
   const all=panel.locator('.dispatcher-bottom').getByRole('link',{name:'Разобрать все',exact:true});
   assert.equal(await all.getAttribute('href'),'#/admin/section/demand');
   assert.ok(await visible(all),'adjacent card must not intercept the review link at '+width);
  }
  if(process.env.QA_CAPTURE_DIR&&([390,1024,1440,1920].includes(width))){
    const postfix=role==='moderator'?tz.split('/')[1]:'dispatch';
    await page.screenshot({path:process.env.QA_CAPTURE_DIR+'/'+width+'-'+postfix+'.jpg',type:'jpeg',quality:65});
  }
  console.log('PASS office action and snapshot',role,width,height,tz);
  await c.close();
 }
}finally{await b.close();}
