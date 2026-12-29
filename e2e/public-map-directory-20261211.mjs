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
  await p.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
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
  // QA24H-34-05: project a verified station into the clustering margin,
  // outside the actual clipped viewport, and bring it back by real controls.
  await zoom.press('Enter');
  const surface=dialog.locator('.tr-network-viewport');
  const mapWidth=await surface.evaluate(e=>e.clientWidth);
  const edge={id:'training-edge',kind:'service',name:'Край карты — учебная СТО',lat:60,
    lng:93+(-30-mapWidth/2)*360/2048};
  const partlyVisible={...edge,lng:93+(-12-mapWidth/2)*360/2048};
  const label='СТО '+edge.name;
  const edgePin=dialog.locator('.tr-network-marker[aria-label="'+label+'"]');
  const visiblePin=dialog.getByRole('button',{name:label,exact:true});
  const expectEdge=async visible=>{
    await p.waitForFunction(({label,visible})=>{
      const node=document.querySelector('.tr-network-viewport');
      const marker=Array.from(node?.querySelectorAll('.tr-network-marker')??[]).find(e=>e.getAttribute('aria-label')===label);
      if(!marker||!node)return false;
      const a=node.getBoundingClientRect(),r=marker.getBoundingClientRect(),left=a.left+node.clientLeft;
      const intersects=r.right>left&&r.left<left+node.clientWidth&&r.bottom>a.top+node.clientTop&&r.top<a.top+node.clientTop+node.clientHeight;
      return intersects===visible&&marker.tabIndex===(visible?0:-1)&&marker.getAttribute('aria-hidden')===(visible?null:'true');
    },{label,visible});
    assert.equal(await visiblePin.count(),visible?1:0);
  };
  await refresh([north,edge]);
  await expectEdge(false);
  assert.equal(await edgePin.count(),1,'offscreen pin remains a real projected point');
  await surface.focus();
  for(let n=0;n<12;n++){
    await p.keyboard.press('Tab');
    assert.equal(await edgePin.evaluate(active),false,'Tab cannot enter a clipped marker');
  }
  await surface.focus();
  await p.keyboard.press('ArrowLeft');
  await expectEdge(true);
  await p.keyboard.press('ArrowRight');
  await expectEdge(false);
  // A partially visible pin is still reachable; a feed update that moves
  // its same grid cell out of view transfers focus before hiding it from AT.
  await refresh([north,partlyVisible]);await expectEdge(true);
  await visiblePin.focus();
  await refresh([north,edge]);await expectEdge(false);
  assert.equal(await surface.evaluate(active),true,'focus moves to the map when its pin is clipped');
  await trigger.press('Enter');
  await search.fill(edge.name);
  await list.getByRole('button',{name:edge.name,exact:true}).press('Enter');
  const edgeCard=dialog.getByRole('complementary',{name:'Карточка партнёра'});
  await edgeCard.getByText(edge.name,{exact:true}).waitFor();
  assert.equal(await edgeCard.getByRole('link',{name:'Войти для выбора сервиса'}).getAttribute('href'),'#/explore/sto/'+edge.id);
  console.log('PASS QA24H-34-05 clipped map markers',width,height);
  if(width===1440){
    // Both visible desktop controls open the same modal. The secondary
    // opener must expose the same dialog semantics to assistive technology.
    const close=dialog.getByRole('button',{name:'Закрыть карту',exact:true});
    await close.press('Enter');await dialog.waitFor({state:'hidden'});
    const primary=p.getByRole('button',{name:'Развернуть карту партнёров',exact:true});
    const footer=p.getByRole('button',{name:'Подробнее о покрытии →',exact:true});
    await footer.waitFor();assert.equal(await footer.getAttribute('aria-haspopup'),'dialog');
    assert.equal(await footer.getAttribute('aria-expanded'),'false');
    assert.equal(await primary.getAttribute('aria-haspopup'),'dialog');
    await footer.press('Enter');await dialog.waitFor();
    assert.equal(await p.locator('.owner20-map-footer-open').getAttribute('aria-expanded'),'true');
    assert.equal(await p.locator('.owner20-map-open').getAttribute('aria-expanded'),'true');
    await close.press('Enter');await dialog.waitFor({state:'hidden'});
    await p.waitForFunction(el=>document.activeElement===el,await footer.elementHandle());
    assert.equal(await footer.getAttribute('aria-expanded'),'false');
    assert.equal(await primary.getAttribute('aria-expanded'),'false');
    console.log('PASS keyboard secondary partner-map opener with dialog semantics',width,height);
  }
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
 const opener=w=>p.getByRole('button',{name:'Развернуть карту партнёров',exact:true});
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
  // The media query settles before ResizeObserver's React size update may
  // commit the marker coordinates. Poll the actual selected marker against
  // the current viewport, retaining the exact original tolerance.
  const centered=await p.waitForFunction(id=>{
   const surface=document.querySelector('.tr-network-dialog .tr-network-viewport');
   const marker=Array.from(surface?.querySelectorAll('.tr-network-marker')??[]).find(m=>m.getAttribute('aria-label')==='СТО '+id);
   if(!marker)return false;
   const offset=[parseFloat(marker.style.left)-surface.clientWidth/2,parseFloat(marker.style.top)-surface.clientHeight/2];
   return offset.every(n=>Math.abs(n)<2)?offset:false;
  },north.name,{timeout:6000});
  const markerOffset=await centered.jsonValue();
  assert.ok(markerOffset&&markerOffset.every(n=>Math.abs(n)<2),'selected station stays at map center');
  assert.equal(await action.getAttribute('href'),'#/explore/sto/'+north.id,'selected station must not change while resize settles');
  assert.equal(await action.evaluate(focused),true,'resize settling must not steal keyboard focus');
  assert.equal(await dialog.evaluate(el=>window.__qaMapBeforeResize===el),true,'same map instance survives return resize');
  assert.equal(loads,requestCount,'return resize must not re-read the map feed');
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
}));
// #432 QA24H-69-01/02: guest keyboard continuity without any server writes.
await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},isMobile:width<900,hasTouch:width<900,
  timezoneId:width===1440?'Pacific/Honolulu':width===390?'Asia/Vladivostok':width===568?'UTC':'Europe/Moscow',
  userAgent:width<900?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block'});
 const p=await c.newPage();p.setDefaultTimeout(8500);
 await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 let points=[],release;
 const ready=new Promise(r=>release=r);
 const errors=[];p.on('pageerror',e=>errors.push(e.message));
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url());
  if(q.method()!=='GET')return r.abort();
  if(u.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
  if(u.origin!==base)return r.abort();
  if(u.pathname==='/api/public/partner-map'){
   await ready;return r.fulfill({json:{source:'verified_stationary_opt_in',points}});
  }
  if(u.pathname==='/api/offers/current/privacy')return r.fulfill({json:{
   audience:'privacy',version:'QA-69',effective_at:'2026-11-30T21:15:00Z',body:'# Учебная политика QA-69'}});
  return r.continue();
 });
 const focus=e=>e===document.activeElement;
 const shot=label=>out?p.screenshot({path:out+'/continuity-'+label+'-'+width+'.png'}):undefined;
 try{
  await p.goto(base+'/#/');
  await p.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
  const map=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  const surface=map.locator('.tr-network-viewport');
  const actualWidth=await surface.evaluate(el=>el.clientWidth);
  // One old grid bucket intentionally away from the new map center.
  const rel=Math.floor(actualWidth/108)*54+81-actualWidth/2;
  const labels=['Север Дизель','Запад Дизель'];
  points=[-8,8].map((delta,i)=>({kind:'service',id:'qa69-'+i,name:labels[i],
   lat:60,lng:93+(rel+delta)*360/2048}));
  release();
  const group=map.getByRole('button',{name:'Показать 2 партнёров поблизости',exact:true});
  await group.focus();await shot('cluster');
  await p.keyboard.press('Enter');
  const first=map.getByRole('button',{name:'СТО '+labels[0],exact:true});
  const second=map.getByRole('button',{name:'СТО '+labels[1],exact:true});
  await first.waitFor();await second.waitFor();
  assert.ok(await first.evaluate(focus),'the first of the new pins owns keyboard focus');
  const firstBox=await first.boundingBox(),surfaceBox=await surface.boundingBox();
  assert.ok(firstBox.x+firstBox.width/2>surfaceBox.x&&firstBox.x+firstBox.width/2<surfaceBox.x+surfaceBox.width);
  await shot('first-pin');
  await p.keyboard.press('Tab');assert.ok(await second.evaluate(focus),'the next pin stays in order');
  await p.keyboard.press('Enter');await map.getByRole('complementary',{name:'Карточка партнёра'}).getByText(labels[1],{exact:true}).waitFor();
  await map.getByRole('button',{name:'Закрыть карту',exact:true}).click();
  await map.waitFor({state:'hidden'});

  await p.goto(base+'/#/offers');
  const card=p.locator('.guest-info-grid a[href="#/offer/privacy"]');
  await card.focus();
  await p.keyboard.press('Enter');
  await p.getByRole('heading',{name:'Учебная политика QA-69'}).waitFor();
  // It is already December 1 in Moscow while still November 30
  // for two of these browser time zones. Keep date, time and МСК together.
  // Chromium builds may render the short Russian year as 26 or 2026.
  // The actual Moscow day, month, hour/minute and zone must still match.
  const edition=p.locator('.offer-text .note').filter({hasText:/^Редакция QA-69 · с 01\.12\.(?:20)?26,?\s+00:15 МСК$/});
  await edition.waitFor();
  for(let n=0;n<2;n++){
   await p.goBack();await card.waitFor();
   await p.waitForFunction(el=>{
    const b=el.getBoundingClientRect();
    return el===document.activeElement&&b.top>=0&&b.bottom<=innerHeight;
   },await card.elementHandle());
   if(n===0){await shot('document-back');await p.goForward();await p.getByRole('heading',{name:'Учебная политика QA-69'}).waitFor();await edition.waitFor();}
  }
  await p.keyboard.press('Tab');
  assert.ok(await p.locator('.guest-info-grid a[href="#/offer/insurer"]').evaluate(focus));
  // A new gallery entry is independent of the previous history entry.
  await p.goto(base+'/#/');await p.goto(base+'/#/offers');await card.waitFor();
  assert.equal(await card.evaluate(focus),false);
  assert.deepEqual(errors,[]);
  console.log('PASS guest map and document keyboard continuity + Moscow effective date',width,height);
 }finally{release();await c.close();}
}));}finally{await browser.close();}

// Short landscape viewports on both sides of the 900px guest-shell breakpoint.
// #432 QA24H-76-01: min-height must not move any part of the dialog offscreen.
const shortBrowser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{await Promise.all([[720,320],[740,360],[844,390],[900,360]].map(async([width,height])=>{
 const c=await shortBrowser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===720?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
  await c.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
   if(u.origin!==base||r.request().method()!=='GET')return r.abort();
   if(u.pathname==='/api/public/partner-map')return r.fulfill({json:{source:'verified_stationary_opt_in',points:[north,other]}});
   return r.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(7000);
  await p.goto(base+'/#/');
  const opener=p.getByRole('button',{name:'Развернуть карту партнёров',exact:true});
  await opener.press('Enter');
  const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  const close=dialog.getByRole('button',{name:'Закрыть карту',exact:true});
  await dialog.waitFor();
  await dialog.evaluate(e=>Promise.all(e.getAnimations().map(a=>a.finished.catch(()=>{}))));
  const crop=await dialog.evaluate(e=>{
   const boundary=[e,e.querySelector('.tr-network-heading b'),e.querySelector('.tr-network-close'),e.querySelector('.tr-network-attribution')]
     .map(el=>el.getBoundingClientRect());
   return boundary.map(r=>[r.top,r.bottom,innerHeight]);
  });
  if(out)await p.screenshot({path:out+'/map-short-'+width+'x'+height+'.png'});
  assert.ok(crop.every(([top,bottom,vh])=>top>=0&&bottom<=vh+1),width+'x'+height+' clipped map controls or attribution: '+JSON.stringify(crop));
  assert.ok(await close.evaluate(e=>{const r=e.getBoundingClientRect();return r.height>=44&&r.width>=44&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));}));
  const directory=dialog.getByRole('button',{name:'Показать партнёров (2)'});
  await directory.press('Enter');
  await dialog.getByRole('button',{name:north.name,exact:true}).press('Enter');
  await dialog.getByRole('link',{name:'Войти для выбора сервиса'}).waitFor();
  await close.press('Escape');
  await dialog.getByRole('link',{name:'Войти для выбора сервиса'}).waitFor({state:'hidden'});
  await close.press('Enter');
  await dialog.waitFor({state:'hidden'});
  await p.waitForFunction(el=>document.activeElement===el,await opener.elementHandle());
  console.log('PASS short public map',width,height);
 }finally{await c.close();}
}));}finally{await shortBrowser.close();}

// #328/#329: actual specialty controls and fresh server-filtered feeds.
const filterBrowser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{await Promise.all([[320,568],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await filterBrowser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const requests=[];let empty=false,wrong=false;
 await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 await c.route('**/*',r=>{
   const u=new URL(r.request().url());
   if(u.hostname==='tile.openstreetmap.org')return r.fulfill({body:svg,contentType:'image/svg+xml'});
   if(u.origin!==base||r.request().method()!=='GET')return r.abort();
   if(u.pathname==='/api/public/partner-map'){
     const need=u.searchParams.get('need');requests.push(need);
     return r.fulfill({json:{source:'verified_stationary_opt_in',
       ...(need&&!wrong?{need}:{}),points:need==='refrigeration'?[north]:need==='truck_wash'?(empty?[]:[other]):[north,other]}});
   }
   return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(8500);
 try{
   await p.goto(base+'/#/');
   await p.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
   const dialog=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
   const select=dialog.getByRole('combobox',{name:'Специализация СТО'});
   const trigger=n=>dialog.getByRole('button',{name:'Показать партнёров ('+n+')',exact:true});
   const list=dialog.getByRole('group',{name:'Список подтверждённых СТО'});
   await trigger(2).waitFor();
   await select.selectOption('refrigeration');
   await trigger(1).click();
   await list.getByRole('button',{name:north.name,exact:true}).waitFor();
   assert.equal(await list.getByRole('button',{name:other.name,exact:true}).count(),0);
   await list.getByRole('button',{name:north.name,exact:true}).click();
   const card=dialog.getByRole('complementary',{name:'Карточка партнёра'});
   await card.getByRole('link',{name:'Войти для выбора сервиса'}).click();
   await p.waitForURL('**/#/explore/sto/'+north.id);
   await p.goBack();await card.getByText(north.name,{exact:true}).waitFor();
   assert.equal(await select.inputValue(),'refrigeration');
   empty=true;await select.selectOption('truck_wash');
   await dialog.getByText(/Нет подтверждённых СТО с выбранной специализацией/).waitFor();
   assert.equal(await card.count(),0);assert.equal(await dialog.locator('.tr-network-marker').count(),0);
   wrong=true;empty=false;
   await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
   await dialog.getByText(/Данные сети временно недоступны/).waitFor();
   assert.equal(await dialog.locator('.tr-network-marker').count(),0);
   wrong=false;
   await dialog.getByRole('button',{name:'Повторить загрузку',exact:true}).click();
   await trigger(1).click();
   await list.getByRole('button',{name:other.name,exact:true}).waitFor();
   assert.equal(await list.getByRole('button',{name:north.name,exact:true}).count(),0);
   await select.selectOption('');await trigger(2).waitFor();
   assert.ok(requests.includes(null)&&requests.includes('refrigeration')&&requests.includes('truck_wash'));
   console.log('PASS public map specialty, empty, wrong-scope rejection, retry and Back',width,height);
 }finally{await c.close();}
}));}finally{await filterBrowser.close();}

// Cluster choice and basemap recovery use the same local-only acceptance suite.
await import("./public-map-cluster-tile-retry-20261213.mjs");
