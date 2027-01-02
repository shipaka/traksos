import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const origin='http://offers-fixture.invalid';
const buildRev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const dirs=[process.env.QA_WEB_DIST??'web/dist','web/public'].map(x=>resolve(x));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const entries=role=>[
 {order_id:'bid-1',brand:'Scania',number:9131,is_sos:true},
 {order_id:'bid-2',brand:'Volvo',number:9132,is_sos:false},
 {order_id:'bid-3',brand:'КамАЗ',number:9133,is_sos:true},
].map((x,i)=>({...x,service:role==='tow'?'tow':'electric',description:'Учебный отклик '+(i+1),address:'Учебный адрес',distance_km:8,limits:{usual:150000,floor:130000,ceil:195000}}));
const cases=process.env.QA_ROLE?[process.env.QA_ROLE]:['master','tow'];
try{for(const role of cases)for(const [w,h,surface,motion] of [[1440,900,'pc','no-preference'],[980,780,'desktop-touch','reduce'],[390,844,'mobile','reduce'],[320,568,'mobile','no-preference'],[568,320,'mobile','reduce']]){
 const ctx=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:motion,...(surface==='pc'?{}:{isMobile:true,hasTouch:true,userAgent:surface==='mobile'?devices['Pixel 7'].userAgent:undefined})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 const items=entries(role);
 let stage='start', rows=items, ws, availability='normal';const reads=[],writes=[],errors=[];
 let release;let gate=null;
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.token','qa-work-only');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
  await ctx.routeWebSocket('**/ws?*',s=>{ws=s;});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({json,status});
   if(u.origin!==origin)return r.abort();
   if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return j({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(a);return r.abort();}
   if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:buildRev});
   const profile={kind:role,line_status:'online',verification:'approved',paused:availability==='paused',extras:{vacation:availability==='vacation'}};
   if(a==='/api/me')return j({id:'fixture-master',name:'Учебный мастер',roles:[role],performer:profile});
   if(a==='/api/performer/profile')return j(profile);
   if(a==='/api/orders')return j(availability==='normal'?[{id:'active-fixture',number:5151,status:'accepted',service:'electric',address:'Учебная активная работа'}]:[]);
   if(a==='/api/performer/auctions'){const current=stage;reads.push(current);if(gate&&current==='pending')await gate;return current==='fail'?j({error:'fixture',message:'Учебная ошибка очереди'},503):j(rows);}
   if(a==='/api/performer/balance')return j({to_pay:0,cash_debt:0});
   if(a.startsWith('/api/'))return j([]);
   for(const root of dirs){
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))continue;
    try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
   }
   return r.fulfill({status:404,body:''});
  });
  const old=p.getByText('Учебный отклик 1',{exact:false}).first();
  const survivor=p.getByText('Учебный отклик 2',{exact:false}).first();
  const retry=p.getByRole('button',{name:surface==='mobile'?'Повторить загрузку предложений':'Обновить',exact:true}).first();
  const focus=()=>p.evaluate(()=>[document.activeElement?.tagName,String(document.activeElement?.textContent??'').trim().slice(0,55)]);
  await p.goto(origin+'/#/work');
  if(surface==='mobile'){
   await p.getByRole('button',{name:/Новые вызовы/}).first().click();
   // This navigation deliberately focuses the results region in a layout effect.
   // Do not place the user's keyboard focus until that earlier action has settled.
   await p.waitForFunction(()=>document.activeElement?.id==='work-mobile-incoming-results');
  }else await p.getByRole('tab',{name:/Новые предложения/}).click();
  await old.waitFor();
  await survivor.waitFor();
  assert.match(await p.locator('main').innerText(),surface==='mobile'?/5151/:/Текущая работа · 1/);
  const offerAction=p.getByRole('button',{name:/Беру за/}).first();
  await offerAction.focus();
  assert.ok(await offerAction.evaluate(e=>document.activeElement===e),'the initial focus must be the exact offer action');
  for(let i=0;!ws&&i<70;i++)await p.waitForTimeout(100);
  assert.ok(ws,'fixture WebSocket attached');
  if(process.env.QA_SCREENSHOTS&&role==='master'&&(w===1440||w===390))await old.screenshot({path:'shots/'+w+'-before.jpg',type:'jpeg',quality:45});
  const notify=()=>ws.send(JSON.stringify({type:'auction',orderId:'bid-1'}));
  stage='fail';const failing=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/performer/auctions'&&r.status()===503);
  notify();await failing;
  await p.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  await p.waitForTimeout(250);
  const oldVisible=await old.isVisible(), retryVisible=await retry.isVisible(), failureFocus=await focus();
  const staleEnabled=oldVisible&&await p.getByRole('button',{name:/Беру за/}).first().isEnabled().catch(()=>false);
  if(process.env.QA_SCREENSHOTS&&role==='master'&&(w===1440||w===390)){
    if(oldVisible)await old.scrollIntoViewIfNeeded();
    else if(retryVisible)await retry.scrollIntoViewIfNeeded();
    await p.screenshot({path:'shots/'+w+'-failed.jpg',type:'jpeg',quality:45});
  }
  assert.equal(oldVisible,false);assert.equal(staleEnabled,false);assert.equal(retryVisible,true);
  assert.deepEqual(failureFocus,await retry.evaluate(e=>[e.tagName,e.textContent.trim()]));
  stage='recover';rows=[items[1]];
  const recovery=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/performer/auctions'&&r.status()===200);
  if(retryVisible){await retry.focus();await retry.press('Enter');}else notify();
  await recovery;
  
  await survivor.waitFor();await old.waitFor({state:'hidden'});
  if(process.env.QA_SCREENSHOTS&&role==='master'&&(w===1440||w===390))await survivor.screenshot({path:'shots/'+w+'-restored.jpg',type:'jpeg',quality:45});
  assert.notEqual((await focus())[0],'BODY');
  assert.match((await focus())[1],/9132|Новые предложения/);
  const external=surface==='mobile'?p.getByRole('link',{name:/Мой рейтинг/}).first():p.getByRole('tab',{name:/Текущая работа/});
  await external.focus();const outsideState=await focus();
  stage='fail';const outsideFail=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/performer/auctions'&&r.status()===503);
  notify();await outsideFail;await retry.waitFor();
  assert.deepEqual(await focus(),outsideState,'a background failure must not pull focus away');
  assert.equal(await survivor.isVisible(),false);
  gate=new Promise(r=>{release=r});stage='pending';rows=[];
  const pendingRequest=p.waitForRequest(r=>new URL(r.url()).pathname==='/api/performer/auctions');
  const emptyDone=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/performer/auctions'&&r.status()===200);
  await retry.press('Enter');await pendingRequest;
  await external.focus();const movedDuringRetry=await focus();
  release();await emptyDone;await retry.waitFor({state:'hidden'});
  assert.deepEqual(await focus(),movedDuringRetry,'a completed retry must not steal focus');
  if(surface!=='mobile')assert.ok(await p.getByRole('status').filter({hasText:'Новых предложений пока нет.'}).isVisible());
  else assert.match(await p.locator('#work-mobile-incoming-results').innerText(),/Ничего не найдено/);
  stage='lost';rows=[];
  const lostRead=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/performer/auctions'&&r.status()===200);
  ws.send(JSON.stringify({type:'order',orderId:'bid-2',status:'lost'}));await lostRead;
  const lostToast=p.locator('.toast').filter({hasText:/^По заявке выбран другой исполнитель$/});await lostToast.waitFor();
  assert.equal(await lostToast.innerText(),'По заявке выбран другой исполнитель');
  assert.equal(await p.locator('.toast').filter({hasText:/^Клиент выбрал другого исполнителя$/}).count(),0);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS lost offer announcement does not attribute customer rejection',role,w,h);
  if(surface==='mobile')for(const [state,label] of [['paused','ПРИЁМ ЗАЯВОК НА ПАУЗЕ'],['vacation','В ОТПУСКЕ']]){
   availability=state;stage='recover';rows=[];
   await p.reload();
   const empty=p.getByRole('region',{name:'Нет текущих работ'});
   await empty.getByRole('heading',{name:'Новые заявки приостановлены'}).waitFor();
   assert.ok(await empty.getByText(label,{exact:true}).isVisible());
   assert.equal(await empty.getByText('Ожидаем подходящий вызов',{exact:true}).count(),0);
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({role,w,h,surface,motion,reads,focusAfterFailure:true,focusAfterRetry:true,noSteal:true,empty:true,recovered:true,layout:await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1)}));
 }catch(e){console.log('FAILSTATE',w,reads,errors,await p.locator('main').first().innerText().then(x=>x.slice(0,3200)).catch(()=>''));throw e;}finally{await ctx.close();}
}}finally{await b.close();}
