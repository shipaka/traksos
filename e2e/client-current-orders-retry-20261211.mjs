import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.PUBLIC_URL; assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/); assert.equal(process.env.SANDBOX_INSTANCE,'true');
const db=new URL(process.env.DATABASE_URL);assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/traksos_workdesk_sandbox');
const health=await fetch(base+'/api/health').then(r=>r.json()); assert.equal(health.sandbox,true);
async function get(path,token){const r=await fetch(base+path,{headers:{authorization:'Bearer '+token}});assert.ok(r.ok,path+' '+r.status);return r.json()}
async function auth(role){const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});assert.ok(r.ok);const {token}=await r.json();for(const a of ['client','privacy']){const doc=await get('/api/offers/current/'+a,token);if(doc?.id)assert.ok((await fetch(base+'/api/offers/'+doc.id+'/accept',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}'})).ok)}return token}
const driver=await auth("driver");
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM});
const sizes=[[320,568],[390,844],[568,320],[1440,900]];
async function pageFor(token,width,height){const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});p.setDefaultTimeout(7500); await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);return p}
const focus=p=>p.evaluate(()=>[document.activeElement?.tagName,document.activeElement?.textContent?.trim().slice(0,100),document.activeElement?.getAttribute('href')]);
const heading='Текущие обращения и заявки на подтверждении';
const orderId='d8510000-0000-4000-8000-000000000001';
const retry='Повторить загрузку заявок';
const awaitVisibleFocus=p=>p.waitForFunction(()=>{
  const el=document.activeElement;
  if(!el||el===document.body)return false;
  const r=el.getBoundingClientRect();
  const bar=document.querySelector('nav.tabbar');
  const topnav=document.querySelector('header.top');
  const fixed=node=>node&&['fixed','sticky'].includes(getComputedStyle(node).position)&&node.getBoundingClientRect().height>0;
  const top=fixed(topnav)?Math.max(0,topnav.getBoundingClientRect().bottom):0;
  const bottom=fixed(bar)?Math.min(innerHeight,bar.getBoundingClientRect().top):innerHeight;
  return r.top>=top&&r.bottom<=bottom;
});
const capture=(p,name,w)=>process.env.QA_LOG?p.screenshot({path:process.env.QA_LOG+'/current-orders-'+name+'-'+w+'.png'}):Promise.resolve();
try{
 for(const [w,h] of sizes){
  const p=await pageFor(driver,w,h);
  let reads=0,release;
  const unexpectedWrites=[];
  await p.route('**/api/**',async r=>{
    if(r.request().method()!=='GET'){
      if(/\/api\/(orders|bookings)(\/|\?|$)/.test(r.request().url()))unexpectedWrites.push(r.request().url());
      return r.abort();
    }
    const u=new URL(r.request().url());
    if(u.pathname==='/api/orders'&&u.searchParams.get('as')==='client'){
      const pass=++reads;
      if(pass===1||pass===2||pass===4||pass===6)return r.fulfill({status:503,json:{error:'Временная ошибка чтения'}});
      if(pass===5)await new Promise(r=>{release=r;});
      else await new Promise(r=>setTimeout(r,150));
      return r.fulfill({json:pass===3?[{id:orderId,number:'8501',service:'consult',status:'accepted',created_at:'2026-12-11T12:00:00Z',address:'Учебный адрес'}]:[]});
    }
    if(u.pathname==='/api/bookings')return r.fulfill({json:[]});
    return r.continue();
  });
  const button=p.getByRole('button',{name:retry,exact:true});
  await p.goto(base+'/#/orders');
  await button.waitFor();
  await button.press('Enter');
  for(let i=0;i<60&&reads!==2;i++)await new Promise(r=>setTimeout(r,25));
  await p.waitForFunction(label=>document.activeElement?.textContent?.trim()===label,retry);
  assert.equal(reads,2);
  await awaitVisibleFocus(p);
  await capture(p,'second-error',w);
  await button.press('Enter');
  await p.waitForFunction(label=>document.activeElement?.textContent?.trim()===label,heading+' · 1');
  await p.locator('a[href="#/order/'+orderId+'"]').waitFor();
  await awaitVisibleFocus(p);
  await capture(p,'recovered',w);
  await p.keyboard.press('Tab');
  assert.equal((await focus(p))[2],'#/order/'+orderId);
  assert.equal(await p.getByRole('tab',{name:/Сейчас/}).getAttribute('aria-selected'),'true');
  assert.equal(reads,3);
  await p.reload();
  await button.waitFor();
  await button.press('Enter');
  for(let i=0;i<60&&!release;i++)await new Promise(r=>setTimeout(r,25));
  assert.equal(typeof release,'function');
  await p.getByRole('tab',{name:/Сейчас/}).focus();
  release();
  await p.getByRole('heading',{name:heading+' · 0',exact:true}).waitFor();
  assert.match((await focus(p))[1],/^Сейчас/);
  assert.equal(reads,5);
  await p.reload();
  await button.waitFor();
  await button.press('Enter');
  await p.waitForFunction(label=>document.activeElement?.textContent?.trim()===label,heading+' · 0');
  await p.getByText('Активных выездов и записей на СТО сейчас нет',{exact:true}).waitFor();
  await awaitVisibleFocus(p);
  await capture(p,'empty-recovered',w);
  assert.equal(reads,7);
  assert.deepEqual(unexpectedWrites,[]);
  console.log('PASS current-order retry: second error, recovery and no focus theft',w,h);
  await p.close();
 }
}finally{await browser.close();}
