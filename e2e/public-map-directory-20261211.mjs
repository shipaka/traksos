// Normal guest interactions against a disposable local site; only GET fixtures.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';

const base=process.env.SANDBOX_BROWSER_BASE_URL??'http://127.0.0.1:8080';
assert.equal(new URL(base).hostname,'127.0.0.1');
const out=process.env.QA_LOG;
if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const north={id:'training-north',kind:'service',name:'Север Дизель',lat:60,lng:93};
const other={id:'training-ural',kind:'service',name:'Урал Сервис',lat:56.84,lng:60.60};
const svg='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>';

try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 await c.route('**/*',r=>{
  const url=new URL(r.request().url());
  if(url.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
  return url.origin===base&&r.request().method()==='GET'?r.continue():r.abort();
 });
 let points=[north,other];
 await c.route('**/api/public/partner-map',r=>{return r.fulfill({json:{source:'verified_stationary_opt_in',points}});});
 const p=await c.newPage();p.setDefaultTimeout(8500);
 const errors=[];p.on('pageerror',err=>errors.push(err.message));
 await p.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 const active=el=>el===document.activeElement;
 const centerHit=el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return hit===el||el.contains(hit);};
 const refresh=async next=>{
  points=next;
  const received=p.waitForResponse(r=>r.url().endsWith('/api/public/partner-map'));
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await received;
 };
 try{
  await p.goto(base+'/#/');
  await p.getByRole('button',{name:width<900?'Открыть карту партнёров':'Развернуть карту партнёров',exact:true}).click();
  const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  const zoom=dialog.getByRole('button',{name:'Показать Россию',exact:true});
  await zoom.waitFor();assert.ok(await zoom.evaluate(centerHit));
  const trigger=dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true});
  const list=dialog.getByRole('group',{name:'Список подтверждённых СТО'});
  const search=list.getByRole('searchbox',{name:'Поиск по названию'});
  await trigger.press('Enter');await search.waitFor();
  assert.equal(await search.evaluate(active),true);
  assert.equal(await zoom.isVisible(),false);
  assert.equal(await dialog.locator('.tr-network-marker').count(),0);
  await search.fill('Север');const row=list.getByRole('button',{name:north.name,exact:true});await row.focus();
  for(let n=0;n<6;n++){
   await p.keyboard.press('Tab');
   assert.equal(await p.evaluate(()=>!!document.activeElement?.closest('.tr-network-dialog')&&!document.activeElement.matches('.tr-network-marker,.tr-network-zoom button,.tr-network-viewport')),true);
  }
  await row.focus();await refresh([other]);
  await list.getByText('СТО с таким названием не найдены.').waitFor();
  assert.equal(await search.evaluate(active),true);
  assert.equal(await search.inputValue(),'Север');
  if(out)await p.screenshot({path:out+'/directory-'+width+'.png'});
  await refresh([north,other]);await row.waitFor();
  await row.press('Enter');
  const action=dialog.getByRole('link',{name:'Войти для выбора сервиса',exact:true});
  const revised='Север Дизель Плюс';await action.focus();
  await refresh([{...north,name:revised},other]);
  await dialog.getByText(revised,{exact:true}).waitFor();
  assert.equal(await action.evaluate(active),true);
  assert.equal(await action.getAttribute('href'),'#/explore/sto/'+north.id);
  await dialog.getByRole('button',{name:'Скрыть карточку',exact:true}).press('Enter');
  await search.waitFor();assert.equal(await search.inputValue(),'Север');
  await list.getByRole('button',{name:'Скрыть список СТО',exact:true}).press('Enter');
  await trigger.waitFor();
  await p.waitForFunction(()=>document.activeElement?.classList.contains('tr-network-list-trigger'));
  await zoom.waitFor();assert.ok(await zoom.evaluate(centerHit));
  assert.ok(await dialog.locator('.tr-network-marker').count()>0);
  assert.deepEqual(errors,[]);
  console.log('PASS public map directory',width,height);
 }finally{await c.close();}
}));await Promise.all([[390,920],[1024,844],[320,920],[900,899]].map(async([from,to])=>{
 const h=844;
 const c=await browser.newContext({viewport:{width:from,height:h},isMobile:from<900,hasTouch:from<900,locale:'ru-RU',reducedMotion:from===900?'no-preference':'reduce',serviceWorkers:'block'});
 let loads=0;
 await c.route('**/*',r=>{
  const u=new URL(r.request().url());
  if(u.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
  if(u.origin!==base||r.request().method()!=='GET')return r.abort();
  if(u.pathname==='/api/public/partner-map'){loads++;return r.fulfill({json:{source:'verified_stationary_opt_in',points:[north,other]}});}
  return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(6000);
 await p.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 const opener=w=>p.getByRole('button',{name:w<900?'Открыть карту партнёров':'Развернуть карту партнёров',exact:true});
 const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
 const list=dialog.getByRole('group',{name:'Список подтверждённых СТО'});
 const search=list.getByRole('searchbox',{name:'Поиск по названию'});
 const target=list.getByRole('button',{name:north.name,exact:true});
 const focused=el=>el===document.activeElement;
 const visibleWindow=el=>{const r=el.getBoundingClientRect();return r.width>0&&r.height>0&&r.bottom>0&&r.top<innerHeight;};
 try{
  await p.goto(base+'/#/');await opener(from).click();
  await dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true}).click();
  await search.fill('Север');await target.waitFor();await search.focus();
  await dialog.evaluate(el=>{window.__qaMapBeforeResize=el;});
  const requestCount=loads;
  await p.setViewportSize({width:to,height:h});
  await p.waitForFunction(w=>matchMedia('(min-width: 900px)').matches===(w>=900),to);
  await dialog.waitFor();await search.waitFor();
  assert.equal(await dialog.evaluate(el=>window.__qaMapBeforeResize===el),true,'same map instance survives new guest layout');
  assert.equal(await search.inputValue(),'Север');assert.equal(await search.evaluate(focused),true);
  assert.equal(loads,requestCount,'resize must not re-read the map feed');
  if(out)await p.screenshot({path:out+'/directory-after-resize-'+from+'-'+to+'.png'});
  await target.press('Enter');
  const card=dialog.getByRole('complementary',{name:'Карточка партнёра'});
  const action=card.getByRole('link',{name:'Войти для выбора сервиса',exact:true});
  await action.waitFor();await action.focus();
  await p.setViewportSize({width:from,height:h});
  await p.waitForFunction(w=>matchMedia('(min-width: 900px)').matches===(w>=900),from);
  assert.equal(await action.getAttribute('href'),'#/explore/sto/'+north.id);
  assert.equal(await action.evaluate(focused),true);
  const markerOffset=await dialog.locator('.tr-network-marker').evaluateAll((markers,id)=>{const marker=markers.find(m=>m.getAttribute('aria-label')==='СТО '+id);if(!marker)return null;const surface=marker.parentElement.closest('.tr-network-viewport');return [parseFloat(marker.style.left)-surface.clientWidth/2,parseFloat(marker.style.top)-surface.clientHeight/2];},north.name);
  assert.ok(markerOffset&&markerOffset.every(n=>Math.abs(n)<2),'selected station stays at map center');
  if(out)await p.screenshot({path:out+'/partner-after-resize-'+to+'-'+from+'.png'});
  await p.setViewportSize({width:to,height:h});
  await p.waitForFunction(w=>matchMedia('(min-width: 900px)').matches===(w>=900),to);
  await action.press('Escape');await search.waitFor();assert.equal(await search.inputValue(),'Север');
  await search.press('Escape');
  await p.waitForFunction(()=>document.activeElement?.classList.contains('tr-network-list-trigger'));
  await dialog.getByRole('button',{name:'Закрыть карту',exact:true}).press('Enter');
  await dialog.waitFor({state:'hidden'});await opener(to).waitFor();
  assert.equal(await opener(to).evaluate(focused),true,'closing focuses visible opener of current layout');
  assert.equal(await opener(to).evaluate(visibleWindow),true,'focused opener is in viewport');
  // Real hash navigation still closes the map; Back restores current verified data.
  await opener(to).press('Enter');
  await dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true}).press('Enter');
  await search.fill('Север');await target.press('Enter');
  await action.press('Enter');
  await p.waitForURL('**/#/explore/sto/'+north.id);
  await dialog.waitFor({state:'hidden'});
  await p.goBack();await card.getByText(north.name,{exact:true}).waitFor();
  await action.press('Escape');await search.waitFor();
  assert.equal(await search.inputValue(),'Север');
  console.log('PASS partner map responsive continuity',from,to);
 }finally{await c.close();}
}));}finally{await browser.close();}
