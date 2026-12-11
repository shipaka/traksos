import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id=n=>'b2000000-0000-4000-8000-'+String(n).padStart(12,'0');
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
}}finally{await browser.close();}
