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
  let phase='error',reads=0,jobs=0,ws=[],unexpected=[],jobsFailed=!baseline,assigned=[];
  const today=new Date().toISOString().slice(0,10);
  const completed={id:'closed-work',number:6483,service,brand:'Учебная техника',status:'completed',unilateral_status:'disputed'};
  const submitted={id:'review-work',number:6484,service,brand:'Учебная техника',status:'awaiting_confirmation',unilateral_status:'disputed',whenDay:today};
  const waiting={id:'waiting-work',number:6485,service,brand:'Учебная техника',status:'awaiting_confirmation',unilateral_status:'pending_client',address:'Учебное примечание №6486',whenDay:today};
  const active={id:'physical-work',number:6486,service,brand:'Учебная техника',status:'working',address:'Учебный переулок 24',v_plate:'А123ВС47',whenDay:today};
  const id='71dc7024-0c5c-4376-b639-09c2a5f70473',limits={floor:400000,usual:450000,ceil:600000};
  const offer=(number,orderId)=>({order_id:orderId,number,service,brand:'Учебный грузовик',address:'Учебная улица',destination:role==='tow'?'Учебный финиш':null,description:'Синтетическое предложение — '+('тестоваядеталь'.repeat(12)),limits});
  const initial={...offer(6401,id),address:' ',estimate:{zoneName:'Проверочный район'}},updated=offer(6402,'71dc7024-0c5c-4376-b639-09c2a5f70474');
  await c.routeWebSocket('**/ws?*',socket=>{ws.push(socket);});
  await c.route('**/*',r=>{
   const q=r.request(),u=new URL(q.url());
   if(u.origin!==base)return r.abort();
   if(u.pathname==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-ticket'}});
   if(q.method()!=='GET'){unexpected.push([q.method(),u.pathname]);return r.abort();}
   if(u.pathname==='/api/orders'&&u.searchParams.get('as')==='performer'){jobs++;return r.fulfill(jobsFailed?{status:503,json:{error:'assigned fixture'}}:{json:assigned});}
   if(u.pathname==='/api/orders/'+active.id)return r.fulfill({json:active});
   if(u.pathname==='/api/performer/auctions'){
     reads++;
     if(phase==='error'||phase==='stale')return r.fulfill({status:503,json:{error:'fixture'}});
     return r.fulfill({json:phase==='empty'?[]:phase==='updated'?[updated]:[initial]});
   }
   return r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(11000);
  const shot=async(part)=>{if(process.env.QA_REVIEW_CAPTURE==='1'&&((mobile&&width===390)||!mobile)&&role==='master'&&['before','review','offer'].includes(part))await p.screenshot({path:out+'/'+role+'-'+width+'-'+part+'.jpg',type:'jpeg',quality:22});};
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
   const jobsRetry=desk.getByRole('button',{name:'Повторить загрузку моих заявок',exact:true});
   const jobsFailure=desk.getByText(/Не удалось подтвердить список моих заявок/);
   await jobsRetry.waitFor();assert.equal(await jobsRetry.count(),1);
   assert.equal(await jobsFailure.count(),1);
   if(!mobile){
     await desk.getByRole('tab',{name:/Текущая работа/}).click();
     assert.equal(await desk.getByText('Список работ не подтверждён.',{exact:true}).count(),0);
     assert.equal(await desk.getByText('На сегодня принятых работ нет.',{exact:true}).count(),0);
     assert.equal(await desk.getByRole('heading',{name:'Календарь',exact:true}).count(),0,'Failed read cannot show an empty calendar');
     assert.equal(await desk.locator('[data-orders="0"]').count(),0,'Failed read cannot show verified empty work');
     assert.equal(await jobsRetry.count(),1);
     await desk.getByRole('tab',{name:/Новые предложения/}).click();
   }
   const readsBeforeJobs=reads,jobsBefore=jobs;
   jobsFailed=false;await jobsRetry.press('Enter');
   await jobsRetry.waitFor({state:'hidden'});
   assert.ok(jobs>jobsBefore);assert.equal(reads,readsBeforeJobs,'assigned retry cannot reread proposals');
   if(mobile){
     await desk.getByRole('heading',{name:'Нет текущих работ',exact:true}).waitFor();
     assert.equal(await desk.getByRole('heading',{name:'Ожидаем подходящий вызов',exact:true}).count(),0);
     assert.equal(await results.getByText(/Ничего не найдено/).count(),0);
   }
   const jobsAfter=jobs;
   assert.equal(await desk.getByRole('button',{name:/Беру за/}).count(),0);
   if(mobile)assert.equal(await results.getByText(/Ничего не найдено/).count(),0);
   await shot('error');
   phase='initial';await retry.press('Enter');
   const form=desk.getByRole('button',{name:/Беру за/});await form.waitFor();assert.equal(await form.count(),1);
   assert.equal(jobs,jobsAfter,'proposals retry cannot reread assigned work');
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
     assert.equal(await results.evaluate(e=>e===document.activeElement),true,'Launcher puts keyboard focus on opened results');
     await results.getByText(/Проверочный район/).waitFor();
     await search.fill('проверочный район');
     const jump=results.getByRole('button',{name:/К отклику: №6401/});
     await jump.waitFor();assert.equal(await form.count(),1);assert.equal(await results.getByRole('button',{name:/Беру за/}).count(),0);
     await jump.press('Enter');
     const card=desk.locator('#work-mobile-offer-'+id);
     assert.equal(await card.evaluate(e=>e===document.activeElement),true);
     assert.equal(await card.getByRole('button',{name:/Беру за/}).count(),1);
     await card.getByText(/Проверочный район/).waitFor();
     await search.fill(role==='tow'?'эвакуатор':'электрик');
     await jump.waitFor();
     for(const scope of [results,card]){
       const description=scope.getByText(initial.description,{exact:true});
       await description.waitFor();
       assert.ok(await description.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'long description must wrap');
       if(role==='tow')assert.ok(await scope.getByText(/Учебный финиш/).isVisible());
     }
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
   const readsBeforeEmpty=reads;
   phase='empty';ws.at(-1).close({code:1001,reason:'synthetic empty read'});
   if(mobile)await results.getByText(/Ничего не найдено/).waitFor({timeout:11000});
   else{
     await panel.getByRole('status').filter({hasText:/^Новых предложений пока нет\.$/}).waitFor({timeout:11000});
     await panel.getByRole('heading',{name:'Новые предложения · 0',exact:true}).waitFor();
     assert.equal(await panel.getByText('По этим фильтрам предложений нет.',{exact:true}).count(),0);
   }
   assert.ok(reads>readsBeforeEmpty,'empty result must come from a fresh read');
   assert.equal(await form.count(),0);assert.equal(await retry.count(),0);
   // Stale historical tags cannot turn a closed job into a live dispute.
   assigned=[submitted,completed]; phase='empty';
   ws.at(-1).close({code:1001,reason:'synthetic review queue'});
   if(!mobile)await desk.getByRole('tab',{name:/Текущая работа/}).click();
   const reviewHeading=desk.getByRole('heading',{name:'Сданные работы на проверке · 1',exact:true});
   await reviewHeading.waitFor({timeout:11000});
   const review=reviewHeading.locator('..');
   await review.getByRole('link',{name:/6484.*Спор рассматривается/}).waitFor();
   assert.equal(await review.getByText(/6483|Ожидаем подтверждения клиента/).count(),0);
   assert.equal(await desk.getByText('Ждём ответа клиента · 1',{exact:true}).count(),0);
   if(mobile)assert.equal(await desk.getByRole('region',{name:'Активная заявка',exact:true}).count(),0);
   else {
     await desk.getByRole('heading',{name:'В работе сегодня · 0',exact:true}).waitFor();
     await desk.getByRole('button',{name:today+', записей: 0',exact:true}).click();
     assert.equal(await desk.getByRole('region',{name:'Записи на '+today}).getByRole('link').count(),0);
   }
   await review.scrollIntoViewIfNeeded();
   await shot('review');
   assigned=[submitted,waiting,active,completed];
   ws.at(-1).close({code:1001,reason:'synthetic mixed review queue'});
   const mixed=desk.getByRole('heading',{name:'Сданные работы на проверке · 2',exact:true}).locator('..');
   await mixed.getByRole('link',{name:/6485.*Ожидаем подтверждения клиента/}).waitFor({timeout:11000});
   assert.equal(await mixed.getByText(/6486|6483/).count(),0);
   if(mobile)await desk.getByRole('region',{name:'Активная заявка',exact:true}).getByRole('heading',{name:/6486/}).waitFor();
   else {
     await desk.getByRole('heading',{name:'В работе сегодня · 1',exact:true}).waitFor();
     await desk.getByRole('button',{name:today+', записей: 1',exact:true}).click();
     const events=desk.getByRole('region',{name:'Записи на '+today});
     await events.getByRole('link',{name:/6486/}).waitFor();
     assert.equal(await events.getByRole('link').count(),1);
   }
   if(mobile){
     const scope=desk.getByRole('group',{name:'Что ищем'});
     await scope.getByRole('button',{name:'Мои',exact:true}).click();
     // A prefixed number bypasses free-text hits in another row's address.
     const exact=async(query,id)=>{
       await search.fill(query);
       const links=results.getByRole('link');
       await links.first().waitFor({timeout:2000});
       assert.equal(await links.count(),1,query);
       assert.equal(await links.first().getAttribute('href'),'#/order/'+id,query);
     };
     for(const query of ['№6486','№ 6486','№\u00a06486','Учебный переулок','А123ВС47','A123BC47'])
       await exact(query,active.id);
     await search.fill('№64860');
     await results.getByText('Ничего не найдено. Проверьте номер или переключите фильтр.',{exact:true}).waitFor();
     assert.equal(await results.getByRole('link').count(),0);
     await scope.getByRole('button',{name:'История',exact:true}).click();
     for(const query of ['6483','№6483','№ 6483','№\u00a06483'])await exact(query,completed.id);
     console.log('PASS printed order number in assigned and archived mobile work search',role,width,height);
   }
   assert.deepEqual(unexpected,[]);
   console.log('PASS',role,width,height,JSON.stringify({reads,jobs,sockets:ws.length}));
  }finally{await c.close();}
 }));
}finally{await browser.close();}
