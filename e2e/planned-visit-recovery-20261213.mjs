import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://127.0.0.1:38339',root=resolve('web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']}:{});
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const localDay=n=>new Date(Date.now()+n*86400000).toISOString().slice(0,10);
const start=localDay(3)+'T18:00',end=localDay(3)+'T19:00';
const api='/api/planned-visits/intents';
const widths=[[320,568,true],[390,844,true],[568,320,true],[1440,900,true],[390,844,false]];
try{
 for(const [width,height,pilot] of widths){
  const touch=width<900;
  const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await ctx.newPage();p.setDefaultTimeout(9000);
  const errors=[],writes=[],queries=[];let vehicleReads=0,decision=false,invalid=0,holdRecovery=false;
  let releaseRecovery;const recoveryGate=new Promise(r=>{releaseRecovery=r;});
  try{
   p.on('pageerror',e=>errors.push(String(e)));
   await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','planned-test-fixture');});
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const rq=r.request(),u=new URL(rq.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({status,json});
    if(u.origin!==base)return r.abort();
    if(rq.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
    if(rq.method()==='POST'&&a===api){
     const payload=rq.postDataJSON();writes.push({a,payload});
     if(writes.filter(w=>w.a===api).length===1)return j({error:'bad_planned_time',message:'Сервер отклонил интервал'},400);
     if(writes.filter(w=>w.a===api).length===2){holdRecovery=true;return j({error:'temporary',message:'Ответ не получен'},503);}
     return j({kind:'planned_intent',id:id(70),status:'awaiting_owner',version:1});
    }
    if(rq.method()==='POST'&&a===api+'/'+id(51)+'/decision'){
     writes.push({a,payload:rq.postDataJSON()});decision=true;return r.abort('connectionreset');
    }
    if(rq.method()!=='GET'){invalid++;return r.abort();}
    if(a==='/api/me')return j({id:id(1),name:'Учебный владелец',roles:['client'],phone:'+79990000001',plannedVisitPilotEnabled:pilot,owner_id:null});
    if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/client/calendar')return j({from:u.searchParams.get('from'),to:u.searchParams.get('to'),items:[],truncated:false,maintenanceDates:{items:[],truncated:false}});
    if(a==='/api/notifications/unread-count')return j({count:0});
    if(a==='/api/vehicles'){vehicleReads++;return vehicleReads===1?j({error:'retry',message:'Временная ошибка HTTP 503'},503):j([{id:id(2),brand:'DAF',model:'XF',plate:'Учебный'}]);}
    if(a===api){
      const page=Number(u.searchParams.get('page'));queries.push(page);
      if(holdRecovery){holdRecovery=false;await recoveryGate;}
      const item=n=>({id:id(n),vehicle_id:id(2),brand:'DAF',model:'XF',service:'diag',starts_at:localDay(3)+'T15:00:00Z',ends_at:localDay(3)+'T16:00:00Z',status:decision&&n===51?'owner_allowed':'awaiting_owner',version:decision&&n===51?2:1,submitted_by_me:true,requested_start_passed:false});
      return j({kind:'planned_intents',page,pageSize:30,hasMore:page===1,items:page===1?Array.from({length:30},(_,i)=>item(i+3)):[item(51)]});
    }
    if(a.startsWith('/api/'))return j([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
   });
   await p.goto(base+'/#/orders/calendar/'+localDay(1));
   const calendar=p.getByRole('region',{name:'Календарь заявок',exact:true});await calendar.waitFor();
   const panel=p.getByRole('region',{name:'Плановые обращения',exact:true});
   if(!pilot){assert.equal(await panel.count(),0);assert.equal(queries.length,0);continue;}
   await panel.waitFor();
   assert.ok(await calendar.evaluate(e=>Boolean(e.compareDocumentPosition(document.querySelector('[aria-label="Плановые обращения"]'))&Node.DOCUMENT_POSITION_FOLLOWING)));
   const car=panel.getByLabel('Машина',{exact:true}), retry=panel.getByRole('button',{name:'Повторить загрузку машин',exact:true});
   const from=panel.getByLabel('Начало желаемого интервала (МСК)',{exact:true}),to=panel.getByLabel('Конец желаемого интервала (МСК)',{exact:true});
   await retry.waitFor();await from.fill(start);await to.fill(localDay(3)+'T17:00');
   await panel.getByText('Конец интервала должен быть позже начала.',{exact:true}).waitFor();assert.equal(await to.getAttribute('aria-invalid'),'true');
   await to.fill(end);await retry.press('Enter');
   await car.locator('option[value="'+id(2)+'"]').waitFor({state:'attached'});
   assert.equal(await car.evaluate(e=>document.activeElement===e),true);
   assert.equal(await from.inputValue(),start);assert.equal(await to.inputValue(),end);
   await car.selectOption(id(2));const send=panel.getByRole('button',{name:'Сохранить предварительное обращение',exact:true});
   await send.press('Enter');await panel.getByText(/Обращение не сохранено\. Исправьте данные/).waitFor();
   await p.waitForFunction(()=>!document.querySelector('[aria-label="Плановые обращения"] fieldset').disabled);
   assert.equal(await from.inputValue(),start);assert.equal(await car.inputValue(),id(2));
   await to.fill(localDay(3)+'T19:15');await send.press('Enter');
   const resend=panel.getByRole('button',{name:'Повторить тот же запрос',exact:true});
   await resend.waitFor();
   try{
    assert.equal(await from.isDisabled(),true);assert.equal(await resend.isDisabled(),true);
    assert.equal(writes.length,2,'Readback must not automatically repeat POST');
   }finally{releaseRecovery();}
   await panel.locator('button[type=submit]:enabled').and(resend).waitFor();
   await resend.press('Enter');
   await panel.getByText('Предварительное обращение сохранено. Выезд ещё не согласован.',{exact:true}).waitFor();
   assert.notEqual(writes[0].payload.requestKey,writes[1].payload.requestKey);
   assert.deepEqual(writes[1].payload,writes[2].payload);
   const more=panel.getByRole('button',{name:'Далее',exact:true});
   await more.press('Enter');
   await panel.getByText('Страница 2',{exact:true}).waitFor();
   assert.equal(await panel.getByRole('heading',{name:'Мои плановые обращения',exact:true}).evaluate(e=>document.activeElement===e),true);
   await panel.getByRole('button',{name:'Разрешить планирование',exact:true}).press('Enter');
   await panel.getByText(/Обращение изменилось на сервере.*Прежнее решение больше не отправляется/).waitFor();
   assert.equal(await panel.getByRole('button',{name:'Повторить то же решение',exact:true}).count(),0);
   assert.deepEqual(writes[3].payload,{version:1,allow:true});assert.equal(writes.length,4);assert.equal(invalid,0);assert.deepEqual(errors,[]);
   if(process.env.QA_SHOTS&&[320,1440].includes(width))await p.screenshot({path:process.env.QA_SHOTS+'/'+width+'.png'});
   console.log('PASS calendar first; vehicle retry and draft/focus; interval; definitive rejection; exact 503 retry; page focus; decision readback',width,height);
  }catch(e){console.error({url:p.url(),vehicleReads,writes,invalid,errors,body:(await p.locator('[aria-label="Плановые обращения"]').innerText().catch(()=>'' )).slice(0,2000),selectHTML:await p.locator('[aria-label="Плановые обращения"] select').first().evaluate(s=>s.outerHTML).catch(()=>null)});throw e;}finally{await ctx.close();}
 }
}finally{await browser.close();}
