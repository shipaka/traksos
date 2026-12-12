import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.PUBLIC_URL; assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/); assert.equal(process.env.SANDBOX_INSTANCE,'true');
const db=new URL(process.env.DATABASE_URL);assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/traksos_workdesk_sandbox');
const health=await fetch(base+'/api/health').then(r=>r.json()); assert.equal(health.sandbox,true);
async function get(path,token){const r=await fetch(base+path,{headers:{authorization:'Bearer '+token}});assert.ok(r.ok,path+' '+r.status);return r.json()}
async function auth(role){const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});assert.ok(r.ok);const {token}=await r.json();for(const a of ['client','privacy']){const doc=await get('/api/offers/current/'+a,token);if(doc?.id)assert.ok((await fetch(base+'/api/offers/'+doc.id+'/accept',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}'})).ok)}return token}
const owner=await auth('owner'), driver=await auth('driver');
const bf=await get('/api/fleet',owner), car=bf.cars[0];assert.ok(car?.id);
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM});
const sizes=[[320,568],[390,844],[568,320],[1440,900]];
async function pageFor(token,width,height){const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});p.setDefaultTimeout(7500); await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);return p}
const focus=p=>p.evaluate(()=>[document.activeElement?.tagName,document.activeElement?.textContent?.trim().slice(0,100),document.activeElement?.getAttribute('href')]);
const shot=(p,n,w)=>process.env.QA_LOG ? p.screenshot({path:process.env.QA_LOG+'/'+n+'-'+w+'.png',animations:'disabled'}) : Promise.resolve();
try{
for(const [w,h] of sizes){
 const p=await pageFor(owner,w,h);
 let fails=1, requests=[], fleetSettings={...bf.settings,mode:'limit',perOrder:200000};
 await p.route('**/api/**',async r=>{
  const u=new URL(r.request().url());if(r.request().method()!=='GET')return r.abort();
  if(u.pathname==='/api/fleet')return r.fulfill({json:{...bf,settings:fleetSettings,cars:[car],pending:[]}});
  if(u.pathname==='/api/vehicles/'+car.id+'/history'){
    const n=Number(u.searchParams.get('page'));requests.push(n);
    if(n===2&&fails-- >0)return r.fulfill({status:503,json:{error:'Временная ошибка чтения'}});
    return r.fulfill({json:{page:n,nextPage:n===1?2:null,items:[{id:'a8210000-0000-4000-8000-00000000000'+n,kind:'order',service:'consult',status:'completed',created_at:'2026-12-06T09:00:00Z',description:'Учебный ремонт, страница '+n}]}});
  }
  return r.continue();
 });
 await p.goto(base+'/#/fleet');
 await p.getByRole('button',{name:'Характеристики, ремонты, запчасти'}).click();
 const history=p.getByRole('button',{name:'История ремонтов',exact:true});await history.press('Enter');
 await p.getByText('Учебный ремонт, страница 1',{exact:true}).waitFor();
 await p.getByRole('button',{name:'Далее',exact:true}).press('Enter');
 const retry=p.getByRole('button',{name:'Повторить загрузку истории ремонтов'});
 await retry.waitFor();
 await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Повторить загрузку истории ремонтов');
 const reason=p.getByText('Не удалось загрузить историю ремонтов.',{exact:true});
 const layout=await reason.evaluate(el=>{
  const r=el.getBoundingClientRect();
  return {top:r.top,bottom:r.bottom};
 });
 assert.ok(layout.top>=(w<900?70:0)&&layout.bottom<h,JSON.stringify(layout));
 await shot(p,'fleet-failed',w);
 await retry.press('Enter');await p.getByText('Учебный ремонт, страница 2',{exact:true}).waitFor();
 await p.waitForTimeout(150); const after=await focus(p);await shot(p,'fleet-restored',w);
 assert.deepEqual(requests,[1,2,2]);assert.equal(after[1],'Страница 2');
 assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 console.log('PASS fleet history failure and recovery',w,h);
 // QA24H-36-06: discard an explicitly conflicting draft, no mutation.
 const settings=p.locator('details').filter({has:p.locator('summary').filter({hasText:'Оплата и разрешения водителей'})});
 await settings.locator('summary').click();
 const perOrder=settings.getByPlaceholder('без лимита').first();
 await perOrder.fill('2500');
 fleetSettings={...fleetSettings,perOrder:500000};
 await p.locator('summary').filter({hasText:'Документы и ЭДО'}).click();
 await p.getByRole('button',{name:'Проверить настройку PDF'}).click();
 const discard=settings.getByRole('button',{name:'Использовать настройки сервера'});
 await discard.waitFor();
 p.once('dialog',d=>d.accept());
 await discard.press('Enter');
 await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Показаны текущие настройки сервера.');
 assert.equal(await settings.evaluate(el=>el.open),true);
 assert.equal(await perOrder.inputValue(),'5000');
 assert.equal(await discard.count(),0);
 console.log('PASS fleet settings conflict disclosure and focus',w,h);
 await p.close();
 const q=await pageFor(driver,w,h);
 let run=0, finishRead;
 await q.route('**/api/**',async r=>{
   const u=new URL(r.request().url()); if(r.request().method()!=='GET')return r.abort();
   if(u.pathname==='/api/my-performers'){
     const n=++run;
     if(n===4)await new Promise(resolve=>{finishRead=resolve});
     return n===1||n===3?r.fulfill({status:503,json:{error:'Временная ошибка чтения'}}):r.fulfill({json:[]});
   }
   return r.continue();
 });
 await q.goto(base+'/#/orders/masters');
 const b=q.getByRole('button',{name:'Повторить загрузку мастеров'});
 await b.waitFor();await shot(q,'masters-failed',w);await b.press('Enter');
 await q.getByText(/Здесь появятся мастера и эвакуаторщики/).waitFor();
 await q.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Знакомые исполнители');
 await shot(q,'masters-restored',w);
 assert.equal(await q.getByRole('tab',{name:'Мои мастера'}).getAttribute('aria-selected'),'true');
 assert.ok(await q.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
 // During a different manual retry, the user tabs elsewhere; success must not steal it.
 await q.reload();
 await b.waitFor();
 await b.press('Enter');
 await q.waitForFunction(()=>document.activeElement?.tagName==='BODY');
 const tab=q.getByRole('tab',{name:'Мои мастера'});
 await tab.focus();
 for(let i=0;i<30&&!finishRead;i++)await new Promise(resolve=>setTimeout(resolve,30));
 assert.equal(typeof finishRead,'function');
 finishRead();
 await q.getByText(/Здесь появятся мастера и эвакуаторщики/).waitFor();
 assert.equal((await focus(q))[1],'Мои мастера');
 console.log('PASS known performer retry and no focus theft',w,h);
 await q.close()
}
}finally{await browser.close()}

// QA24H-78-01: an accepted 44-character unbroken display name on both tabs.
const cardBrowser=await chromium.launch({executablePath:process.env.QA_CHROMIUM});
const longName='Александров'.repeat(4);
const people=[
 {id:'c7710000-0000-4000-8000-000000000001',name:longName,kind:'master',jobs:3,last_service:'diag',rating:4.9,line_status:'on_job'},
 {id:'c7710000-0000-4000-8000-000000000002',name:longName,kind:'tow',jobs:1,last_service:'tow',line_status:'online',pref:'hide'}
];
try{await Promise.all([['owner',owner],['driver',driver]].flatMap(([role,token])=>sizes.map(async([w,h])=>{
 const c=await cardBrowser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  await c.addInitScript(tok=>{localStorage.setItem('traksos.token',tok);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);
  await c.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==base||r.request().method()!=='GET')return r.abort();
   return u.pathname==='/api/my-performers'?r.fulfill({json:people}):r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);
  for(const tab of ['masters','blacklist']){
   await p.goto(base+'/#/orders/'+tab);
   const name=p.getByText(longName,{exact:true});await name.waitFor();
   await name.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   await shot(p,role+'-'+tab+'-name',w);
   const fit=await name.evaluate(e=>{
    const row=e.closest('.between'),badge=row.querySelector('.pill'),bounds=row.getBoundingClientRect(),pill=badge.getBoundingClientRect();
    const range=document.createRange();range.selectNodeContents(e);
    const text=Array.from(range.getClientRects());
    return text.length>0&&text.every(r=>r.left>=bounds.left-1&&r.right<=pill.left+1)&&
      pill.right<=bounds.right+1&&badge.scrollWidth<=badge.clientWidth+1&&
      document.documentElement.scrollWidth<=innerWidth+1;
   });
   assert.ok(fit,role+' '+tab+' '+w+'x'+h+' name or status outside its own column');
   const action=p.getByRole('button',{name:tab==='masters'?/Пригласить снова/: 'Убрать из чёрного списка'});
   await action.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   assert.ok(await action.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>=32&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}));
   if(tab==='masters'){
    const measure=()=>action.evaluate(e=>{
      const s=getComputedStyle(e),c=document.createElement('canvas').getContext('2d');
      const luminance=color=>{c.fillStyle=color;c.fillRect(0,0,1,1);return [...c.getImageData(0,0,1,1).data].slice(0,3)
       .map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
       .reduce((all,x,i)=>all+x*[.2126,.7152,.0722][i],0);};
      const fg=luminance(s.color),stops=s.backgroundImage.match(/(?:rgba?|color)\([^)]+\)/g)??[];
      return stops.map(bg=>{const l=luminance(bg);return (Math.max(fg,l)+.05)/(Math.min(fg,l)+.05);});
    });
    const good=(values,n)=>assert.ok(values.length===2&&values.every(v=>v>=4.5),JSON.stringify({role,w,n,values}));
    const contrast=await measure();good(contrast,'rest');await action.hover();const hovered=await measure();good(hovered,'hover');
    await p.mouse.move(0,0);await p.keyboard.press('Tab');await action.focus();const focused=await measure();good(focused,'keyboard');
    const ring=await action.evaluate(e=>{const s=getComputedStyle(e);return [e.matches(':focus-visible'),s.outlineStyle,s.outlineWidth];});
    assert.deepEqual(ring,[true,'solid','2px']);
    await action.press('Enter');
    await p.waitForFunction(id=>location.hash==='#/new/diag?preferred='+encodeURIComponent(id),people[0].id);
    console.log('PASS repeat-invite contrast/routing',role,w,h,Math.min(...contrast,...hovered,...focused).toFixed(2));
   }
   console.log('PASS known performer name and status',role,tab,w,h);
  }
 }finally{await c.close();}
})));}finally{await cardBrowser.close();}
