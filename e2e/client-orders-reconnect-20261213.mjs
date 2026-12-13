import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18670';
const id=n=>'79010000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),bookingId=id(2);
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=[process.env.TRAKSOS_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const until=async cb=>{for(let i=0;i<140&&!cb();i++)await new Promise(r=>setTimeout(r,36));if(!cb())throw Error('Missing fixture transition');};
const cases=[];
async function run(width,height,role,view){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],sockets=[];
 let orderReads=0,bookingReads=0,closed=false,hold=false,failBookings=false;
 const held=[];
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-'+role,name:'Учебный клиент',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'fixture-owner':null}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.TRAKSOS_BUILD_REV??'unknown'}});
   const otherRows=Array.from({length:6},(_,i)=>({id:id(10+i),number:9510+i,service:'electric',description:'Контрольный выезд '+i,created_at:'2026-12-10T12:00:00Z',status:'completed',payment_method:'invoice'}));
   if(p==='/api/orders'&&u.searchParams.get('as')==='client'){
     orderReads++;if(hold)await new Promise(ok=>held.push(ok));return r.fulfill({json:[{id:orderId,number:9501,service:'electric',description:'Учебный выезд с меняющимся статусом',
       created_at:'2026-12-11T12:00:00Z',status:closed?'completed':'accepted',payment_method:'invoice',work_payment_pending:true,work_amount:125000},...otherRows,{id:id(70),number:9570,service:'electric',description:'Независимый активный выезд',created_at:'2026-12-10T12:00:00Z',status:'accepted'}]});
   }
   if(p==='/api/bookings'){
     bookingReads++;if(hold)await new Promise(ok=>held.push(ok));if(failBookings)return r.fulfill({status:503,json:{error:'Учебный 503 СТО'}});return r.fulfill({json:[{id:bookingId,number:5502,status:closed?'closed':'expected',statusName:closed?'Закрыта':'Ожидается',
      center:{name:'Учебная рембаза'},needName:'Электрика',whenDay:'2026-12-12',vehicle:{brand:'DAF',model:'XF'},toPay:100000}]});
   }
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const main=p.locator('main.client-orders-page');
  const order=main.locator('a[href="#/order/'+orderId+'"]'),booking=main.locator('a[href="#/booking/'+bookingId+'"]');
  const readSizes=()=>[orderReads,bookingReads];
  const visible=async()=>[await order.count(),await booking.count()];
  const expected=view==='history'?'#/orders/history':'#/orders';
  await p.goto(base+'/'+expected,{waitUntil:'domcontentloaded'});
  await main.locator('[role=tab][aria-selected=true]').waitFor();
  await until(()=>sockets.length>0&&orderReads>0&&bookingReads>0);
  if(view==='history')await main.getByText('Контрольный выезд 0',{exact:true}).waitFor();else{await order.waitFor();await booking.waitFor();}
  await p.waitForTimeout(200);
  assert.deepEqual(readSizes(),[1,1],'the first socket open must not duplicate the initial GETs');
  assert.deepEqual(await visible(),view==='history'?[0,0]:[1,1]);
  const keepId=view==='history'?id(10):id(70);
  const keeper=main.locator('a[href="#/order/'+keepId+'"]');
  await keeper.focus();
  assert.ok(await keeper.evaluate(e=>document.activeElement===e));
  const before=readSizes(),prevSocket=sockets.length;
  closed=true;hold=true;
  await sockets.at(-1).close({code:1001,reason:'normal fixture reconnect'});
  await until(()=>sockets.length>prevSocket&&held.length===2);
  assert.deepEqual(readSizes(),before.map(n=>n+1));
  assert.deepEqual(await visible(),view==='history'?[0,0]:[1,1]);
  assert.ok(await keeper.evaluate(e=>document.activeElement===e),'the loaded row must not unmount while reads are pending');
  await main.getByText(/^Сверяем заявки и записи с сервером/).waitFor();
  hold=false;
  held.splice(0).forEach(resolve=>resolve());
  if(view==='history'){await order.waitFor();await booking.waitFor();}
  else{await order.waitFor({state:'hidden'});await booking.waitFor({state:'hidden'});}
  assert.deepEqual(await visible(),view==='history'?[1,1]:[0,0]);
  assert.equal(new URL(p.url()).hash,expected);
  assert.ok(await keeper.evaluate(e=>document.activeElement===e));
  assert.equal(await main.getByText(/^Сверяем заявки и записи с сервером/).count(),0);
  if(view==='history')assert.match(await order.innerText(),/Работа подтверждена · ожидает оплаты/);
  if(process.env.QA_SHOTS&&(width===390||width===1440)&&role==='driver')await p.screenshot({path:resolve(process.env.QA_SHOTS,width+'-'+view+'.png')});

  // Independent booking failure must not make the just-read orders disappear.
  const second=readSizes(),s2=sockets.length;
  failBookings=true;await sockets.at(-1).close({code:1001,reason:'fixture reconnect with 503 on bookings'});
  await until(()=>sockets.length>s2);
  const retry=main.getByRole('button',{name:'Повторить загрузку записей',exact:true});await retry.waitFor();
  assert.deepEqual(readSizes(),second.map(n=>n+1));
  assert.equal(await keeper.count(),1);
  assert.equal(await booking.count(),0);
  failBookings=false;await retry.press('Enter');await retry.waitFor({state:'hidden'});
  assert.deepEqual(readSizes(),[second[0]+1,second[1]+2]);

  await main.getByRole('tab',{name:'Мои мастера',exact:true}).click();
  await p.waitForURL(u=>u.hash==='#/orders/masters');
  const inactiveBefore=readSizes(),s3=sockets.length;
  await sockets.at(-1).close({code:1001,reason:'fixture reconnect on other tab'});
  await until(()=>sockets.length>s3);await p.waitForTimeout(300);
  assert.deepEqual(readSizes(),inactiveBefore,'inactive tab must not reread orders or bookings');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  cases.push({width,height,role,view,passed:true});
 }catch(e){hold=false;held.splice(0).forEach(resolve=>resolve());cases.push({width,height,role,view,error:String(e),writes,errors});}
 finally{await c.close();}
}
try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]])
 await Promise.all(['owner','driver'].flatMap(role=>['now','history'].map(view=>run(w,h,role,view))));}
finally{await b.close()}
console.log(JSON.stringify(cases,null,2));
assert.equal(cases.filter(x=>x.passed).length,16);
