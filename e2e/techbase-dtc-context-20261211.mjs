// Exact local TechBase UI: model/system labels and controlled list pagination.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const exchange=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(exchange.status,200);
const {token}=await exchange.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const kind of ['client','privacy']){
 const o=await fetch(base+'/api/offers/current/'+kind,{headers}).then(r=>r.json());
 if(o?.id)assert.ok((await fetch(base+'/api/offers/'+o.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const v='1328302d-e7a1-4d85-8fa0-0aaac2c92a04';
const B=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async ([width,height])=>{
 const c=await B.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  const p=await c.newPage();p.setDefaultTimeout(11000);
  const reads=[],errors=[];p.on('pageerror',e=>errors.push(e.message));
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.cookie','1');},token);
  const system='Двигатель',group={id:'engine',system,make:'Scania',ecu:'Учебный ЭБУ',protocol:'OEM',count:1};
  const rel=(id,vehicle_make,vehicle_model,system_name)=>({id,vehicle_kind:'truck',vehicle_make,vehicle_model,system_name,generation:'',component_variant:'',year_from:2020,year_to:2022});
  const rec={id:'test',code:'TEST-011',make:'Scania',ecu:'Учебный ЭБУ',protocol:'OEM',title_ru:'Учебная карточка',source_url:'https://example.invalid/manual',revision:'test',applicability:[
   rel('a','Scania','R450',system),rel('b','Scania','R450','Трансмиссия'),rel('c','Volvo','FH',system)]};
  await c.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.origin!==base||r.request().method()!=='GET')return r.abort();
   if(u.pathname==='/api/vehicles')return r.fulfill({json:[{id:v,brand:'Scania',model:'R450',year:2021,plate:'Тест'}]});
   if(u.pathname!=='/api/techbase/dtc')return r.continue();
   const page=Number(u.searchParams.get('page')),g=u.searchParams.get('group');
   reads.push([page,g,u.searchParams.get('model'),u.searchParams.get('year')]);
   return r.fulfill({json:{records:page===2?[]:[rec],page,total:1,unfilteredTotal:1,groups:[group],hasMore:page===1}});
  });
  await p.goto(base+'/#/techbase/driver/'+v);
  await p.getByText(/Выбрано из гаража: Scania R450 2021/).waitFor();
  await p.getByRole('button',{name:'Коды для выбранной техники'}).press('Enter');
  const region=p.getByRole('region',{name:'Коды неисправностей'});
  await region.getByRole('button',{name:'Найти расшифровку'}).press('Enter');
  await region.getByRole('heading',{name:/TEST-011/}).waitFor();
  const selector=region.getByLabel('Система / электронный блок');
  await selector.selectOption('engine');
  await p.waitForFunction(()=>document.querySelector('details')!==null);
  const applicability=region.getByText(/Применимость по источнику/);
  await applicability.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
  if(width<900)await applicability.tap();else await applicability.click();
  for(const txt of ['Совпадает с моделью и выбранной системой: Scania R450 · Двигатель','Совпадает с моделью; другая система: Scania R450 · Трансмиссия','Другая применимость: Volvo FH · Двигатель'])
   assert.ok(await region.getByText(txt,{exact:false}).isVisible(),txt);
  await region.getByRole('button',{name:'Далее',exact:true}).press('Enter');
  await region.getByText(/Выдача изменилась/).waitFor();
  assert.equal(await region.getByText(/Опубликованных расшифровок.*пока нет/).count(),0);
  await region.getByRole('button',{name:'Перейти на первую страницу'}).press('Enter');
  await region.getByRole('heading',{name:/TEST-011/}).waitFor();
  assert.deepEqual(reads,[[1,null,'R450','2021'],[1,'engine','R450','2021'],[2,'engine','R450','2021'],[1,'engine','R450','2021']]);
  assert.deepEqual(errors,[]);
  console.log('PASS TechBase model/system and empty-page recovery',width,height);
 }finally{await c.close();}
}));}finally{await B.close();}
