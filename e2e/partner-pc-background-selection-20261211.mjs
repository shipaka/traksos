import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id=n=>'b2000000-0000-4000-8000-'+String(n).padStart(12,'0');
// QA24H-108-01/02: explicit return to the exact case and scoped CTA paint.
async function testCaseJumpAndInspectionCta(){
 for(const role of ['insurer','inspection']){
  const inspection=role==='inspection',kind=inspection?'inspection':'insurance';
  const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
   body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(auth.status,200);
  const {token}=await auth.json(),headers={authorization:'Bearer '+token,'content-type':'application/json'};
  const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
  if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
  for(const width of [900,1024,1280,1440]){
   const c=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
   let moved=false,held=null,absent=false;const sockets=[],writes=[],errors=[];
   await c.addInitScript(({token,role})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.cookie','1');},{token,role});
   await c.routeWebSocket('**/ws?*',socket=>sockets.push(socket));
   await c.route('**/*',async r=>{
    const req=r.request(),url=new URL(req.url());
    if(url.origin!==base)return r.abort();
    if(req.method()==='POST'&&url.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET'){writes.push(url.pathname);return r.abort();}
    if(url.pathname.startsWith('/api/insurance/requests/'))return r.fulfill({json:{request:{id:id(2)},proposals:[]}});
    if(url.pathname!==(inspection?'/api/insurer/inspections/page':'/api/insurer/requests/page'))return r.continue();
    const group=url.searchParams.get('group');
    if(held&&group!=='action'){const gate=held;held=null;await new Promise(resolve=>gate.release=resolve);}
    const ids=absent||(moved&&group==='action')?[1]:[1,2];
    const items=ids.map(n=>({id:id(n),kind,number:7000+n,brand:'Scania',model:'Учебная '+n,created_at:'2026-12-10T12:00:00Z',
      status:inspection?'submitted':'sent_to_partner',insurance_stage:inspection?null:'sent_to_partner'}));
    const active=absent?1:2,working=!absent&&moved?1:0;
    return r.fulfill({json:{page:1,pageSize:30,active,history:0,action:active-working,working,completed:0,stages:{},items}});
   });
   const p=await c.newPage();p.setDefaultTimeout(10000);p.on('pageerror',e=>errors.push(e.message));
   const until=async fn=>{for(let i=0;i<150&&!fn();i++)await new Promise(resolve=>setTimeout(resolve,40));assert.ok(fn(),'fixture async state');};
   try{
    await p.goto(base+(inspection?'/#/inspections':'/#/insurance'));
    const rows=p.locator('button[aria-controls="partner-pc-selected-case"]');
    const exact=p.getByRole('heading',{name:'№7002',exact:true});
    const pane=p.locator('#partner-pc-selected-case');
    await rows.nth(1).press('Enter');await exact.waitFor();
    const action=p.getByRole('link',{name:inspection?'Открыть рабочую обработку осмотра':'Открыть дело, варианты и переписку',exact:true});
    assert.equal(await action.getAttribute('href'),(inspection?'#/inspections/':'#/insurance/request/')+id(2));
    const contrast=()=>action.evaluate(e=>{
     const s=getComputedStyle(e),f=Number(s.filter.match(/brightness\(([^)]+)\)/)?.[1]??1);
     const rgb=z=>z.match(/[\d.]+/g).slice(0,3).map(Number);
     const l=channels=>channels.map(n=>Math.min(255,n*f)/255)
      .map(v=>v<.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
     const stops=s.backgroundImage.match(/rgb\([^)]*\)/g)??[],color=l(rgb(s.color));
     if(stops.length!==2)return 0;
     const [a,b]=stops.map(rgb);
     return Math.min(...Array.from({length:17},(_,i)=>{
      const bg=l(a.map((x,j)=>x+(b[j]-x)*i/16));
      return (Math.max(bg,color)+.05)/(Math.min(bg,color)+.05);
     }));
    });
    const defaultRatio=await contrast();await action.hover();
    const hoverRatio=await contrast();
    await p.mouse.move(2,2);await action.focus();
    const focusRatio=await contrast();
    const ratios=[defaultRatio,hoverRatio,focusRatio].map(x=>x.toFixed(2));
    assert.ok([defaultRatio,hoverRatio,focusRatio].every(x=>x>=4.5),role+' '+width+' CTA contrast: '+ratios.join('/'));
    assert.ok(await action.evaluate(e=>e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle==='solid'));
    console.log('PASS partner desk CTA paint',role,width,...ratios);
    if(process.env.PARTNER_QA_SHOTS&&[900,1440].includes(width))await p.screenshot({type:'jpeg',quality:22,path:process.env.PARTNER_QA_SHOTS+'/'+role+'-cta-'+width+'.jpg'});
    if(!inspection){
     const actionTab=p.getByRole('tab',{name:/^Требуют действий/}),allTab=p.getByRole('tab',{name:/^Все/});
     const missing=p.getByText(/Другое дело не выбрано автоматически/);
     const moveOut=async()=>{
      moved=true;await until(()=>sockets.length>0);
      await sockets.at(-1).send(JSON.stringify({type:'vehicle_service'}));await missing.waitFor();
     };
     const reset=async()=>{
      moved=false;absent=false;
      await actionTab.click();
      await rows.nth(1).press('Enter');await exact.waitFor();
     };
     const focusVisible=async loc=>loc.evaluate(e=>{
      const b=e.getBoundingClientRect(),hit=document.elementFromPoint(b.x+b.width*.5,b.y+b.height*.5);
      return e===document.activeElement&&e.matches(':focus-visible')&&e.contains(hit)&&b.top>=0&&b.bottom<=innerHeight;
     });
     await actionTab.focus();await moveOut();
     assert.ok(await actionTab.evaluate(e=>e===document.activeElement),'unsolicited refresh never moves focus');
     const jump=p.getByRole('button',{name:'Найти выбранное дело в работе',exact:true});
     await jump.focus();await jump.press('Enter');
     await exact.waitFor();
     assert.ok(await focusVisible(exact),'explicit recovery focuses the visible selected case heading');
     if(process.env.PARTNER_QA_SHOTS&&[900,1440].includes(width))await p.screenshot({type:'jpeg',quality:22,path:process.env.PARTNER_QA_SHOTS+'/insurer-'+width+'.jpg'});
     await p.keyboard.press('Tab');
     assert.ok(await pane.evaluate(e=>e.contains(document.activeElement)),'Tab continues inside recovered case');
     await reset();await moveOut();
     const gate={release:null};held=gate;
     const all=p.getByRole('button',{name:'Проверить все назначенные дела',exact:true});
     await all.focus();await all.press('Enter');await until(()=>typeof gate.release==='function');
     await allTab.focus();gate.release();
     await exact.waitFor();
     assert.ok(await allTab.evaluate(e=>e===document.activeElement),'slow lookup must not steal focus back from a different control');
     if(width===1440){
      await reset();await moveOut();absent=true;
      await jump.focus();await jump.press('Enter');await p.getByRole('tab',{name:/^В работе/}).and(p.locator('[aria-selected="true"]')).waitFor();
      const results=p.getByRole('heading',{name:'Результаты · страница 1',exact:true});
      await p.waitForFunction(()=>document.activeElement?.textContent==='Результаты · страница 1');
      assert.ok(await focusVisible(results));assert.equal(await pane.getByRole('link',{name:/Открыть дело/}).count(),0);
     }
     console.log('PASS insurer exact return keyboard and delayed focus',width);
    }
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   }finally{await c.close();}
  }
 }
}
try{for(const role of ['insurer','courier']){
 const courier=role==='courier';
 const response=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(response.status,200);
 const {token}=await response.json(),headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
 if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
 for(const width of [1280,1440]){
  const c=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  let held=null,state='same';const sockets=[],writes=[],errs=[];
  await c.addInitScript(({token,role})=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.cookie','1');},{token,role});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(req.method()!=='GET'){writes.push(u.pathname);return r.abort();}
   if(courier&&u.pathname==='/api/courier/presence')return r.fulfill({json:{online:true}});
   if(!courier&&u.pathname.startsWith('/api/insurance/requests/'))return r.fulfill({json:{request:{id:id(2)},proposals:[]}});
   if(u.pathname!==(courier?'/api/courier/jobs/page':'/api/insurer/requests/page'))return r.continue();
   if(held){const gate=held;held=null;await new Promise(resolve=>gate.release=resolve);}
   if(typeof state==='number')return r.fulfill({status:state,json:{message:'Учебный сбой загрузки'}});
   const ids=state==='remove'?[1]:[1,2];
   const items=ids.map(n=>courier?{id:id(n),shopOrderId:id(n+50),orderNumber:7000+n,status:'assigned',items:[],deliveryAddress:'Учебный адрес '+n}
     :{id:id(n),kind:'insurance',created_at:'2026-12-10T12:00:00Z',number:7000+n,brand:'Scania',model:'Учебная '+n,plate:'А100АА78',status:'sent_to_partner',insurance_stage:'sent_to_partner'});
   return r.fulfill({json:courier?{page:1,view:'active',pageSize:30,total:items.length,totalUnits:0,items}:
    {page:1,pageSize:30,active:items.length,history:0,action:items.length,working:0,completed:0,stages:{},items}});
  });
  const p=await c.newPage();p.setDefaultTimeout(9500);p.on('pageerror',e=>errs.push(e.message));
  const until=async f=>{for(let j=0;j<190&&!f();j++)await new Promise(r=>setTimeout(r,50));assert.ok(f(),'fixture advance '+role+' '+width);};
  async function refresh(){
   const g={release:null},n=sockets.length;held=g;
   await sockets.at(-1).close({code:1011,reason:'fixture refresh'});
   await until(()=>sockets.length>n&&typeof g.release==='function');return g.release;
  }
  try{
   await p.goto(base+(courier?'/#/courier':'/#/insurance'));
   const rows=courier?p.locator('.courier-pc-stops').getByRole('button',{name:/Заказ №700/}):p.locator('button[aria-controls="partner-pc-selected-case"]');
   const next=rows.nth(1),link=p.locator((courier?'a[href="#/courier/jobs/':'a[href="#/insurance/request/')+id(2)+'"]');
   await next.waitFor();await next.press('Enter');await link.first().waitFor();await until(()=>sockets.length>0);await next.focus();
   let release=await refresh();
   await p.getByText('Проверяем назначения.',{exact:false}).first().waitFor();
   assert.equal(await rows.count(),2);
   assert.ok(await next.evaluate(e=>e===document.activeElement));
   assert.equal(await link.count(),0,'no action from last confirmed snapshot during a new read');
   release();await link.first().waitFor();assert.ok(await next.evaluate(e=>e===document.activeElement));
   if(!courier){
    release=await refresh();state='remove';release();
    await p.getByText(/Другое дело не выбрано автоматически/).waitFor();
    assert.equal(await p.locator('#partner-pc-selected-case a[href^="#/insurance/request/"]').count(),0);
   }
   release=await refresh();state=width===1280?503:403;release();
   await rows.first().waitFor({state:'hidden'});
   assert.equal(await link.count(),0);
   await p.getByRole('button',{name:courier?'Повторить':'Обновить',exact:true}).first().waitFor();
   assert.deepEqual(writes,[]);assert.deepEqual(errs,[]);
   console.log('PASS selection, pending safety, stale removal',role,width,state);
  }finally{await c.close();}
 }
} await testCaseJumpAndInspectionCta(); }finally{await browser.close();}
