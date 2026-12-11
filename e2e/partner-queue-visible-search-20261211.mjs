// Real browser, sandbox roles, synthetic GETs; no live orders.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const before=process.env.QA_VISUAL_BASELINE==='1';
const out=process.env.QA_LOG??'/tmp/partner-queue-visible-search';
await mkdir(out,{recursive:true});
const roles={insurer:'/#/insurance/chats',inspection:'/#/inspections/processing',courier:'/#/courier/jobs'};
const tokens={};
for(const role of Object.keys(roles)){
  const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(r.status,200);tokens[role]=(await r.json()).token;
  const headers={authorization:'Bearer '+tokens[role],'content-type':'application/json'};
  const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
  if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const B=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id=i=>'b2000000-0000-4000-8000-'+String(i).padStart(12,'0');
function contrast(fg,bg){
 const l=s=>s.match(/\d+/g).slice(0,3).map(x=>Number(x)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,x,i)=>a+x*[.2126,.7152,.0722][i],0);
 return (Math.max(l(fg),l(bg))+.05)/(Math.min(l(fg),l(bg))+.05);
}
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(Object.keys(roles).map(async role=>{
 const c=await B.newContext({viewport:{width,height},locale:'ru-RU',timezoneId:width===390?'Asia/Yekaterinburg':'Europe/Moscow',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(8000);const ins=role==='insurer',cour=role==='courier';
 try{
  const errors=[],reads=[];p.on('pageerror',e=>errors.push(e.message));
  await c.addInitScript(t=>localStorage.setItem('traksos.token',t),tokens[role]);
  await c.route('**/*',r=>{
    const req=r.request(),u=new URL(req.url());
    if(u.origin!==base||req.method()!=='GET')return r.abort();
    if(u.pathname!==(cour?'/api/courier/jobs/page':ins?'/api/insurer/requests/page':'/api/insurer/inspections/page'))return r.continue();
    const page=Number(u.searchParams.get('page')),q=u.searchParams.get('q')??'',view=u.searchParams.get('view');
    const total=q?1:31;
    const items=Array.from({length:Math.min(30,total)},(_,j)=>{const i=j+1;return cour?
      {id:id(i),shopOrderId:id(900+i),orderNumber:8200+i,status:view==='active'?'assigned':'received',items:[{name:'Учебная посылка',qty:1}],deliveryAddress:'Учебная улица, 1',updatedAt:'2026-12-10T12:00:00Z',receivedAt:'2026-12-10T12:00:00Z'}
      :{id:id(i),kind:ins?'insurance':'inspection',number:8200+i,status:'completed',insurance_stage:'issued',brand:'Scania',model:'R450',plate:'А111АА78',created_at:'2026-12-10T12:00:00Z'};});
    reads.push(q);
    return r.fulfill({json:cour?{view,page,pageSize:30,total,totalUnits:total,items}:{page,pageSize:30,active:0,history:total,action:0,working:0,completed:total,stages:{completed:total},items:view==='active'?[]:items}});
  });
  await p.goto(base+roles[role]);
  const m=p.locator('main'),history=m.getByRole('button',{name:ins||cour?'История':'История техосмотров',exact:true});
  await history.waitFor();const ok=p.getByRole('button',{name:'Понятно',exact:true}).first();if(await ok.isVisible())await ok.click();
  await history.click();await m.getByText(/страница 1 из 2/i).first().waitFor();
  await p.screenshot({path:out+'/'+role+'-'+width+'-queue.png'});
  if(ins&&!before){const time=m.locator('time').first();assert.match(await time.innerText(),/15:00 МСК/);assert.equal(await time.getAttribute('datetime'),'2026-12-10T12:00:00Z');}
  if(width===1440&&!before){
   const colors=await history.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor,s.backgroundImage];});
   assert.equal(colors[2],'none');assert.ok(contrast(colors[0],colors[1])>=4.5);
  }
  const search=m.getByRole('searchbox').first();
  if(width===568&&(ins||cour)){
   await history.focus();let focused=false;
   for(let i=0;i<6;i++){await p.keyboard.press(cour?'Tab':'Shift+Tab');if(await search.evaluate(e=>document.activeElement===e)){focused=true;break;}}
   assert.ok(focused,'search reachable from filter');
   await p.waitForTimeout(160);
   const clear=await search.evaluate(e=>{const b=e.getBoundingClientRect();return [.2,.5,.8].every(x=>e===document.elementFromPoint(b.left+b.width*x,b.top+b.height*.5));});
   assert.equal(clear,!before,'keyboard focus behind fixed navigation');
   await p.screenshot({path:out+'/'+role+'-'+width+'-focus.png'});
  }
  const term=cour?'8201':'Scania';
  await search.fill(term);await search.press('Enter');await m.getByText(/страница 1 из 1/i).first().waitFor();
  const reset=m.getByRole('button',{name:cour?'Сбросить':'Сбросить поиск',exact:true});
  await reset.focus();await reset.press('Enter');await m.getByText(/страница 1 из 2/i).first().waitFor();
  assert.equal(await search.inputValue(),'');
  assert.equal(await search.evaluate(e=>document.activeElement===e),!before);
  assert.deepEqual(reads.slice(-2),[term,'']);assert.deepEqual(errors,[]);
  console.log('PASS',role,width,height,before?'before':'focus, range, color and time');
 }finally{await c.close();}
}));}finally{await B.close();}
