import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
async function run(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const dayAt=offset=>new Date(Date.now()+3*3600_000+offset*86400_000).toISOString().slice(0,10);
 let futureClosed=false,failSource=true;const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
 const metrics={role,width,height,writes,errors};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
  await ctx.addInitScript(m=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',m);localStorage.setItem('traksos.token','fixture-account-menu');},mode);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id,name:'Учебный пользователь',phone:'+79000000011',roles:[roleKey],owner_id:role==='driver'?'test-owner':null,
    ...(role==='master'||role==='tow'?{performer:{kind:role,availability:'offline'}}:{})});
   if(a==='/api/notifications/unread-count')return ok({count:0});
   if(a.startsWith("/api/services/"))return ok({name:"Учебная СТО",address:"Учебный адрес",closedToday:!futureClosed,
    ...(futureClosed?{bookingClosedDays:[dayAt(1)]}:{}),staff:{electric:"own"}});
   if(a==="/api/vehicles")return ok([{id,brand:"КамАЗ",model:"54901",plate:"Учебный №10"}]);
   if(a==="/api/me/mini-trailers")return ok({items:[]});
   if(a.startsWith("/api/orders/"))return failSource?r.fulfill({status:503,json:{error:"unavailable",message:"Учебный сбой"}}):ok({id:fixture,number:171,vehicleId:id,service:"tow"});
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const fixture='11111111-2222-4333-8444-000000000006';
  const route=base+'/#/services/'+id+'/book?need=electric';
  const submit=page.getByRole('button',{name:'Отправить запрос'});
  const dateField=page.locator('input[type=date]');
  const closed=page.getByText('Сегодня СТО закрыта. Выберите другой день.');
  const tomorrow=page.getByRole('button',{name:'Завтра',exact:true});
  await page.goto(route);
  await page.getByText('Учебный №10',{exact:true}).waitFor();
  await closed.waitFor();
  const day=await dateField.inputValue();
  assert.equal(await submit.isDisabled(),true);
  assert.equal(await dateField.getAttribute('aria-invalid'),'true');
  await tomorrow.click();assert.notEqual(await dateField.inputValue(),day);
  await closed.waitFor({state:'hidden'});assert.equal(await submit.isEnabled(),true);
  const sawFail=()=>page.waitForResponse(r=>r.url().includes('/api/orders/'+fixture)&&r.status()===503);
  for(const param of ['from','case']){
    failSource=true;
    await Promise.all([sawFail(),page.goto(route+'&'+param+'='+fixture)]);
    const retry=page.getByRole('button',{name:'Повторить загрузку заявки'});
    await retry.waitFor();
    assert.equal(await page.getByText(/По совету мастера|Запись по совету мастера/).count(),0);
    await tomorrow.click();
    const planned=await dateField.inputValue();
    const comment=page.getByPlaceholder('Что беспокоит');
    await comment.fill('Тестовый комментарий');
    await page.getByRole('button',{name:'Своим ходом',exact:true}).click();
    assert.equal(await submit.isDisabled(),true);
    if(shots)await page.screenshot({path:shots+'/'+role+'-'+width+'-'+param+'-retry.png',fullPage:true});
    failSource=false;
    await retry.click();
    if(param==='from')await page.getByText(/Запись по совету мастера/).waitFor();
    else await page.getByText(/Продолжение обращения №171/).waitFor();
    await retry.waitFor({state:'hidden'});
    assert.equal(await dateField.inputValue(),planned);
    assert.equal(await comment.inputValue(),'Тестовый комментарий');
    assert.equal(await page.getByRole('button',{name:'Своим ходом',exact:true}).getAttribute('aria-pressed'),'true');
    assert.equal(await submit.isEnabled(),true);
  }
  futureClosed=true;
  await page.goto(route);
  await page.getByText('Учебный №10',{exact:true}).waitFor();
  const closedTomorrow=page.getByRole('button',{name:'Завтра · закрыто',exact:true});
  await closedTomorrow.waitFor();
  assert.equal(await closedTomorrow.isDisabled(),true);
  const comment=page.getByPlaceholder('Что беспокоит');
  await comment.fill('Оставляем введённое после выбора даты');
  await dateField.fill(dayAt(1));
  assert.equal(await submit.isDisabled(),true);
  assert.equal(await dateField.getAttribute('aria-invalid'),'true');
  await page.getByText('На выбранную дату СТО закрыта. Выберите другой день.').waitFor();
  await dateField.fill(dayAt(2));
  assert.equal(await submit.isEnabled(),true);
  assert.equal(await comment.inputValue(),'Оставляем введённое после выбора даты');
  for(const [invalid,help] of [['','Выберите дату визита.'],[dayAt(-1),'Дата уже прошла. Выберите сегодня или более поздний день.']]){
    await dateField.fill(invalid);
    assert.equal(await submit.isDisabled(),true);
    const feedback=page.getByRole('status').filter({hasText:help});
    await feedback.waitFor();
    assert.equal(await dateField.getAttribute('aria-invalid'),'true');
    assert.equal(await dateField.getAttribute('aria-describedby'),await feedback.getAttribute('id'));
    assert.equal(await dateField.getAttribute('aria-label'),'Дата визита');
    assert.equal(await comment.inputValue(),'Оставляем введённое после выбора даты');
  }
  await dateField.fill(dayAt(2));
  assert.equal(await submit.isEnabled(),true);
  assert.equal(await dateField.getAttribute('aria-describedby'),null);
  assert.equal(await comment.inputValue(),'Оставляем введённое после выбора даты');
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log(role,width,height,'closed date, recommendation and case 503 recovery passed');
 }catch(e){console.error('Failed',role,width,height,metrics,String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}finally{await ctx.close();}
}
try{for(const role of ['owner','driver'])for(const [w,h] of [[1440,900],[390,844],[568,320]])await run(role,w,h);}finally{await browser.close();}
