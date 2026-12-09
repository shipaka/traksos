// TrakSOS insurance/inspection partner workflow. Local CI only; synthetic accounts.
import { chromium, devices } from 'playwright';
import { mkdir } from 'node:fs/promises';
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const ROOT = new URL(BASE);
if (!['localhost','127.0.0.1'].includes(ROOT.hostname)) throw new Error('Insurance E2E is restricted to local development');
const OUT = process.env.SHOTS_DIR ?? 'e2e/shots/insurance';
await mkdir(OUT, { recursive: true });
async function api(method,path,body,token,status=200) {
  const r=await fetch(BASE+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await r.json().catch(()=>null);
  if(r.status!==status) throw Error(method+' '+path+': expected '+status+' got '+r.status+' '+JSON.stringify(data));
  return data;
}
const assert=(ok,msg)=>{if(!ok)throw Error(msg)};
async function acceptPendingOffers(page,token,activeMode) {
  const response=await fetch(BASE+'/api/me/offers',{headers:{authorization:'Bearer '+token}});
  if(!response.ok) throw Error('Could not read pending offer status');
  const offers=await response.json();
  // API lists all roles on a multi-role account, but the UI only prompts
  // for documents required by the currently opened workspace.
  const applicable={owner:['client'],client:['client'],insurer:['insurer'],admin:[]};
  for (const item of offers.filter(x=>x.current && !x.accepted &&
    (x.audience==='privacy' || applicable[activeMode]?.includes(x.audience)))) {
    const dialog=page.getByRole('dialog',{name:item.name});
    await dialog.waitFor({state:'visible',timeout:15000});
    await dialog.locator('input[type=checkbox]').check();
    await dialog.getByRole('button',{name:'Принимаю'}).click();
    await dialog.waitFor({state:'detached',timeout:15000});
  }
}

async function register(phone,accountType) {
  const {devCode}=await api('POST','/api/auth/code',{phone,accountType});
  assert(/^\d{4}$/.test(devCode??''),'Dev-only code required in local CI');
  return api('POST','/api/auth/verify',{phone,code:devCode,accountType,password:'CI-Insurance-Test-2026!'});
}
const [owner,partner,outsider]=await Promise.all([
  register('+79990000651','owner'),
  register('+79990000652','insurer'),
  register('+79990000653','owner')
]);
const admin=await api('POST','/api/auth/login',{phone:'+79990000001',password:'TrakSOS-Test-2026!'});
assert(admin.user.roles.includes('admin'),'Admin role not present');
const policy=await api('GET','/api/admin/insurance-access',undefined,admin.token);
assert(policy.registrationOpen===false,'Insurer registration must be closed by default');
assert(policy.registeredCount>=1,'Initial insurer not recorded');
await api('GET','/api/admin/insurance-access',undefined,partner.token,403);
await api('PUT','/api/admin/settings/insurancePartners',{registrationOpen:true},partner.token,403);
await api('PUT','/api/admin/settings/insurancePartners',{registrationOpen:'yes'},admin.token,400);
if(policy.primaryConfigured) {
  await api('PUT','/api/admin/settings/insurancePartners',{registrationOpen:true},admin.token);
  const enabled=await api('GET','/api/admin/insurance-access',undefined,admin.token);
  assert(enabled.registrationOpen===true,'Admin enable action not reflected');
  await api('PUT','/api/admin/settings/insurancePartners',{registrationOpen:false},admin.token);
} else {
  await api('PUT','/api/admin/settings/insurancePartners',{registrationOpen:true},admin.token,400);
}
const car=await api('POST','/api/vehicles',{brand:'Scania',model:'R520',year:2020,plate:'Т123ТТ78'},owner.token);
assert(car.id,'Vehicle was not created');
// Neither a partner nor a staff account can create customer insurance/inspection
// cases, even by bypassing the form and calling the API directly.
const masterWithoutCustomerRole=await register('+79990000654','master');
const beforeRejected=await api('GET','/api/vehicles/'+car.id+'/service-history',undefined,owner.token);
for(const actor of [partner,masterWithoutCustomerRole,...(admin.user.roles.some(r=>r==='client'||r==='driver')?[]:[admin])]){
  assert(!actor.user.roles.some(r=>r==='client'||r==='driver'),
    'Negative test actor unexpectedly has a customer role');
  for(const kind of ['insurance','inspection']){
    await api('POST','/api/vehicle-service-requests',
      {vehicleId:car.id,kind,comment:'CI: prohibited non-customer role'},actor.token,403);
  }
}
const afterRejected=await api('GET','/api/vehicles/'+car.id+'/service-history',undefined,owner.token);
assert(afterRejected.length===beforeRejected.length,
  'Forbidden role inserted a customer request into vehicle history');
await api('GET','/api/vehicles/'+car.id+'/service-history',undefined,outsider.token,404);
const request=await api('POST','/api/vehicle-service-requests',{vehicleId:car.id,kind:'insurance',comment:'CI: проверить новый полис'},owner.token);
assert(request.id && request.kind==='insurance','Insurance request missing');
const hidden=await api('GET','/api/insurer/requests',undefined,partner.token);
assert(!hidden.some(x=>x.id===request.id),'Unassigned insurance request leaked to partner');
await api('GET','/api/admin/vehicle-service-requests',undefined,owner.token,403);
await api('PATCH','/api/admin/vehicle-service-requests/'+request.id,{status:'in_review'},admin.token);
await api('PATCH','/api/admin/vehicle-service-requests/'+request.id,{status:'sent_to_partner'},admin.token);
await api('POST','/api/admin/vehicle-service-requests/'+request.id+'/assign-insurer',{insurerId:partner.user.id},admin.token);
const assigned=await api('GET','/api/insurer/requests',undefined,partner.token);
assert(assigned.some(x=>x.id===request.id),'Assigned insurance request missing from insurer queue');
await api('PATCH','/api/insurer/requests/'+request.id,{status:'completed',policyExpiresOn:'2030-11-13'},outsider.token,403);
await api('PATCH','/api/insurer/requests/'+request.id,{status:'completed'},partner.token,400);
const completed=await api('PATCH','/api/insurer/requests/'+request.id,{status:'completed',policyExpiresOn:'2030-11-13'},partner.token);
assert(completed.status==='completed','Insurer completion not saved');
const history=await api('GET','/api/vehicles/'+car.id+'/service-history',undefined,owner.token);
assert(history.some(x=>x.id===request.id && x.status==='completed'),'Owner insurance history missing completion');
assert(history.find(x=>x.id===request.id).events.length>=3,'History events not preserved');
// A staff status transition must never overwrite the ID of a designated
// insurer/inspection operator with the ID of the moderator or administrator.
const rejectedRequest=await api('POST','/api/vehicle-service-requests',
  {vehicleId:car.id,kind:'insurance',comment:'CI: preserve assigned insurer on rejection'},owner.token);
await api('PATCH','/api/admin/vehicle-service-requests/'+rejectedRequest.id,
  {status:'in_review'},admin.token);
await api('PATCH','/api/admin/vehicle-service-requests/'+rejectedRequest.id,
  {status:'sent_to_partner'},admin.token);
await api('POST','/api/admin/vehicle-service-requests/'+rejectedRequest.id+'/assign-insurer',
  {insurerId:partner.user.id},admin.token);
const beforeStatus=await api('GET','/api/insurance/requests/'+rejectedRequest.id,undefined,admin.token);
assert(beforeStatus.request.assigned_to===partner.user.id,
  'Insurance partner assignment did not persist before staff review');
await api('PATCH','/api/admin/vehicle-service-requests/'+rejectedRequest.id,
  {status:'rejected',note:'Синтетический тест: отказано после проверки'},admin.token);
const afterStatus=await api('GET','/api/insurance/requests/'+rejectedRequest.id,undefined,admin.token);
assert(afterStatus.request.assigned_to===partner.user.id&&afterStatus.request.status==='rejected',
  'Staff status update silently replaced the assigned insurance partner');

const browser=await chromium.launch();
try{
  for(const item of [
    {name:'owner',token:owner.token,hash:'#/garage',heading:'Мой транспорт',expected:'Страхование и техосмотр'},
    {name:'insurer',token:partner.token,hash:'#/insurance',heading:'Страхование',expected:'Полис оформлен'},
    {name:'admin',token:admin.token,hash:'#/admin/section/vehicleServices',heading:'Страхование и ТО',expected:'Страхование и ТО'}
  ]){
    const context=await browser.newContext({...devices['Pixel 7'],deviceScaleFactor:1,locale:'ru-RU'});
    const page=await context.newPage();
    const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client')},item.token);
    await page.goto(BASE+'/'+item.hash,{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:item.heading}).waitFor();
    await acceptPendingOffers(page,item.token,item.name);
    if(item.name==='insurer') await page.getByRole('button',{name:'Все',exact:true}).click();
    if(item.name!=='admin') await page.getByText(item.expected,{exact:false}).first().waitFor();
    if(item.name==='admin') {
      await page.locator('.admin-stage-head h2').getByText('Страхование и ТО',{exact:true}).waitFor();
      await page.getByRole('link',{name:'Управлять регистрацией страховых агентов'}).click();
      await page.waitForURL(/#\/admin\/section\/access$/);
      await page.getByRole('region',{name:'Допуск страховых агентов'}).getByText('Страховые партнёры',{exact:true}).waitFor();
      await page.getByRole('button',{name:/Регистрация новых партнёров закрыта/}).waitFor();
    }
    if(item.name==='owner')await page.getByText('Страхование и техосмотр',{exact:false}).first().click();
    await page.screenshot({path:OUT+'/'+item.name+'.png',fullPage:true});
    assert(errors.length===0,item.name+' JS errors: '+errors.join(' | '));
    await context.close();
  }
  // Preview the NEW manual agent workflow using the actual registered client and insurer screens.
  const truck=await api('POST','/api/vehicles',{brand:'DAF',model:'XF',year:2018,plate:'Р444РР78'},owner.token);
  const clientCtx=await browser.newContext({...devices['Pixel 7'],deviceScaleFactor:1,locale:'ru-RU',acceptDownloads:true});
  const clientPage=await clientCtx.newPage();
  await clientPage.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client')},owner.token);
  await clientPage.goto(BASE+'/#/insurance/request/new/'+truck.id);
  await acceptPendingOffers(clientPage,owner.token,'client');
  await clientPage.getByRole('heading',{name:'Заявка на страхование грузовика'}).waitFor();
  // Invalid steps must be explained inline, never open blocking Android/browser alerts.
  clientPage.on('dialog',dialog=>{throw Error('Native browser dialog in insurance wizard: '+dialog.message());});
  await clientPage.getByRole('button',{name:'Продолжить'}).click();
  await clientPage.locator('.insurance-validation-alert').getByText('Выберите страхового агента.').waitFor();
  assert(await clientPage.locator('[data-insurance-field="agent"]').getAttribute('aria-invalid')==='true',
    'Missing agent must mark the field invalid');
  assert(await clientPage.locator('[data-insurance-field="agent"]').evaluate(el=>document.activeElement===el),
    'Missing agent validation must focus the input');
  await clientPage.locator('select').first().selectOption(partner.user.id);
  assert(await clientPage.locator('.insurance-validation-alert').count()===0,
    'Correcting agent must clear the validation error');
  await clientPage.getByRole('button',{name:'Продолжить'}).click();
  await clientPage.getByLabel('Фамилия').fill('Иванов');
  await clientPage.getByLabel('Имя',{exact:true}).fill('Иван');
  await clientPage.getByRole('button',{name:'Продолжить'}).click();
  await clientPage.getByLabel('Автомобиль из гаража (необязательно)').selectOption(truck.id);
  await clientPage.getByLabel('VIN / номер рамы *').fill('XLRTE47XS0E123456');
  await clientPage.getByRole('button',{name:'Продолжить'}).click();
  await clientPage.locator('input[type=checkbox]').last().check();
  await clientPage.screenshot({path:OUT+'/client-application.png',fullPage:true});
  await clientPage.getByRole('button',{name:'Отправить заявку страховому агенту'}).click();
  await clientPage.waitForURL(/#\/insurance\/request\/[0-9a-f-]{36}$/,{timeout:15000});
  // The temporary success message is visible on the phone, yet never hides
  // the approved brand header or covers fixed bottom navigation actions.
  const successToast=clientPage.locator('.toast');
  await successToast.getByText('Заявка отправлена выбранному страховому агенту').waitFor();
  const toastRect=await successToast.boundingBox();
  const headerRect=await clientPage.locator('header.top').boundingBox();
  const navRect=await clientPage.locator('.tabbar').boundingBox();
  const viewport=clientPage.viewportSize();
  assert(!!toastRect&&!!headerRect&&!!viewport,'Mobile toast/header must be measurable');
  assert(toastRect.y >= headerRect.y+headerRect.height+6,
    'Mobile toast covers the TrakSOS header and logo');
  assert(toastRect.y+toastRect.height <= viewport.height-6,
    'Mobile toast falls outside the visible device viewport');
  if(navRect)assert(toastRect.y+toastRect.height <= navRect.y-6,
    'Mobile toast covers a bottom navigation action');
  await clientPage.screenshot({path:OUT+'/client-submit-toast-mobile.png',fullPage:false});
  const requestId=clientPage.url().split('/').pop();
  assert(requestId&&requestId!==truck.id,'New insurance dossier was not opened');
  await clientPage.getByText('Заявка отправлена страховому агенту',{exact:true}).waitFor();
  await clientPage.screenshot({path:OUT+'/client-sent-status.png',fullPage:true});
  // Staff members can read the case but must not see a fake client garage
  // or a composer that the server explicitly rejects with HTTP 403.
  const staffCtx=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
  const staffPage=await staffCtx.newPage();
  await staffPage.addInitScript(t=>{
    localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','admin');
  },admin.token);
  await staffPage.goto(BASE+'/#/insurance/request/'+requestId);
  await staffPage.locator('.insurance-live-kicker').filter({hasText:'ПРОСМОТР СОТРУДНИКА'}).waitFor();
  assert(await staffPage.locator('a.insurance-back[href="#/admin/section/vehicleServices"]').count()===1,
    'Staff dossier must link back to real admin insurance queue, not client garage');
  assert(await staffPage.locator('.insurance-chat-editor').count()===0,
    'Staff must not see a forbidden insurance message composer');
  await staffPage.getByText('Только просмотр: отправлять сообщения могут заявитель и назначенный страховой агент.').waitFor();
  await api('POST','/api/insurance/requests/'+requestId+'/messages',
    {message:'A moderator or admin must not send this'},admin.token,403);
  await staffPage.screenshot({path:OUT+'/admin-insurance-readonly.png',fullPage:true});
  await staffPage.goto(BASE+'/#/insurance/request/new');
  await staffPage.getByText('Оформление страховой заявки доступно только клиенту').waitFor();
  await staffCtx.close();

  // Closed cases must retain their history but hide the forbidden composer.
  // Mock only the response in isolated Chromium, not a real database update.
  const openDetail=await api('GET','/api/insurance/requests/'+requestId,undefined,owner.token);
  const detailPath='**/api/insurance/requests/'+requestId;
  for(const closedStatus of ['cancelled','rejected']){
    const closedHandler=route=>route.fulfill({status:200,contentType:'application/json',
      body:JSON.stringify({...openDetail,request:{...openDetail.request,status:closedStatus}})});
    await clientPage.route(detailPath,closedHandler);
    await clientPage.reload();
    await clientPage.getByText('Заявка закрыта. История переписки доступна только для чтения.').waitFor();
    assert(await clientPage.locator('.insurance-chat-editor').count()===0,
      closedStatus+': client still sees a composer on a closed insurance case');
    await clientPage.getByRole('button',{name:/Показать переписку/}).waitFor();
    await clientPage.unroute(detailPath,closedHandler);
  }
  await clientPage.reload();
  await clientPage.locator('.insurance-chat-editor').waitFor();
  // The MAIN customer dashboard must not hide the newly submitted request.
  await clientPage.goto(BASE+'/#/');
  const homeInsurance=clientPage.getByRole('region',{name:'Мои активные страховые заявки'});
  await homeInsurance.getByText('Заявка отправлена страховому агенту',{exact:true}).waitFor();
  await clientPage.screenshot({path:OUT+'/client-home-insurance-submitted.png',fullPage:true});
  // A submitted insurance request must be visible WITHOUT expanding garage history.
  await clientPage.goto(BASE+'/#/garage');
  const activeInsurance=clientPage.getByRole('region',{name:'Активные страховые заявки'});
  await activeInsurance.getByText('Заявка отправлена страховому агенту',{exact:true}).waitFor();
  await clientPage.screenshot({path:OUT+'/client-garage-active-insurance.png',fullPage:true});
  await clientPage.goto(BASE+'/#/insurance/request/'+requestId);
  await clientPage.getByText('Заявка отправлена страховому агенту',{exact:true}).waitFor();
  const incoming=await api('GET','/api/insurance/requests/'+requestId,undefined,partner.token);
  assert(incoming.request.insurance_stage==='received','Agent did not receive insurance dossier');
  const inboxContext=await browser.newContext({viewport:{width:1440,height:900},deviceScaleFactor:1,locale:'ru-RU'});
  const inboxPage=await inboxContext.newPage();
  await inboxPage.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','insurer')},partner.token);
  await inboxPage.goto(BASE+'/#/insurance');
  await acceptPendingOffers(inboxPage,partner.token,'insurer');
  await inboxPage.locator('.approved-pc-case').getByText('Получена новая заявка',{exact:true}).waitFor();
  await inboxPage.getByRole('tab',{name:/^Требуют действий/}).waitFor();
  await inboxPage.screenshot({path:OUT+'/insurer-desktop-incoming.png',fullPage:true});
  // Search context belongs to the active partner session, not the detail URL.
  for(const width of [1440,390]){
    await inboxPage.setViewportSize({width,height:width===1440?900:844});
    await inboxPage.goto(BASE+'/#/insurance/requests');
    const search=inboxPage.getByRole('searchbox',{name:'Найти автомобиль'});
    const filter=inboxPage.getByRole('button',{name:'Требуют действий',exact:true});
    await filter.click();
    // The previous viewport deliberately leaves the same restored search.
    // Clear it and wait for an applied unfiltered view before demanding a new
    // GET for the same query. An unchanged search correctly does not refetch.
    if(await search.inputValue()){
      await inboxPage.getByRole('button',{name:'Сбросить поиск'}).click();
      await inboxPage.getByText(/^Показано заявок:/).filter({hasNotText:'по поиску'}).waitFor();
    }
    await search.fill(incoming.request.plate);
    const filteredRead=inboxPage.waitForResponse(response=>{
      const url=new URL(response.url());
      return response.ok()&&url.pathname==='/api/insurer/requests/page'&&url.searchParams.get('q')===incoming.request.plate.trim()&&url.searchParams.get('group')==='action';
    });
    await inboxPage.getByRole('button',{name:'Найти',exact:true}).click();
    const filteredBody=await (await filteredRead).json();
    assert(filteredBody.items.some(row=>row.id===requestId),'Applied search did not return the fixture insurance case');
    await inboxPage.getByText(/Показано заявок: .* по поиску/).waitFor();
    const card=inboxPage.locator('.insurer-case-card').filter({has:inboxPage.locator('a[href="#/insurance/request/'+requestId+'"]')});
    if(await card.getAttribute('open')===null)await card.locator('summary').click();
    await card.getByRole('link',{name:/Открыть страховую заявку и чат/}).click();
    await inboxPage.waitForURL('**/#/insurance/request/'+requestId);
    await inboxPage.getByRole('link',{name:/К списку страховых заявок/}).click();
    await inboxPage.waitForURL('**/#/insurance/requests');
    await search.waitFor();
    assert(await search.inputValue()===incoming.request.plate,'Search context lost on return at '+width);
    assert(await filter.getAttribute('aria-pressed')==='true','List filter lost on return at '+width);
    await inboxPage.getByText(/Показано заявок: .* по поиску/).waitFor();
    if(await card.getAttribute('open')===null)await card.locator('summary').click();
    await card.getByRole('link',{name:/Открыть страховую заявку и чат/}).click();
    await inboxPage.waitForURL('**/#/insurance/request/'+requestId);
    await inboxPage.goBack();
    await inboxPage.waitForURL('**/#/insurance/requests');
    await search.waitFor();
    assert(await search.inputValue()===incoming.request.plate,'Browser Back lost search at '+width);
    assert(await filter.getAttribute('aria-pressed')==='true','Browser Back lost filter at '+width);
  }
  await inboxPage.setViewportSize({width:1440,height:900});
  await inboxPage.goto(BASE+'/#/insurance/chats');
  const chatSearch=inboxPage.getByRole('searchbox',{name:'Найти страховое дело'});
  await chatSearch.fill(incoming.request.plate);
  await inboxPage.getByRole('button',{name:'Найти',exact:true}).click();
  await inboxPage.locator('a[href="#/insurance/request/'+requestId+'"]').click();
  await inboxPage.getByRole('link',{name:/К списку чатов/}).click();
  await inboxPage.waitForURL('**/#/insurance/chats');
  await chatSearch.waitFor();
  assert(await chatSearch.inputValue()===incoming.request.plate,'Chat search context lost on return');
  await inboxPage.goto(BASE+'/#/insurance');
  await inboxPage.getByRole('tab',{name:/^В работе/}).click();
  await inboxPage.getByText('Нет заявок в работе.',{exact:true}).waitFor();
  await api('POST','/api/insurance/requests/'+requestId+'/accept',{},partner.token);
  // Agent-side validation should stay inside the TrakSOS workdesk.
  await inboxPage.goto(BASE+'/#/insurance/request/'+requestId);
  await inboxPage.getByRole('button',{name:'Отправить 1 предложений клиенту'}).click();
  await inboxPage.locator('.insurance-validation-alert').getByText(/Предложение 1/).waitFor();
  assert(await inboxPage.locator('[data-insurance-offer-field="0-company"]').evaluate(el=>document.activeElement===el),
    'Missing insurance company should focus the offer field');
  // Price is an exact monetary value, not a JavaScript expression or a
  // rounded approximation. Never submit 1e3 or 3 fractional kopeck digits.
  await inboxPage.locator('[data-insurance-offer-field="0-company"]').fill('Страховая А');
  await inboxPage.locator('[data-insurance-offer-field="0-product"]').fill('ОСАГО грузовика');
  const amount=inboxPage.locator('[data-insurance-offer-field="0-price"]');
  for(const invalidPrice of ['1e3','32500.001','10000000.01','0']){
    await amount.fill(invalidPrice);
    await inboxPage.getByRole('button',{name:'Отправить 1 предложений клиенту'}).click();
    await inboxPage.locator('.insurance-validation-alert')
      .getByText(/не более двух знаков после запятой/).waitFor();
    assert(await amount.getAttribute('aria-invalid')==='true',
      'Invalid premium '+invalidPrice+' must be rejected and marked invalid');
  }
  assert(await inboxPage.locator('[data-insurance-offer-field="0-company"]').getAttribute('maxlength')==='140','Company field must match the server limit');
  assert(await inboxPage.locator('[data-insurance-offer-field="0-product"]').getAttribute('maxlength')==='140','Product field must match the server limit');
  await amount.fill('32 500,75');
  assert(await amount.getAttribute('aria-invalid')!=='true',
    'Valid Russian decimal amount should be accepted without rounding');
  await inboxPage.getByRole('button',{name:'+ Ещё предложение',exact:true}).click();
  await inboxPage.locator('[data-insurance-offer-field="1-company"]').fill('Страховая Б');
  await inboxPage.locator('[data-insurance-offer-field="1-product"]').fill('ОСАГО грузовика');
  await inboxPage.locator('[data-insurance-offer-field="1-price"]').fill('35600');
  const offersPath='**/api/insurance/requests/'+requestId+'/offers';
  let offerWrites=0;
  const lostOffersAck=async route=>{
    if(route.request().method()!=='POST')return route.continue();
    offerWrites++;
    const response=await route.fetch();
    assert(response.ok(),'Fixture offer write did not commit');
    await route.abort();
  };
  await inboxPage.route(offersPath,lostOffersAck);
  await inboxPage.getByRole('button',{name:'Отправить 2 предложений клиенту'}).click();
  await inboxPage.getByText('Страховая Б',{exact:true}).waitFor();
  assert(offerWrites===1,'Offer recovery repeated the write');
  await inboxPage.unroute(offersPath,lostOffersAck);
  await inboxPage.goto(BASE+'/#/insurance');
  await inboxPage.reload();
  await inboxPage.getByRole('tab',{name:/^В работе/}).click();
  await inboxPage.locator('.approved-pc-case').getByText('Предложения отправлены клиенту',{exact:true}).waitFor();
  await inboxPage.screenshot({path:OUT+'/insurer-desktop-working.png',fullPage:true});
  await inboxContext.close();
  await clientPage.reload();
  await clientPage.getByRole('heading',{name:/DAF XF/}).waitFor();
  await clientPage.getByText('Страховая А',{exact:true}).waitFor();
  await clientPage.getByText('Страховая Б',{exact:true}).waitFor();
  await clientPage.getByText('Предложения готовы — выберите вариант',{exact:true}).waitFor();
  await clientPage.screenshot({path:OUT+'/client-offers.png',fullPage:true});
  // After the agent's quote arrives, the homepage must explicitly call for choice.
  await clientPage.goto(BASE+'/#/');
  await clientPage.getByRole('region',{name:'Мои активные страховые заявки'})
    .getByText('Предложения готовы — выберите вариант',{exact:true}).waitFor();
  await clientPage.screenshot({path:OUT+'/client-home-offers-ready.png',fullPage:true});
  await clientPage.goto(BASE+'/#/insurance/request/'+requestId);
  await clientPage.getByText('Предложения готовы — выберите вариант',{exact:true}).waitFor();
  await clientPage.getByRole('button',{name:'Выбрать',exact:true}).first().click();
  await clientPage.getByRole('button',{name:'Оформить выбранный вариант'}).click();
  await clientPage.locator('.insurance-live-status').getByText('Вы выбрали страховое предложение',{exact:true}).waitFor();
  const agentCtx=await browser.newContext({...devices['Pixel 7'],deviceScaleFactor:1,locale:'ru-RU'});
  const agentPage=await agentCtx.newPage();
  await agentPage.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','insurer')},partner.token);
  await agentPage.goto(BASE+'/#/insurance/request/'+requestId);
  await acceptPendingOffers(agentPage,partner.token,'insurer');
  await agentPage.getByRole('heading',{name:/DAF XF/}).waitFor();
  await agentPage.getByText('Анкета для оформления').waitFor();
  // The working action is immediately available before a long progress list
  // on a real narrow-screen insurer workspace.
  const mobileStages=agentPage.locator('.insurance-mobile-stage-map');
  await mobileStages.waitFor();
  assert(!(await agentPage.locator('.insurance-desktop-stage-map').isVisible()),
    'Desktop stage map should be hidden on a phone');
  const actionCard=agentPage.locator('.insurance-conversation-tools>section:not(.insurance-desktop-stage-map)').first();
  const actionBounds=await actionCard.boundingBox();
  const stagesBounds=await mobileStages.boundingBox();
  assert(actionBounds&&stagesBounds&&actionBounds.y<stagesBounds.y,
    'Agent must see the immediate next action before the full timeline');
  assert(!(await mobileStages.getAttribute('open')),
    'Expanded timeline must not consume the first phone screen by default');
  await agentPage.screenshot({path:OUT+'/agent-mobile-action-ready.png',fullPage:true});
  await mobileStages.locator('summary').click();
  await mobileStages.locator('.insurance-progress').waitFor();
  await mobileStages.locator('summary').click();
  await agentPage.locator('.insurance-dossier-toggle').click();
  await agentPage.getByText('XLRTE47XS0E123456',{exact:true}).waitFor();
  await agentPage.screenshot({path:OUT+'/agent-dossier.png',fullPage:true});
  await agentPage.getByRole('button',{name:'Принято в работу'}).click();
  await agentPage.getByRole('button',{name:'Отправить готовый полис клиенту'}).waitFor();
  await agentPage.screenshot({path:OUT+'/agent-mobile-policy-action.png',fullPage:true});
  await agentPage.locator('input[type=date]').fill('2000-01-01');
  await agentPage.getByRole('button',{name:'Отправить готовый полис клиенту'}).click();
  await agentPage.locator('.insurance-validation-alert')
    .getByText('Укажите корректную будущую дату окончания полиса.').waitFor();
  assert(await agentPage.locator('[data-insurance-policy-field="date"]').evaluate(el=>document.activeElement===el),
    'Expired policy date must keep focus in the insurance workdesk');
  await agentPage.locator('input[type=date]').fill('2030-12-31');
  // Android document pickers can provide a real .pdf with no MIME type.
  // The UI must normalize its data URL; the server still checks PDF bytes.
  await agentPage.locator('input[type=file]').setInputFiles({
    name:'policy.pdf',mimeType:'',
    buffer:Buffer.from('%PDF-1.4\n'+'TrakSOS synthetic test '.repeat(20)),
  });
  const uploadPath='**/api/insurance/requests/'+requestId+'/policy';
  let policyWrites=0;
  const lostPolicyAck=async route=>{
    if(route.request().method()!=='POST')return route.continue();
    policyWrites++;
    const response=await route.fetch();
    assert(response.ok(),'Fixture policy write did not commit');
    await route.abort();
  };
  await agentPage.route(uploadPath,lostPolicyAck);
  await agentPage.getByRole('button',{name:'Отправить готовый полис клиенту'}).click();
  await agentPage.getByText('Готовый страховой полис').first().waitFor();
  await agentPage.getByText('Действует до: 31.12.2030',{exact:true}).waitFor();
  assert(policyWrites===1,'Policy recovery repeated the write');
  await agentPage.unroute(uploadPath,lostPolicyAck);
  await clientPage.reload();
  await clientPage.getByRole('button',{name:'Скачать PDF-полис'}).waitFor();
  await clientPage.getByText('Действует до: 31.12.2030',{exact:true}).waitFor();
  // Reject a non-PDF response even with HTTP 200; never download private
  // HTML/error content as a trusted "insurance-policy.pdf".
  const policyPath='**/api/insurance/requests/'+requestId+'/policy';
  const badPdf=route=>route.fulfill({status:200,contentType:'text/html',
    body:'<html>unexpected HTML response</html>'});
  await clientPage.route(policyPath,badPdf);
  await clientPage.getByRole('button',{name:'Скачать PDF-полис'}).click();
  await clientPage.locator('.insurance-validation-alert')
    .getByText(/Не удалось скачать PDF/).waitFor();
  await clientPage.unroute(policyPath,badPdf);
  const downloadEvent=clientPage.waitForEvent('download');
  await clientPage.getByRole('button',{name:'Скачать PDF-полис'}).click();
  const dl=await downloadEvent;
  assert(dl.suggestedFilename()==='insurance-policy.pdf','Policy PDF download is missing');
  await clientPage.screenshot({path:OUT+'/client-final-policy.png',fullPage:true});
  await agentCtx.close();
  await clientCtx.close();
} finally { await browser.close(); }
console.log('Insurance and inspection E2E: partner assignment, role restrictions, history and mobile screens OK');
