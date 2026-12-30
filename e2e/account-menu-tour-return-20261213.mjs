import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://header-menu-test.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const baseline=process.env.QA_MENU_BASELINE==='1';
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 owner:['client','client'],driver:['driver','client'],master:['master','performer'],tow:['tow','performer'],
 service:['service','service'],insurer:['insurer','insurer'],inspection:['inspection_operator','inspection'],
 courier:['courier','courier'],moderator:['moderator','moderator'],admin:['admin','admin'],
};
const guidance={
 moderator:["Очередь решений","Открывайте карточку, проверяйте факты обеих сторон, сохраняйте основание решения и способ оспорить."],
 driver:["Помощь для вашей машины","Выберите проблему или SOS. Если сумма выше лимита, её подтверждает владелец."],
 tow:["Ваши эвакуации","Сверьте возможность перевозки, стоимость и маршрут до принятия новой заявки."],
 service:["Рабочий стол СТО","Здесь новые обращения, машины в ремонте и финансы. Каждая смета согласуется с клиентом."],
 insurer:["Страхование по разделам","Запросы, техосмотры, финансы и настройки отделены друг от друга."],
 inspection:["Технические осмотры","Здесь учёт назначенных запросов. Отметка статуса — не выдача диагностической карты."],
 courier:["Мои доставки","На рабочем столе откройте назначенную доставку, проверьте адрес и статус. Экскурсия не принимает рейс и не меняет статус."],
};
const result=[];
async function run(role,width,height){
 const touch=width<900,[roleKey,mode]=roles[role];
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(touch?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],id='11111111-2222-4333-8444-000000000001';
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
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const menu=page.locator('header details.account-menu'),open=menu.locator(':scope > summary');
  const panel=menu.locator('nav[aria-label="Все разделы кабинета"]');
  const group=k=>panel.locator('details[data-group="'+k+'"]');
  const action=k=>group(k).locator(':scope > summary');
  await page.goto(base+'/#/profile');
  await open.waitFor();
  const historyLength=await page.evaluate(()=>history.length);
  const closed=()=>page.waitForFunction(()=>!document.querySelector('header details.account-menu')?.open);
  const triggerFocused=()=>page.waitForFunction(()=>{
    const x=document.querySelector('header details.account-menu > summary');
    return document.activeElement===x&&x.getClientRects().length;
  });
  const kick=async ()=>{
   await open.press('Enter');await panel.waitFor();
   if(!(await group('guidance').evaluate(e=>e.open)))await action('guidance').press('Enter');
   const tour=panel.getByRole('button',{name:'Показать, где какие кнопки',exact:true});await tour.waitFor();await tour.press('Enter');
   const dialog=page.getByRole('dialog',{name:'Короткая экскурсия по кабинету'});await dialog.waitFor();
   return dialog;
  };
  await open.press('Enter');await panel.waitFor();await action('settings').press('Enter');
  const current=group('settings').locator('a[href="#/profile"]');await current.waitFor();
  await current.press('Enter');await closed();await triggerFocused();
  assert.equal(new URL(page.url()).hash,'#/profile');
  assert.equal(await page.evaluate(()=>history.length),historyLength);
  let dialog=await kick();
  if(guidance[role]){
   const [heading,description]=guidance[role];
   await dialog.getByRole('heading',{name:'Это ваш TrakSOS',exact:true}).waitFor();
   await dialog.getByRole('button',{name:'Дальше',exact:true}).press('Enter');
   await dialog.getByRole('heading',{name:heading,exact:true}).waitFor();
   await dialog.getByText(description,{exact:true}).waitFor();
   assert.equal(new URL(page.url()).hash,'#/profile');
  }
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});await triggerFocused();await closed();
  dialog=await kick();await dialog.getByRole('button',{name:'Закрыть',exact:true}).click();
  await dialog.waitFor({state:'hidden'});await triggerFocused();await closed();
  if(shots&&[390,1440].includes(width))await page.screenshot({path:shots+'/'+role+'-'+width+'-focused.png'});
  await open.press('Enter');await panel.waitFor();await action('documents').press('Enter');
  const privacy=group('documents').getByRole('link',{name:'Политика персональных данных',exact:true});
  await privacy.waitFor();await privacy.press('Enter');await page.waitForURL('**/#/offer/privacy');await closed();
  assert.equal(await page.evaluate(()=>history.length),historyLength+1);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS current link, Escape, Close, different route',role,width,height);
  if(guidance[role])console.log(`PASS ${role} role tour guidance and return without writes`,width,height);
 }catch(e){console.error('Failed',role,width,height,metrics,String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}finally{await ctx.close();}
}
try{
 for(const role of ['owner','master','admin','moderator','driver','tow','service','insurer','inspection','courier'])for(const [w,h] of [[1440,900],[390,844],[568,320]])await run(role,w,h);
}finally{await browser.close();}
