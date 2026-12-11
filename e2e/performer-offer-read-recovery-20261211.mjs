// #432 / #982: normal read-only workdesk flows, dummy offers, no mutations.
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const baseline=process.env.QA_PERFORMER_OFFERS_BASELINE==='true',out=process.env.QA_LOG??'/tmp/performer-offer-recovery';
await mkdir(out,{recursive:true});
async function account(role){
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,secret)})});
 assert.equal(r.status,200);
 const {token}=await r.json();
 for(const audience of ['privacy','performer']){
   const h={authorization:'Bearer '+token,'content-type':'application/json'};
   const d=await fetch(base+'/api/offers/current/'+audience,{headers:h}).then(r=>r.json());
   if(d?.id)assert.ok((await fetch(base+'/api/offers/'+d.id+'/accept',{method:'POST',headers:h,body:'{}'})).ok);
 }
 return token;
}
const auth=Object.fromEntries(await Promise.all(['master','tow'].map(async r=>[r,await account(r)])));
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['master','tow'].map(async role=>{
  const mobile=width<900,service=role==='tow'?'tow':'electric';
  const c=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,userAgent:mobile?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  await c.addInitScript(token=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');},auth[role]);
  let phase='error',reads=0,jobs=0,ws=[],unexpected=[];
  const id='71dc7024-0c5c-4376-b639-09c2a5f70473',limits={floor:400000,usual:450000,ceil:600000};
  const offer=(number,orderId)=>({order_id:orderId,number,service,brand:'Учебный грузовик',address:null,estimate:{zoneName:'Учебный регион'},destination:role==='tow'?'Учебный финиш':null,description:'Синтетическое предложение',limits});
  const initial=offer(6401,id),updated=offer(6402,'71dc7024-0c5c-4376-b639-09c2a5f70474');
  const ringId='71dc7024-0c5c-4376-b639-09c2a5f70475',ringOffer={...offer(6403,ringId),my_price:null};
  let ringWrites=0;
  await c.routeWebSocket('**/ws?*',socket=>{ws.push(socket);});
  await c.route('**/*',r=>{
   const q=r.request(),u=new URL(q.url());
   if(u.origin!==base)return r.abort();
   if(u.pathname==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-ticket'}});
   if(phase==='ring'&&q.method()==='POST'&&u.pathname==='/api/orders/'+ringId+'/offers'){ringWrites++;return r.fulfill({status:409,json:{error:'already_assigned',message:'Учебный конфликт'}});}
   if(q.method()!=='GET'){unexpected.push([q.method(),u.pathname]);return r.abort();}
   if(u.pathname==='/api/orders'&&u.searchParams.get('as')==='performer'){jobs++;return r.fulfill({json:[]});}
   if(u.pathname==='/api/performer/auctions'){
     reads++;
     if(phase==='error'||phase==='stale')return r.fulfill({status:503,json:{error:'fixture'}});
     return r.fulfill({json:phase==='empty'?[]:phase==='updated'?[updated]:phase==='ring'?[ringOffer]:[initial]});
   }
   return r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(11000);
  const shot=(part)=>p.screenshot({path:out+'/'+role+'-'+width+'-'+part+'.png'});
  try{
   await p.goto(base+'/#/work',{waitUntil:'domcontentloaded'});
   const desk=p.locator(mobile?'.work-mobile':'.approved-pc-performer');await desk.waitFor();
   const search=desk.getByRole('searchbox');
   const results=desk.getByRole('region',{name:'Найденные заявки'});
   if(mobile)await desk.getByRole('button',{name:/Новые вызовы/}).press('Enter');
   else await desk.getByRole('tab',{name:/Новые предложения/}).click();
   const panel=mobile?desk:desk.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:/Новые предложения ·/})});
   const retry=mobile?desk.getByRole('button',{name:'Повторить загрузку предложений',exact:true}):panel.getByRole('button',{name:'Обновить',exact:true});
   if(baseline){
     if(mobile){await results.getByText(/Ничего не найдено/).waitFor();assert.equal(await retry.count(),0);}
     else {await panel.getByText(/Ошибка загрузки данных/).first().waitFor();assert.equal(await retry.count(),2);}
     await shot('before');
     console.log('BASELINE',role,width,height);
     return;
   }
   await retry.waitFor();assert.equal(await retry.count(),1);
   assert.equal(await desk.getByRole('button',{name:/Беру за/}).count(),0);
   if(mobile)assert.equal(await results.getByText(/Ничего не найдено/).count(),0);
   await shot('error');
   phase='initial';await retry.press('Enter');
   const form=desk.getByRole('button',{name:/Беру за/});await form.waitFor();assert.equal(await form.count(),1);
   if(mobile){
     assert.equal(await results.evaluate(e=>e===document.activeElement),true,'Manual retry returns focus to incoming results');
     await shot('retry-focus');
     const scope=desk.getByRole('group',{name:'Что ищем'});
     await scope.getByRole('button',{name:'Мои',exact:true}).click();
     await search.fill('Текст старого фильтра');
     await desk.getByRole('button',{name:/Новые вызовы/}).press('Enter');
     await p.waitForFunction(el=>el.value==='',await search.elementHandle());
     assert.equal(await search.inputValue(),'');
     assert.equal(await scope.getByRole('button',{name:'Входящие'}).getAttribute('aria-pressed'),'true');
     await p.waitForFunction(()=>document.activeElement?.id==='work-mobile-incoming-results');
     await search.fill('Учебный регион');
     await results.getByRole('button',{name:/К отклику: №6401/}).waitFor();
     assert.equal(await results.getByText(/Учебный регион/).count(),1);
     await search.fill(role==='tow'?'эвакуатор':'электрик');
     const jump=results.getByRole('button',{name:/К отклику: №6401/});
     await jump.waitFor();assert.equal(await form.count(),1);assert.equal(await results.getByRole('button',{name:/Беру за/}).count(),0);
     await jump.press('Enter');
     const card=desk.locator('#work-mobile-offer-'+id);
     assert.equal(await card.evaluate(e=>e===document.activeElement),true);
     assert.equal(await card.getByRole('button',{name:/Беру за/}).count(),1);
     await shot('offer');
   }
   // Browser reconnect, not a fabricated in-app event: onopen must issue fresh GETs.
   for(let i=0;!ws.length&&i<30;i++)await new Promise(r=>setTimeout(r,100));
   assert.ok(ws.length>0);
   const r0=reads,j0=jobs,w0=ws.length;
   phase='stale';ws.at(-1).close({code:1001,reason:'synthetic network reconnect'});
   await retry.waitFor({timeout:11000});assert.equal(await retry.count(),1);
   assert.ok(ws.length>w0&&reads>r0&&jobs>j0,'both work lists must re-read on real socket reopen');
   assert.equal(await form.count(),0,'failed refresh must not retain an actionable offer');
   const r1=reads,j1=jobs;
   phase='updated';ws.at(-1).close({code:1001,reason:'synthetic network reconnect'});
   await desk.getByText(/№6402/).first().waitFor({timeout:11000});
   assert.ok(reads>r1&&jobs>j1);assert.equal(await form.count(),1);
   phase='empty';ws.at(-1).close({code:1001,reason:'synthetic empty read'});
   if(mobile)await results.getByText(/Ничего не найдено/).waitFor({timeout:11000});
   else await panel.getByText('Новых подходящих предложений пока нет.',{exact:true}).waitFor({timeout:11000});
   assert.equal(await form.count(),0);assert.equal(await retry.count(),0);
   // A real incoming auction overlay receives a synthetic 409, not a successful bid.
   // Only the intercepted loopback write below is allowed; nothing reaches the backend.
   phase='ring';
   ws.at(-1).send(JSON.stringify({type:'auction',orderId:ringId,service,brand:'Учебный звонок',usual:limits.usual,floor:limits.floor,ceil:limits.ceil,ringUntil:new Date(Date.now()+120000).toISOString()}));
   const ring=p.getByRole('alertdialog',{name:'Новая заявка',exact:true});
   await ring.waitFor();
   await ring.getByRole('button',{name:/Беру за/}).click();
   await ring.getByText(/Повторный отклик заблокирован/).waitFor();
   assert.equal(ringWrites,1);
   assert.equal(await ring.getByRole('button',{name:/Беру за/}).count(),0);
   await ring.getByRole('button',{name:'Сверить список предложений'}).click();
   await ring.getByRole('button',{name:/Беру за/}).waitFor();
   assert.equal(ringWrites,1,'GET verification must not replay POST');
   await ring.getByRole('button',{name:/Позже/}).click();
   await ring.waitFor({state:'hidden'});
   assert.deepEqual(unexpected,[]);
   console.log('PASS',role,width,height,JSON.stringify({reads,jobs,sockets:ws.length}));
  }finally{await c.close();}
 }));
}finally{await browser.close();}
