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
try{for(const [width,height] of [[1440,900],[390,844],[568,320]]){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-face');});
  await ctx.routeWebSocket('**/ws?*',()=>{});
  const mutations=[],errors=[],unexpected=[];let reads=0;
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
    if(a===url){reads++;return ok({id,number:8,orderId:actor,orderNumber:17,clientId:actor,performerId:performer,defect:'Учебное описание',requestedRemedy:'assessment',status:'decision_recorded',appealCount:1,events});}
    if(a.startsWith('/api/'))return ok([]);
    const p=resolve(root,a==='/'?'index.html':'.'+a);if(!p.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:p,contentType:mime[extname(p)]}).catch(()=>r.fulfill({status:404}));
  });
  const page=await ctx.newPage();page.setDefaultTimeout(7500);page.on('pageerror',e=>errors.push(String(e)));
  await page.goto(origin+'/#/warranty/'+id);
  for(const name of ['Начата проверка','Ответ исполнителя','Не согласен с претензией','Учебный ответ исполнителя.','Первое решение','Обжалование','Повторное решение'])
   await page.getByText(name,{exact:true}).waitFor();
  const field=page.getByRole('textbox',{name:'Пояснение',exact:true});const submit=page.getByRole('button',{name:'Добавить доказательство'});
  const initialReads=reads;
  await field.fill('Учебное доказательство');await submit.click();
  await page.getByText('Запись отклонена. Проверьте поля и повторите отправку.',{exact:true}).waitFor();
  assert.equal(await field.inputValue(),'Учебное доказательство');assert.equal(await submit.isEnabled(),true);
  assert.equal(reads,initialReads);assert.equal(mutations.length,1);
  await field.fill('Уточнённое учебное доказательство');await submit.click();
  await page.getByText('Результат отправки не подтверждён.',{exact:true}).waitFor();
  assert.equal(await field.inputValue(),'Уточнённое учебное доказательство');
  assert.equal(await submit.isDisabled(),true);assert.equal(mutations.length,2);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  console.log(width,height,'timeline + refused 400 + uncertain 503 passed');
 }finally{await ctx.close();}
}}finally{await browser.close();}
