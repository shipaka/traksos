import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.BASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
 body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(auth.status,200);const {token}=await auth.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const kind of ['client','privacy']){
 const doc=await fetch(base+'/api/offers/current/'+kind,{headers}).then(r=>r.json());
 if(doc?.id)assert.ok((await fetch(base+'/api/offers/'+doc.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const catalog=await fetch(base+'/api/techbase?audience=driver',{headers}).then(r=>r.json());
assert.ok(catalog.documents.length>2);
const shots=process.env.QA_CAPTURE_DIR;if(shots)await mkdir(shots,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='1328302d-e7a1-4d85-8fa0-0aaac2c92a04';
const variant='T41ARC'.repeat(14);
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage();page.setDefaultTimeout(9500);
 let catalogFail=true,garageFail=true;
 let releaseCatalog,releaseGarage;
 const writes=[],errors=[],reads=[];page.on('pageerror',e=>errors.push(e.message));
 await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},token);
 await c.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url());
  if(u.origin!==base)return r.abort();
  if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.abort();
  if(req.method()!=='GET'){writes.push(req.method()+' '+u.pathname);return r.abort();}
  if(u.pathname==='/api/techbase'){
   if(catalogFail){reads.push('catalog503');return r.fulfill({status:503,json:{message:'Учебный временный отказ каталога'}});}
   reads.push('catalog200');await new Promise(r=>releaseCatalog=r);
   return r.fulfill({json:catalog});
  }
  if(u.pathname==='/api/techbase/dtc'){
   assert.equal(u.searchParams.get('code'),'110:0');
   reads.push('dtc200');
   return r.fulfill({json:{records:[{id:'sample',revision:'qa',protocol:'J1939',make:'Scania',ecu:'Demo',
    code:'110:0',title_ru:'Учебный код',title_en:'QA',source_url:'https://example.invalid/reference',
    applicability:[{id:'scope',vehicle_kind:'truck',vehicle_make:'Scania',vehicle_model:'R450',generation:'NTG',
      year_from:2018,year_to:2022,component_variant:variant,system_name:'Электроника двигателя'}]}],
    page:1,total:1,unfilteredTotal:1,groups:[],hasMore:false}});
  }
  if(u.pathname==='/api/vehicles'){
   if(garageFail){reads.push('garage503');return r.fulfill({status:503,json:{message:'Учебный временный отказ гаража'}});}
   reads.push('garage200');await new Promise(r=>releaseGarage=r);
   return r.fulfill({json:[{id,brand:'Scania',model:'R450',year:2021,plate:'Учебный номер'}]});
  }
  return r.continue();
 });
 const focus=loc=>loc.evaluate(el=>el===document.activeElement);
 const visible=loc=>loc.evaluate(e=>{const r=e.getBoundingClientRect(),at=document.elementFromPoint(r.left+r.width*.5,r.top+r.height*.5);return e===at||!!at&&e.contains(at);});
 const until=async f=>{for(let i=0;i<180&&!f();i++)await new Promise(r=>setTimeout(r,50));assert.ok(f(),String(width));};
 const frame=async label=>{if(shots)await page.screenshot({path:shots+'/'+width+'-'+label+'.png'});};
 try{
  await page.goto(base+'/#/techbase/driver');
  const retryCatalog=page.getByRole('button',{name:'Повторить загрузку каталога',exact:true});
  const retryGarage=page.getByRole('button',{name:'Повторить загрузку гаража',exact:true});
  const results=page.getByRole('heading',{name:'Материалы',exact:true});
  const garage=page.locator('#techbase-garage-context'),make=page.locator('#techbase-model-context'),model=page.locator('#techbase-model-input');
  await retryCatalog.waitFor();await retryGarage.waitFor();
  catalogFail=false;await retryCatalog.press('Enter');await until(()=>typeof releaseCatalog==='function');
  const pendingCatalog=page.getByRole('button',{name:'Каталог загружается…',exact:true});
  assert.ok(await focus(pendingCatalog));assert.equal(await pendingCatalog.getAttribute('aria-disabled'),'true');
  await pendingCatalog.press('Enter');assert.equal(reads.filter(r=>r==='catalog200').length,1);
  releaseCatalog();await results.waitFor();
  assert.ok(await focus(results)&&await visible(results));await frame('catalog-restored');
  assert.equal(reads.filter(r=>r.startsWith('garage')).length,1);

  garageFail=false;await retryGarage.press('Enter');await until(()=>typeof releaseGarage==='function');
  const pendingGarage=page.getByRole('button',{name:'Гараж загружается…',exact:true});
  assert.ok(await focus(pendingGarage));releaseGarage();await garage.waitFor();
  assert.ok(await focus(garage)&&await visible(garage));await frame('garage-restored');
  assert.equal(reads.filter(r=>r.startsWith('catalog')).length,2);

  const byModel=page.getByRole('button',{name:'По модели',exact:true});
  await make.fill('Scania');await byModel.press('Enter');
  assert.ok(await focus(model)&&await visible(model));await frame('model');
  await garage.selectOption(id);await byModel.press('Enter');
  assert.ok(await focus(garage)&&await visible(garage));

  // Retry still runs, but a user who deliberately changes focus keeps it.
  catalogFail=true;garageFail=true;releaseCatalog=undefined;releaseGarage=undefined;
  await page.reload();await retryCatalog.waitFor();await retryGarage.waitFor();
  garageFail=false;await retryGarage.press('Enter');await until(()=>typeof releaseGarage==='function');
  await make.focus();releaseGarage();await garage.waitFor();
  assert.ok(await focus(make));
  catalogFail=false;await retryCatalog.click();await until(()=>typeof releaseCatalog==='function');
  releaseCatalog();await results.waitFor();
  assert.ok(!await focus(results),'pointer retry must not move keyboard focus');
  await page.getByRole('button',{name:'Коды',exact:true}).click();
  const codes=page.getByRole('region',{name:'Коды неисправностей'});
  await codes.getByLabel('Формат поиска кода').selectOption('spn');
  await codes.getByLabel('SPN',{exact:true}).fill('110');
  await codes.getByLabel('FMI',{exact:true}).fill('0');
  await codes.getByRole('button',{name:/Найти расшифровку/}).click();
  const disclosure=codes.locator('article details');
  await disclosure.locator('summary').press('Enter');
  const scope=disclosure.locator('p').first();
  await scope.waitFor();
  const text=await scope.innerText();
  assert.ok(text.includes(variant)&&text.includes('2018–2022'));
  assert.ok(await scope.evaluate(e=>{
   const p=e.getBoundingClientRect(),range=document.createRange();
   range.selectNodeContents(e);
   return e.scrollWidth<=e.clientWidth+1&&[...range.getClientRects()].every(r=>r.left>=p.left-1&&r.right<=p.right+1);
  }),'full ECU variant and year must fit the applicability block');
  assert.equal(reads.filter(r=>r==='dtc200').length,1);
  await scope.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
  await frame('ecu-variant');
  await disclosure.locator('summary').press('Enter');
  assert.equal(await disclosure.getAttribute('open'),null);
  // Catalog failure in the Codes tab is separate from failure in DTC search.
  // Leave its active retry button in place on another 503 or during latency.
  catalogFail=true;releaseCatalog=undefined;
  await page.reload();await retryCatalog.waitFor();
  await page.getByRole('button',{name:'Коды',exact:true}).press('Enter');
  const codesGroup=page.getByRole('group',{name:'Поиск кодов для техники'});
  const retryCodes=codesGroup.getByRole('button',{name:'Повторить загрузку каталога',exact:true});
  await retryCodes.waitFor();
  const failures=reads.filter(r=>r==='catalog503').length;
  await retryCodes.press('Enter');
  await until(()=>reads.filter(r=>r==='catalog503').length===failures+1);
  await retryCodes.waitFor();
  assert.ok(await focus(retryCodes),'repeat failure preserves the retry focus');
  const loaded=reads.filter(r=>r==='catalog200').length;
  catalogFail=false;await retryCodes.press('Enter');await until(()=>typeof releaseCatalog==='function');
  const pendingCodes=codesGroup.getByRole('button',{name:'Каталог загружается…',exact:true});
  assert.ok(await focus(pendingCodes));assert.equal(await pendingCodes.getAttribute('aria-disabled'),'true');
  await pendingCodes.press('Enter');assert.equal(reads.filter(r=>r==='catalog200').length,loaded+1);
  releaseCatalog();await codes.waitFor();
  assert.ok(await focus(codesGroup),'successful keyboard retry enters the recovered Codes group');
  await page.keyboard.press('Tab');
  assert.ok(await focus(codes.getByLabel('Формат поиска кода')));
  await frame('codes-catalog-restored');

  // Do not steal focus or switch tabs if another control was chosen while loading.
  catalogFail=true;releaseCatalog=undefined;
  await page.reload();await retryCatalog.waitFor();
  await page.getByRole('button',{name:'Коды',exact:true}).press('Enter');
  await retryCodes.waitFor();catalogFail=false;
  await retryCodes.press('Enter');await until(()=>typeof releaseCatalog==='function');
  const materialsTab=page.getByRole('button',{name:'Материалы',exact:true});
  await materialsTab.press('Enter');
  releaseCatalog();await results.waitFor();
  assert.ok(await focus(materialsTab));
  assert.equal(await codesGroup.isVisible(),false);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS TechBase retry focus',width,height);
 }finally{await c.close();}
}}finally{await browser.close();}

// Verify explicit garage context in both Materials and Codes on the built client.
if(process.env.GITHUB_ACTIONS==='true'||process.env.QA_WEB_DIST)await import('./techbase-garage-context-20261211.mjs');
