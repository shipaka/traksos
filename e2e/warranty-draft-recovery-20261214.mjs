import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const origin='http://warranty-qa.invalid';
const actor='11111111-2222-4333-8444-000000000001',id='11111111-2222-4333-8444-000000000002',performer='11111111-2222-4333-8444-000000000003';
const url='/api/warranty-claims/'+id;
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const date='2026-12-13T10:00:00Z';
const events=[
 {event:'review_started',actorRole:'staff',createdAt:date,data:{}},
 {event:'performer_responded',actorId:performer,actorRole:'performer',createdAt:date,data:{position:'contest_fault',note:'Учебный ответ исполнителя.'}},
 {event:'decision_recorded',actorRole:'staff',createdAt:date,data:{decision:'not_fault',note:'Учебное решение.'}},
 {event:'decision_appealed',actorId:actor,actorRole:'customer',createdAt:date,data:{reason:'Учебная апелляция.'}},
 {event:'decision_recorded',actorRole:'staff',createdAt:date,data:{decision:'needs_external_review',note:'Учебная повторная проверка.'}}
];
try{for(const [width,height] of [[1440,900],[390,844],[320,568],[568,320]]){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-face');});
  let socket;await ctx.routeWebSocket("**/ws?*",ws=>{socket=ws;});
  const mutations=[],errors=[],unexpected=[];let reads=0,readStatus=200,wrongCase=false,readGate=null,readStarted=null;
  await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==origin)return r.abort();
    const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()==='POST'&&a===url+'/evidence'){
      mutations.push(q.postDataJSON());
      return r.fulfill({status:mutations.length===1?400:503,json:{error:'fixture',message:'Учебный ответ сервера'}});
    }
    if(q.method()!=='GET'){unexpected.push(q.method()+' '+a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/me')return ok({id:actor,name:'Учебный владелец',roles:['client']});
    if(a==='/api/notifications/unread-count')return ok({count:0});
    if(a===url){reads++;if(readGate){readStarted();await readGate;}if(readStatus!==200)return r.fulfill({status:readStatus,json:{error:"unavailable",message:"Учебный временный отказ"}});return ok({id:wrongCase?performer:id,number:8,orderId:actor,orderNumber:17,clientId:actor,performerId:performer,defect:wrongCase?'Чужая карточка — скрыть':'Учебное описание',requestedRemedy:'assessment',status:'decision_recorded',appealCount:1,events});}
    if(a.startsWith('/api/'))return ok([]);
    const p=resolve(root,a==='/'?'index.html':'.'+a);if(!p.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:p,contentType:mime[extname(p)]}).catch(()=>r.fulfill({status:404}));
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(origin+'/#/warranty/'+id);
  const field=page.getByRole('textbox',{name:'Пояснение',exact:true});
  await field.waitFor();await page.waitForTimeout(300);assert.ok(socket);
  const retry=page.getByRole('button',{name:'Повторить загрузку претензии'});
  const memo=page.getByText('Черновик не отправлен. Вернём текст после проверки этой претензии; не закрывайте страницу.',{exact:true});
  for(const status of [503,408,429,403,404,200]){
    const transient=[503,408,429].includes(status);
    const value='Учебный черновик '+status+'. Без отправки.';
    await field.fill(value);
    readStatus=status;wrongCase=status===200;
    const fetchError=page.waitForResponse(r=>r.url().endsWith(url)&&r.status()===status);
    socket.send(JSON.stringify({type:'warranty',claimId:id}));await fetchError;
    await retry.waitFor();assert.equal(await field.count(),0);
    assert.equal(await page.getByText('Учебное описание',{exact:true}).count(),0);
    if(transient)await memo.waitFor();else assert.equal(await memo.count(),0);
    assert.equal(await page.getByText('Чужая карточка — скрыть',{exact:true}).count(),0);
    assert.equal(await page.evaluate(text=>[localStorage,sessionStorage].some(s=>Object.keys(s).some(k=>String(s.getItem(k)).includes(text))),value),false);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(status===503){
      const anotherFailure=page.waitForResponse(r=>r.url().endsWith(url)&&r.status()===503);
      await retry.focus();await retry.press('Enter');await anotherFailure;
      await retry.waitFor();await memo.waitFor();
      await page.waitForFunction(()=>document.activeElement?.textContent==='Повторить загрузку претензии');
      assert.equal(await field.count(),0);
    }
    readStatus=200;wrongCase=false;
    await retry.focus();await retry.press('Enter');await field.waitFor();
    assert.equal(await field.inputValue(),transient?value:'');
    const target=transient?field:page.getByRole('heading',{name:'Претензия №8'});
    assert.equal(await target.evaluate(node=>document.activeElement===node),true);
  }
  // Changing focus while the user's retry is pending must win over the old intent.
  await field.fill('Учебный текст до смены фокуса.');
  readStatus=503;
  socket.send(JSON.stringify({type:'warranty',claimId:id}));
  await retry.waitFor();
  readStatus=200;
  let releaseRead;
  readGate=new Promise(resolveRead=>{releaseRead=resolveRead;});
  const readInFlight=new Promise(observed=>{readStarted=observed;});
  try{
    await retry.focus();await retry.press('Enter');
    await readInFlight;
    await page.evaluate(()=>{
      const marker=document.createElement('button');
      marker.id='fixture-external-focus';
      marker.textContent='Другое независимое действие';
      document.body.append(marker);
      marker.focus();
    });
  }finally{releaseRead();readGate=null;readStarted=null;}
  await field.waitFor();
  assert.equal(await field.inputValue(),'Учебный текст до смены фокуса.');
  assert.equal(await page.evaluate(()=>document.activeElement?.id),'fixture-external-focus');
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);assert.deepEqual(mutations,[]);
  console.log(width,height,'503, 408 and 429 restore current-session draft; 403, 404 and 200 wrong-case do not restore; no writes or storage');
 }finally{await ctx.close();}
}}finally{await browser.close();}
