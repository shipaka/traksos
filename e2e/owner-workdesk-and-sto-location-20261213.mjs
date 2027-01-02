import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';

const base='http://owner-location-qa.invalid',root=resolve('web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const id=n=>'11111111-2222-4333-8444-'+String(n).padStart(12,'0');
const cars=[{id:id(7011),kind:'truck',brand:'DAF',model:'XF105',year:2015},{id:id(7012),kind:'truck',brand:'Volvo',model:'FH',year:2018}];
const orders=[
 {id:id(701),number:840701,service:'electric',status:'working',address:'Учебный адрес A',description:'Учебная заявка A',vehicle:cars[0]},
 {id:id(702),number:840702,service:'tow',status:'accepted',address:'Учебный адрес B',description:'Учебная заявка B',vehicle:cars[1]},
];
const views=[[900,700],[1440,900],[1536,864],[320,568],[390,844],[568,320]];
const screenshots=process.env.QA_SHOTS;
if(screenshots)await fs.mkdir(screenshots,{recursive:true});
async function open(width,height,role='owner',fault=null){
 const wide=width>=900,ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(wide?{}:{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],serviceReads=[],fleetReads=[];
 page.on('pageerror',e=>errors.push(String(e)));
 await ctx.addInitScript(()=>{
  localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-owner-location');
  window.qaGpsCalls=0;
  Object.defineProperty(navigator,'geolocation',{configurable:true,value:{getCurrentPosition(_yes,no){window.qaGpsCalls++;queueMicrotask(()=>no({code:1,message:'Permission denied (fixture)'}));}}});
 });
 await ctx.routeWebSocket('**/ws?*',()=>{});
 await ctx.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(q.method()+' '+a);return r.abort();}
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
  if(a==='/api/me')return ok({id:id(role==='owner'?1:2),name:'Учебный пользователь',roles:role==='owner'?['client']:['driver'],owner_id:role==='owner'?null:id(1)});
  if(a==='/api/orders')return ok(fault==='active'?orders:fault==='confirmation'||fault==='consult-confirmation'?[{...orders[0],service:fault==='consult-confirmation'?'consult':'electric',status:'awaiting_confirmation'}]:[]);
  if(a.startsWith('/api/orders/')){
    const o=orders.find(o=>o.id===a.split('/').at(-1));
    return ok(o&&(fault==='confirmation'||fault==='consult-confirmation')?{...o,service:fault==='consult-confirmation'?'consult':'electric',status:'awaiting_confirmation'}:o??{});
  }
  if(a==='/api/fleet'){
   fleetReads.push(a);
   return fault==='fleet-retry'&&fleetReads.length===1?r.fulfill({status:503,json:{error:'fixture_only',message:'Учебный сбой'}}):ok({cars,pending:[]});
  }
  if(a==='/api/vehicles')return ok(cars);
  if(a==='/api/services'){serviceReads.push(u.searchParams.toString());return ok([]);}
  if(a.startsWith('/api/'))return ok([]);
  const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
  return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
 });
 return {page,ctx,writes,errors,serviceReads,fleetReads,wide,shot:label=>screenshots&&[390,1440].includes(width)?page.screenshot({path:screenshots+'/'+width+'-'+label+'.png',fullPage:true,animations:'disabled'}):Promise.resolve()};
}
const active=el=>el===document.activeElement;
async function owner(width,height,fault){
 const {ctx,page:p,writes,errors,wide,fleetReads,shot}=await open(width,height,'owner',fault);
 try{
  await p.goto(base+'/#/');
  if(!wide){
   const open=p.locator('main').getByRole('link',{name:/Моя техника/});
   await open.waitFor();assert.equal(await open.count(),1);
   assert.equal(await p.locator('.approved-pc-fleet-list').count(),0);
   assert.equal(await open.getAttribute('href'),'#/garage');
   await shot('mobile-workdesk-'+fault);
  }else{
   const pane=p.locator('.approved-pc-fleet-list');
   await pane.getByRole('heading',{name:'Техника автопарка',exact:true}).waitFor();
   if(fault==='fleet-retry'){
    const retry=pane.getByRole('button',{name:'Обновить',exact:true});
    await retry.waitFor();assert.ok(await pane.getByText('Учебный сбой',{exact:false}).isVisible());
    const readback=p.waitForResponse(r=>new URL(r.url()).pathname==='/api/fleet'&&r.request().method()==='GET'&&r.ok());
    await retry.press('Enter');await readback;assert.equal(fleetReads.length,2);
   }
   const photo=pane.locator('a.approved-pc-fleet-vehicle');
   await photo.first().waitFor(); assert.equal(await photo.count(),2);
   assert.equal(await p.locator('main').getByRole('heading',{name:'Техника автопарка',exact:true}).count(),1);
   assert.equal(await p.locator('main').getByRole('heading',{name:/^Мои машины/}).count(),0);
   const summary=p.locator('.approved-pc-pane').filter({has:p.getByRole('heading',{name:'Сводка автопарка',exact:true})});
   assert.equal(await summary.locator('a').count(),0);assert.ok(await summary.getByText(/Машин в автопарке:/).isVisible());
   assert.equal(await pane.locator('a[href="#/fleet"]').count(),1);
   const hashes=await photo.evaluateAll(v=>v.map(a=>a.getAttribute('href')));assert.deepEqual(hashes,cars.map(c=>'#/garage/'+c.id));
   await p.waitForFunction(()=>[...document.querySelectorAll('.approved-pc-fleet-list img')].length===2&&[...document.querySelectorAll('.approved-pc-fleet-list img')].every(i=>i.complete&&i.naturalWidth>0));
   const metrics=await photo.evaluateAll(rows=>rows.map(a=>{const i=a.querySelector('img'),rect=i.getBoundingClientRect();return [getComputedStyle(i).objectFit,rect.width,rect.height,i.alt]}));
   assert.ok(metrics.every(([fit,w,h])=>fit==='contain'&&w>=135&&h>=70),JSON.stringify(metrics));
   assert.ok(metrics[0][3].includes('DAF XF105')&&metrics[1][3].includes('Volvo FH'));
   if(fault==='active'){
    const second=p.locator('.approved-pc-order-table').getByRole('button',{name:'Открыть заявку №840702',exact:true});
    const heading=p.locator('#owner-desk-selected-order');
    await p.getByRole('heading',{name:/№840701/}).first().waitFor();
    await second.scrollIntoViewIfNeeded();
    assert.ok(await heading.evaluate(e=>e.getBoundingClientRect().bottom<0),'test must start below the selected case');
    await second.press('Enter');
    await p.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return e?.id==='owner-desk-selected-order'&&e.textContent.includes('840702')&&r.top>=80&&r.bottom<=innerHeight});
    assert.match(await p.locator('#owner-desk-selected-order-panel').getAttribute('aria-labelledby'),/owner-desk-selected-order/);
    assert.ok(await p.getByRole('link',{name:/Открыть заявку №840702/}).first().isVisible());
    await shot('selected-workdesk');
    const again=p.locator('.approved-pc-order-table').getByRole('button',{name:'Открыть заявку №840702',exact:true});
    await again.press('Enter');
    await p.waitForFunction(()=>document.activeElement?.id==='owner-desk-selected-order'&&document.activeElement.textContent.includes('840702'));
    const top=p.locator('.approved-pc-active-order-nav').getByRole('tab',{name:/840701/});
    await top.press('Enter');await p.waitForFunction(()=>document.querySelector('#owner-desk-selected-order')?.textContent.includes('840701'));
    assert.equal(await top.evaluate(active),true,'top tab must not steal focus');
   }else if(fault==='consult-confirmation'){
    const panel=p.locator('#owner-desk-selected-order-panel');
    await panel.getByText('Подтвердите консультацию',{exact:true}).waitFor();
    await panel.getByText('Консультация без выезда',{exact:true}).waitFor();
    assert.equal(await panel.getByLabel('Этапы заявки',{exact:true}).count(),0);
    assert.equal(await panel.locator('.approved-pc-live-map').count(),0);
    assert.doesNotMatch(await panel.innerText(),/Подтвердите сумму|Выехал|На месте|Завершено|местоположение исполнителя|GPS/);
    assert.equal(await panel.getByRole('link',{name:'Открыть заявку и следующий шаг'}).getAttribute('href'),'#/order/'+orders[0].id);
    await shot('consult-confirmation');
   }else if(fault==='confirmation'){
    const panel=p.locator('#owner-desk-selected-order-panel');
    await panel.getByText('Подтвердите сумму',{exact:true}).waitFor();
    const ribbon=panel.getByLabel('Этапы заявки',{exact:true});
    await ribbon.locator('.current').waitFor();
    assert.equal(await ribbon.locator('span').count(),6);
    assert.equal(await ribbon.locator('.current').innerText(),'Сумма');
    assert.equal(await ribbon.getByText('Завершено',{exact:true}).count(),0);
    assert.equal(await ribbon.locator('.done').count(),5);
    assert.equal(await ribbon.getByText('Сумма',{exact:true}).getAttribute('class'),'current');
   }else{
    assert.ok(await p.getByText(/Нет активных заявок/).first().isVisible());
    await shot('empty-workdesk');
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS workdesk',width,height,fault);
 }finally{await ctx.close();}
}
async function district(width,height,role='owner'){
 const {ctx,page:p,writes,errors,serviceReads,shot}=await open(width,height,role);
 try{
  await p.goto(base+'/#/services');
  const choose=p.getByRole('button',{name:'Выбрать район',exact:true});
  await choose.waitFor();assert.equal(await choose.getAttribute('aria-expanded'),'false');
  await choose.press('Enter');
  const done=p.getByRole('button',{name:'Готово',exact:true});
  const group=p.getByRole('group',{name:'Откуда искать СТО',exact:true});
  await group.waitFor();assert.equal(await done.getAttribute('aria-expanded'),'true');
  assert.equal(await done.getAttribute('aria-controls'),await group.getAttribute('id'));
  await shot('location-open');
  const area=group.getByRole('button',{name:'Центр СПб',exact:true});
  await area.press('Enter');
  const edit=p.getByRole('button',{name:'Изменить',exact:true});await edit.waitFor();
  assert.equal(await edit.evaluate(active),true);
  assert.equal(await edit.getAttribute('aria-expanded'),'false');
  assert.equal(await edit.getAttribute('aria-describedby'),'sto-search-selected-place');
  assert.equal(await p.locator('#sto-search-selected-place').innerText(),'Центр СПб');
  assert.equal(await group.isVisible(),false);
  await p.waitForFunction(()=>window.qaGpsCalls===1);
  await p.keyboard.press('Tab');assert.equal(await p.getByRole('button',{name:'Всё',exact:true}).evaluate(active),true);
  const escape=await edit.getAttribute('aria-controls');
  await edit.press('Enter');await area.waitFor();assert.equal(await area.getAttribute('aria-pressed'),'true');
  await area.press('Escape');assert.equal(await edit.evaluate(active),true);assert.equal(await p.locator('#'+escape).isVisible(),false);
  assert.equal(await p.evaluate(()=>window.qaGpsCalls),1);
  assert.ok(serviceReads.some(read=>new URLSearchParams(read).has('lat')));
  await shot('location-chosen');
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS district',width,height,role);
 }finally{await ctx.close();}
}
try{
 for(const [w,h] of views)await owner(w,h,w>=900?'active':'empty');
 for(const [w,h] of views.slice(0,3))await owner(w,h,'empty');
 await owner(1440,900,'fleet-retry');
 await owner(1440,900,'confirmation');
 await owner(900,700,'consult-confirmation');
 for(const [w,h] of views)await district(w,h);
 await district(390,844,'driver');
}finally{await browser.close();}
