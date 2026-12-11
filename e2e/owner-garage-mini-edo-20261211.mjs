import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.PUBLIC_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const auth=async()=>{
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
 assert.equal(r.status,200);return (await r.json()).token;
};
const [token,second]=await Promise.all([auth(),auth()]);
const headers=t=>({authorization:'Bearer '+t,'content-type':'application/json'});
for(const a of ['client','privacy']){
 const offer=await fetch(base+'/api/offers/current/'+a,{headers:headers(token)}).then(r=>r.json());
 if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers:headers(token),body:'{}'})).ok);
}
const car=(await fetch(base+'/api/vehicles',{headers:headers(token)}).then(r=>r.json()))[0];
assert.ok(car?.id,'real isolated owner garage');
const time='2026-12-10T09:00:00.000Z';
const ok=async (r)=>{assert.ok(r.ok,'fixture HTTP '+r.status);return r.json();};
const record={id:'d4500000-0000-4000-8000-000000000002',kind:'diagnostic',at:time,title:'Учебная Mini диагностика',subtitle:null};
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const p=await browser.newPage({viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',locale:'ru-RU',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  p.setDefaultTimeout(9000);
  const errors=[];p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1')},token);
  const historyCalls=[];
  let nextHistoryFailure=0;
  await p.route('**/api/vehicles/'+car.id+'/history?*',route=>{
   const page=Number(new URL(route.request().url()).searchParams.get('page'));historyCalls.push(page);
   if(nextHistoryFailure){
    const status=nextHistoryFailure;nextHistoryFailure=0;
    return route.fulfill({status,json:{error:'controlled history failure'}});
   }
   return route.fulfill({json:{page,nextPage:page===1?2:null,diagnostics:[record],
    items:[{id:'d4500000-0000-4000-8000-00000000000'+(page+2),number:page,kind:'order',service:'consult',status:'completed',description:'Учебный ремонт '+page,created_at:page===1?time:'2026-12-01T09:00:00.000Z',amount:150000}],
    summary:{isPage:true,total:1,spent:150000}}});
  });
  await p.goto(base+'/#/garage/'+car.id);
  const mini=p.locator('details[aria-label="Диагностики этой машины"]');
  await mini.locator('summary').waitFor();
  assert.match(await mini.locator('summary').innerText(),/показано 1/);
  await mini.locator('summary').press('Enter');
  const link=mini.getByRole('link',{name:'История диагностик',exact:true});await link.waitFor();
  assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  await p.getByRole('button',{name:'Далее',exact:true}).press('Enter');
  await p.getByText('Было: Учебный ремонт 2',{exact:true}).waitFor();
  const details=mini.locator('summary');
  await details.waitFor();
  assert.match(await details.innerText(),/показано 1/);
  await link.waitFor();
  assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  assert.equal(await p.getByText('Было: Учебный ремонт 1',{exact:true}).count(),0);
  assert.deepEqual(historyCalls.slice(-2),[1,2]);
  if(out)await p.screenshot({path:out+'/garage-mini-'+width+'.png'});
  // Fast route change before the details element emits its queued toggle.
  // Keep the real keyboard path above and exercise this event ordering too.
  if(width===1440){
   await p.getByRole('button',{name:'Назад',exact:true}).press('Enter');
   await p.getByText('Было: Учебный ремонт 1',{exact:true}).waitFor();
   await mini.locator('summary').press('Enter');
   await link.waitFor({state:'hidden'});
   await p.getByRole('button',{name:'Далее',exact:true}).evaluate(nextButton=>{
    const summary=document.querySelector('details[aria-label="Диагностики этой машины"] > summary');
    if(!(summary instanceof HTMLElement))throw Error('diagnostics control missing');
    summary.click();
    nextButton.click();
   });
   await p.getByText('Было: Учебный ремонт 2',{exact:true}).waitFor();
   await link.waitFor();
   assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  }

  const historyTitle=p.getByRole('button',{name:/История · на странице обращений 1/});
  assert.match(await historyTitle.innerText(),/Самое свежее на этой странице: 1 дек\./);
  assert.equal(await p.getByText(/Последнее обращение:/).count(),0);
  nextHistoryFailure=503;
  await p.getByRole('button',{name:'Назад',exact:true}).press('Enter');
  const retry=p.getByRole('button',{name:'Повторить загрузку истории',exact:true});
  await retry.waitFor();assert.equal(await retry.evaluate(el=>el===document.activeElement),true);
  await link.waitFor();assert.equal(await link.getAttribute('href'),'#/mini-diagnostic/'+car.id);
  await mini.getByText(/по последней успешной загрузке/).waitFor();
  if(out)await p.screenshot({path:out+'/garage-mini-repairs-503-'+width+'.png'});
  await retry.press('Enter');
  await p.getByText('Было: Учебный ремонт 1',{exact:true}).waitFor();
  assert.equal(await historyTitle.evaluate(el=>el===document.activeElement),true);
  await link.waitFor();assert.equal(await mini.getByText(/по последней успешной загрузке/).count(),0);
  assert.deepEqual(historyCalls.slice(-2),[1,1]);
  // An actual read denial must never leave a private snapshot visible.
  nextHistoryFailure=403;
  await p.getByRole('button',{name:'Далее',exact:true}).press('Enter');
  await retry.waitFor();assert.equal(await link.isVisible(),false);
  assert.equal(await p.getByText(record.title,{exact:true}).count(),0);

  const setOther=async value=>{
   const current=await ok(await fetch(base+'/api/me',{headers:headers(second)}));
   return ok(await fetch(base+'/api/me',{method:'PATCH',headers:headers(second),
    body:JSON.stringify({edoOperator:value,expectedEdo:{edoOperator:current.edo_operator??null}})}));
  };
  await setOther('Первичный учебный оператор');
  let patches=0;
  p.on('request',r=>{if(r.method()==='PATCH'&&new URL(r.url()).pathname==='/api/me')patches++;});
  await p.goto(base+'/#/fleet');
  const summary=p.getByText('Документы и ЭДО',{exact:false}).filter({hasText:'Документы и ЭДО'}).first();
  await summary.click();
  const field=p.getByPlaceholder('СБИС, Диадок…',{exact:true});
  await field.fill('Мой учебный черновик');
  await setOther('Актуальный учебный оператор');
  const save=p.getByRole('button',{name:'Сохранить ЭДО',exact:true});
  await save.press('Enter');
  await p.getByText(/Сохранение не подтверждено/).waitFor();
  assert.equal(patches,1);
  const check=p.getByRole('button',{name:'Проверить реквизиты ЭДО',exact:true});
  await check.press('Enter');
  const status=p.getByRole('status').filter({hasText:'Проверено на сервере'});
  await status.waitFor();
  assert.equal(await status.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Мой учебный черновик');
  const actions=p.getByRole('group',{name:'Выбор после сверки ЭДО',exact:true});
  await actions.getByRole('button',{name:'Оставить черновик',exact:true}).press('Enter');
  await p.getByRole('status').filter({hasText:'Черновик оставлен'}).waitFor();
  assert.equal(await field.inputValue(),'Мой учебный черновик');
  assert.equal(patches,1,'keep does not send another PATCH');
  await check.press('Enter');
  const discard=actions.getByRole('button',{name:'Использовать данные сервера',exact:true});
  await discard.waitFor();
  if(out)await p.screenshot({path:out+'/edo-compare-'+width+'.png'});
  await discard.press('Enter');
  const receipt=p.getByRole('status').filter({hasText:'Сервер не изменён'});
  await receipt.waitFor();
  assert.equal(await receipt.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Актуальный учебный оператор');
  assert.equal(patches,1,'discard does not send another PATCH');
  // Clean reads update the fields and never instruct a nonexistent comparison.
  await setOther('Новый текущий оператор без черновика');
  await check.press('Enter');
  const clean=p.getByRole('status').filter({hasText:'В форме актуальные реквизиты.'});
  await clean.waitFor();
  assert.equal(await clean.evaluate(el=>el===document.activeElement),true);
  assert.equal(await field.inputValue(),'Новый текущий оператор без черновика');
  assert.equal(await actions.count(),0);
  assert.equal(patches,1,'clean check remains read-only');
  if(out)await p.screenshot({path:out+'/edo-clean-'+width+'.png'});

  assert.deepEqual(errors,[]);
  console.log('PASS owner garage + EDI',width,height);
  await p.close();
 }
} finally {await browser.close();}
