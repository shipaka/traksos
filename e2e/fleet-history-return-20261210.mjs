import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const origin=new URL(process.env.BASE_URL??'http://127.0.0.1:38361');
assert.equal(origin.hostname,'127.0.0.1','disposable loopback only');
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const exchange=await fetch(new URL('/api/sandbox/exchange',origin),{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)}),
});
assert.equal(exchange.status,200);
const {token}=await exchange.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const audience of ['client','privacy']){
 const offer=await fetch(new URL('/api/offers/current/'+audience,origin),{headers}).then(r=>r.json());
 if(offer?.id)assert.ok((await fetch(new URL('/api/offers/'+offer.id+'/accept',origin),{method:'POST',headers,body:'{}'})).ok);
}
const baseFleet=await fetch(new URL('/api/fleet',origin),{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
assert.ok(baseFleet.cars.length>0,'the seed has an owner vehicle');
const vehicle=baseFleet.cars[0], staleId='a2000000-0000-4000-8000-000000000102';
const items=Array.from({length:102},(_,i)=>({
  id:'a2000000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
  kind:'order',service:'consult',status:'completed',description:'Учебная запись '+(i+1),
  created_at:'2026-12-05T16:20:00Z',
}));
const pending={id:'a2000000-0000-4000-8000-000000000800',number:800,
  driver_name:'Учебный водитель',service:'consult',description:'Синтетическая заявка',amount:10000};
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
try{
 for(const viewport of [{width:320,height:568},{width:390,height:844},{width:1440,height:900}]){
  const context=await browser.newContext({viewport,serviceWorkers:'block'});
  const p=await context.newPage();
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await context.addInitScript(t=>localStorage.setItem('traksos.token',t),token);
  let removeRow=false, hasPending=true, requests=[];
  await context.route('**/api/**',async r=>{
   const url=new URL(r.request().url());
   if(r.request().method()!=='GET')return r.abort();
   if(url.pathname==='/api/fleet')return r.fulfill({json:{...baseFleet,cars:[vehicle],pending:hasPending?[pending]:[]}});
   if(url.pathname===`/api/vehicles/${vehicle.id}/history`){
     const n=Number(url.searchParams.get('page'));requests.push(n);
     return r.fulfill({json:{page:n,nextPage:n===1?2:null,items:n===1?items.slice(0,100):items.slice(100).filter(x=>!removeRow||x.id!==staleId)}});
   }
   return r.continue();
  });
  await p.goto(new URL('/#/fleet',origin).href);
  const jump=p.getByRole('button',{name:/К заявкам на подтверждение/});
  await jump.waitFor();
  assert.equal(await p.locator('h1:visible').count(),1,JSON.stringify(await p.locator('h1').allTextContents()));
  const bounds=await jump.boundingBox();
  assert.ok(bounds&&bounds.y>=0&&bounds.y+bounds.height<=viewport.height-(viewport.width<900?60:0),JSON.stringify({viewport,bounds}));
  await jump.click();
  await p.waitForFunction(()=>document.activeElement?.id==='fleet-owner-pending');
  assert.ok(await p.getByRole('button',{name:'Подтвердить',exact:true}).isVisible());
  await p.getByRole('button',{name:'Характеристики, ремонты, запчасти'}).click();
  await p.getByRole('button',{name:'История ремонтов',exact:true}).click();
  await p.getByRole('button',{name:'Далее',exact:true}).click();
  const label=p.getByText('Страница 2',{exact:true});await label.waitFor();
  const row=p.locator(`a[href="#/order/${staleId}"]`);
  await row.waitFor();
  await p.waitForFunction(()=>document.activeElement?.textContent==='Страница 2');
  assert.equal(await p.locator('.fleet-history-entry').count(),2);
  assert.equal(await row.evaluate(e=>getComputedStyle(e).display),'grid');
  assert.equal(await row.evaluate(e=>getComputedStyle(e).textDecorationLine),'none');
  assert.ok(await row.locator('.fleet-history-status').isVisible());
  await row.focus();await p.keyboard.press('Enter');
  await p.waitForURL('**/#/order/'+staleId);
  await p.getByRole('heading',{name:'Мои машины'}).waitFor({state:'hidden'});
  requests=[];
  await p.goBack();
  await row.waitFor();
  await p.waitForFunction(id=>document.activeElement?.getAttribute('href')==='#/order/'+id,staleId);
  assert.equal(requests[0],2);
  await row.click();
  await p.waitForURL('**/#/order/'+staleId);
  await p.getByRole('heading',{name:'Мои машины'}).waitFor({state:'hidden'});
  removeRow=true;
  await p.goBack();
  const notice=p.getByRole('status').filter({hasText:'Этой записи больше нет на прежней странице'});
  await notice.waitFor();
  await p.waitForFunction(()=>document.activeElement?.textContent?.startsWith('Этой записи больше нет'));
  assert.equal(await row.count(),0);
  await p.getByRole('button',{name:'К началу истории',exact:true}).focus();
  await p.keyboard.press('Enter');
  await p.getByText('Страница 1',{exact:true}).waitFor();
  await p.waitForFunction(()=>document.activeElement?.textContent==='Страница 1');
  await notice.waitFor({state:'hidden'});
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
  hasPending=false;
  // A fresh entry must not keep old navigation state or the pending shortcut.
  const empty=await context.newPage();
  await empty.goto(new URL('/#/fleet',origin).href);
  await empty.getByRole('heading',{name:'Мои машины'}).waitFor();
  assert.equal(await empty.getByRole('button',{name:/К заявкам на подтверждение/}).count(),0);
  assert.equal(await empty.locator('h1:visible').count(),1,JSON.stringify(await empty.locator('h1').allTextContents()));
  assert.deepEqual(errors,[]);
  console.log('PASS fleet owner '+viewport.width+'x'+viewport.height+' · compact, pending jump, cards, history, missing row');
  await context.close();
 }
}finally{await browser.close();}
