import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { config } from '../server/src/config.ts';
import { createDb } from '../server/src/db/index.ts';
import { issueSandboxTicket } from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL;
const dbUrl=new URL(config.databaseUrl);
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'')||dbUrl.hostname!=='127.0.0.1'||
   dbUrl.pathname!=='/traksos_workdesk_sandbox'||!config.sandboxInstance||
   process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO!=='true')throw Error('Disposable localhost sandbox required');
async function api(method,path,token,body){
  const res=await fetch(base+path,{method,headers:{
    ...(token?{authorization:'Bearer '+token}:{}),
    ...(body===undefined?{}:{'content-type':'application/json'})
  },body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
  assert.ok(res.ok,method+' '+path+' HTTP '+res.status);
  return res.json();
}
const health=await api('GET','/api/health');
assert.equal(health.sandbox,true);assert.equal(health.db,true);
async function auth(role,audience){
  const {token}=await api('POST','/api/sandbox/exchange',null,{ticket:issueSandboxTicket(role,config.sandboxSharedSecret)});
  for(const kind of ['privacy',audience].filter(Boolean)){
    const doc=await api('GET','/api/offers/current/'+kind);
    if(doc?.id)await api('POST','/api/offers/'+doc.id+'/accept',token,{});
  }
  return {token,me:await api('GET','/api/me',token)};
}
const browser=await chromium.launch();
const db=await createDb(config.databaseUrl);
async function visit(user,mode,width,run){
  const context=await browser.newContext({viewport:{width,height:width===320?568:900},locale:'ru-RU',serviceWorkers:'block'});
  try{
    await context.addInitScript(({token,mode})=>{
      localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode',mode);
      Object.defineProperty(navigator,'geolocation',{configurable:true,value:{
        getCurrentPosition(_success,fail){fail({code:1,message:'Permission denied by test fixture'});}
      }});
    },{token:user.token,mode});
    const page=await context.newPage();const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    async function open(path){
      await page.goto(base+'/#/'+path,{waitUntil:'domcontentloaded'});
      await page.locator('.account-menu > summary').waitFor();
      const cookie=page.getByRole('button',{name:'Понятно',exact:true});
      if(await cookie.count()&&await cookie.first().isVisible())await cookie.first().click();
    }
    await run(page,open);
    assert.deepEqual(errors,[]);
  }finally{await context.close();}
}
try{
  const customer=await auth('client','client');
  const service=await auth('service','performer');
  const moderator=await auth('moderator');
  const center=await db.one('select id,name from service_centers where owner_id=$1',[service.me.id]);
  assert.ok(center);
  const others=await db.query('select id from service_centers where id<>$1 and verification=\'approved\' and not paused order by id',[center.id]);
  assert.ok(others.length>0,'sandbox has a second station');
  // Synthetic sandbox fixtures only, after the existing workdesk regression.
  await db.query("update service_centers set staff='{}'::jsonb, lat=null,lng=null");
  await db.query("update service_centers set staff='{\"electric\":\"own\"}'::jsonb,lat=59.934,lng=30.335 where id=$1",[center.id]);
  await db.query("update service_centers set staff='{\"electric\":\"invite\"}'::jsonb where id=$1",[others[0].id]);
  const car=await db.one('select id from vehicles where owner_id=$1 limit 1',[customer.me.id]);
  assert.ok(car);
  assert.equal((await api('GET','/api/services?need=hydraulics',customer.token)).length,0);
  assert.equal((await api('GET','/api/services?need=electric',customer.token)).length,2);
  const day=new Date(Date.now()+72*3600000).toISOString().slice(0,10);
  const book=()=>api('POST','/api/services/'+center.id+'/book',customer.token,{vehicleId:car.id,need:'electric',day,arrival:'self',time:'14:20'});
  for(const width of [320,1440]){
    const booking=await book();
    await api('POST','/api/base/bookings/'+booking.id+'/respond',service.token,{action:'clarify',q:'Учебный вопрос о свете'});
    await visit(customer,'client',width,async(p,open)=>{
      await open('services');
      await p.getByText('Местоположение недоступно',{exact:true}).waitFor();
      await p.getByRole('button',{name:'Выбрать район',exact:true}).click();
      const placeToggle=p.locator('button[aria-controls="sto-search-place-options"]');
      const placeChoices=p.locator('#sto-search-place-options');
      await placeChoices.getByRole('button',{name:'Центр СПб',exact:true}).click();
      await placeChoices.waitFor({state:'hidden'});
      assert.equal(await placeToggle.getAttribute('aria-expanded'),'false');
      assert.ok(await placeToggle.evaluate(el=>el===document.activeElement));
      await p.getByRole('button',{name:'15 км',exact:true}).click();
      await p.getByRole('button',{name:'Электрика',exact:true}).click();
      await p.getByText(/Найдено: 1 в радиусе 15 км · расстояние неизвестно: 1/).waitFor();
      await p.getByText('Расстояние неизвестно',{exact:true}).waitFor();
      await p.getByText('Делаем сами',{exact:true}).waitFor();
      await p.getByText('Приглашаем специалиста',{exact:true}).waitFor();
      await p.getByRole('button',{name:'Гидравлика',exact:true}).click();
      await p.getByRole('button',{name:'Показать все услуги',exact:true}).click();
      assert.equal(await p.getByRole('button',{name:'15 км',exact:true}).getAttribute('aria-pressed'),'true');
      const selectedPlace=p.locator('#sto-search-selected-place');
      await selectedPlace.waitFor();
      assert.equal((await selectedPlace.innerText()).trim(),'Центр СПб');
      assert.equal(await placeToggle.getAttribute('aria-expanded'),'false');
      await placeToggle.click();
      await placeChoices.waitFor({state:'visible'});
      const chosenDistrict=placeChoices.getByRole('button',{name:'Центр СПб',exact:true});
      await chosenDistrict.waitFor();
      assert.equal(await chosenDistrict.getAttribute('aria-pressed'),'true');
      await chosenDistrict.press('Escape');
      await placeChoices.waitFor({state:'hidden'});
      assert.equal(await placeToggle.getAttribute('aria-expanded'),'false');
      assert.ok(await placeToggle.evaluate(el=>el===document.activeElement));
      await p.getByRole('button',{name:'Электрика',exact:true}).click();
      await p.locator('a[href^="#/services/'+center.id+'?"]').click();
      await p.getByRole('link',{name:'Записаться',exact:true}).click();
      await p.getByRole('button',{name:'Электрика',exact:true}).and(p.locator('[aria-pressed="true"]')).waitFor();
      await open('booking/'+booking.id);
      await p.getByPlaceholder('Ответ сервису').fill('Учебный ответ клиента');
      await p.getByRole('button',{name:'Ответить',exact:true}).click();
      await p.getByText('Ответ передан, ждём подтверждения СТО',{exact:true}).waitFor();
      await p.getByText('Вопрос: Учебный вопрос о свете',{exact:true}).waitFor();
      await p.getByText('Ваш ответ: Учебный ответ клиента',{exact:true}).waitFor();
      await api('POST','/api/base/bookings/'+booking.id+'/respond',service.token,{action:'accept',time:'15:10'});
      await open('booking/'+booking.id);
      await p.getByText(/Сервис ждёт вас · .*15:10/).waitFor();
      await p.getByRole('link',{name:'Маршрут в Яндекс Картах',exact:true}).waitFor();
      await p.getByRole('button',{name:'Отменить запись',exact:true}).click();
      await p.getByRole('button',{name:'Оставить запись',exact:true}).click();
      assert.equal((await api('GET','/api/bookings/'+booking.id,customer.token)).status,'expected');
      await p.getByRole('button',{name:'Отменить запись',exact:true}).click();
      await p.getByRole('button',{name:'Да, отменить',exact:true}).click();
      await p.getByRole('button',{name:'Да, отменить',exact:true}).waitFor({state:'hidden'});
      assert.equal((await api('GET','/api/bookings/'+booking.id,customer.token)).status,'cancelled');
      const invoice=await book();
      await api('POST','/api/base/bookings/'+invoice.id+'/respond',service.token,{action:'accept'});
      await api('POST','/api/base/bookings/'+invoice.id+'/status',service.token,{status:'arrived'});
      await api('POST','/api/base/bookings/'+invoice.id+'/ready',service.token,{works:['Электрика']});
      await api('POST','/api/base/bookings/'+invoice.id+'/invoice',service.token,{amount:100000});
      await open('booking/'+invoice.id);
      await p.getByRole('button',{name:'Всё верно',exact:true}).click();
      await p.getByRole('button',{name:'Назад к сверке',exact:true}).click();
      await p.getByRole('button',{name:'Всё верно',exact:true}).click();
      await p.getByRole('button',{name:'Не согласен',exact:true}).click();
      await p.getByRole('button',{name:'Открыть спор',exact:true}).waitFor();
      await p.getByRole('button',{name:'Назад',exact:true}).click();
      await p.getByRole('button',{name:'Всё верно',exact:true}).click();
      const confirm=p.getByRole('button',{name:'Подтвердить работы',exact:true});
      assert.ok(await confirm.isEnabled());
      const path='/api/bookings/'+invoice.id+'/confirm';
      const acknowledgement=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.request().method()==='POST');
      const confirmed=p.locator('.banner').getByText('Работы подтверждены',{exact:true});
      assert.equal(await confirmed.count(),0,'future timeline caption is not confirmation');
      await confirm.click();
      const response=await acknowledgement;
      assert.equal(response.status(),200);
      await confirmed.waitFor();
      await p.getByText('Платёж ожидает подтверждения в TrakSOS.',{exact:false}).waitFor();
      const done=await api('GET','/api/bookings/'+invoice.id,customer.token);
      assert.equal(done.status,'closed');assert.equal(done.reviewStars,null);
      assert.equal(done.paymentStatus,'awaiting_payment');
    });
    await visit(moderator,'moderator',width,async(p,open)=>{
      await open('profile');
      assert.equal(await p.getByRole('button',{name:'Кабинет администратора',exact:true}).count(),0);
      const change=p.getByRole('button',{name:'Сменить пароль',exact:true});
      assert.equal(await change.getAttribute('aria-expanded'),'false');
      await change.click();
      assert.equal(await p.getByRole('button',{name:'Скрыть смену пароля',exact:true}).getAttribute('aria-expanded'),'true');
      await p.locator('#profile-password-panel').waitFor();
      await open('offer/privacy');
      await p.locator('.tr-inner-hero h1').getByText('Политика персональных данных',{exact:true}).waitFor();
    });
    console.log('PASS 12 STO catalog/booking/profile UX criteria',width);
  }
}finally{await browser.close();await db.close();}
