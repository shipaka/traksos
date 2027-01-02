import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const base='http://vehicle-history-isolation.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-vehicle-history';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const t=(id,brand,model)=>({id,brand,model,year:2022,plate:id==='a'?'А101ВА78':'В202АА78',kind:'truck'});
const allTrucks=[t('a','Volvo','FH'),t('b','Scania','R')];
const item={id:'isolated-repair',status:'completed',created_at:'2026-12-10T18:00:00Z',description:'Учебный ремонт',service:'electric',lines:null};
const bookingStatuses=[['new','Новый запрос'],['clarify','Сервис уточняет'],['expected','Ожидаем'],
 ['arrived','Машина приехала'],['waiting_part','Ждём запчасть'],['invoiced','Счёт выставлен'],
 ['disputed','Спор по работам'],['future','Статус записи уточняется'],['ready','Готова'],['completed','Готово']];
const bookings=bookingStatuses.map(([status])=>({id:'booking-'+status,kind:'service',service:'service',status,
 created_at:item.created_at,amount:null,lines:null,
 description:['ready','completed'].includes(status)?'Учебная работа СТО':null}));
const mini={id:'isolated-diagnostic',kind:'diagnostic',at:'2026-12-10T18:20:00Z',title:'Учебная диагностика Mini',subtitle:null};
const valid=(id,page,items,diagnostics=[],nextPage=null)=>({vehicle:{id},page,nextPage,summary:{total:items.length,isPage:page>1||!!nextPage,spent:0},items,diagnostics});
const withAmount=(id,page,role,diagnostics=[],nextPage=null)=>{
 const amount=role==='owner'?1234500:null;
 const result=valid(id,page,[{...item,amount}],diagnostics,nextPage);
 result.summary.spent=amount;
 return result;
};
async function run([width,height],role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 let source='no-summary',holdRead=null,release;
 const reads=[],writes=[],errors=[];
 const aRead=q=>new URL(q.url()).pathname==='/api/vehicles/a/history';
 const hold=()=>{holdRead=new Promise(r=>release=r);return()=>{holdRead=null;release();};};
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','qa-vehicle-history');});
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   const ok=json=>r.fulfill({json});
   if(p==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
   if(p==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-owner':null});
   if(p==='/api/vehicles')return ok(allTrucks);
   if(p==='/api/me/mini-trailers')return ok({items:[{id:'q',brand:'Krone',model:'Cool Liner',plate:'С808КА78',year:2020,archived_at:null,revision:1,truck_id:null,truck_label:null}]});
   if(p==='/api/vehicles/b/history')return ok(source==='unpaged'?withAmount('b',1,role):valid('b',1,[]));
   if(p==='/api/vehicles/a/history'){
    const n=Number(u.searchParams.get('page'));const mode=source;reads.push([n,mode]);
    if(holdRead)await holdRead;
    if(mode==='503')return r.fulfill({status:503,json:{error:'Изолированный сбой'}});
    if(mode==='no-summary')return ok({items:[],diagnostics:[]});
    if(mode==='wrong-id')return ok(valid('b',n,[]));
    if(mode==='wrong-page')return ok(valid('a',1,[]));
    if(mode==='bad-repair')return ok(valid('a',n,[{...item,consult_hint:{hints:{not:'array'}}}],[mini]));
    if(mode==='records'){
     const result=withAmount('a',n,role,[mini],n===1?2:null);
     result.items.push(...bookings);result.summary.total=result.items.length;
     return ok(result);
    }
    return ok(valid('a',n,[]));
   }
   if(p.startsWith('/api/'))return ok([]);
   const f=resolve(root,p==='/'?'index.html':'.'+p);
   if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404,body:''});}
  });
  const a=page.locator('#garage-vehicle-a'),b=page.locator('#garage-vehicle-b');
  const trailer=page.locator('#garage-trailer-q');
  const err=a.getByText('Не удалось загрузить историю машины.',{exact:true});
  const retry=a.getByRole('button',{name:'Повторить загрузку истории',exact:true});
  const miniList=a.getByText('Диагностики Mini · показано 1',{exact:true});
  const result=a.getByRole('button',{name:/История · .*обращений/});
  const focusIs=loc=>loc.evaluate(e=>document.activeElement===e);
  const close=()=>page.getByText('Не удалось открыть раздел',{exact:true}).count();
  const shot=n=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'-'+n+'.png'}):Promise.resolve();
  await page.goto(base+'/#/garage');await a.getByRole('button',{name:/Volvo FH/}).press('Enter');await err.waitFor();
  await b.getByRole('button',{name:/Scania R/}).waitFor();await trailer.waitFor();
  assert.equal(await close(),0);assert.equal(await result.count(),0);assert.equal(await miniList.count(),0);
  if(process.env.QA_SHOTS){await err.scrollIntoViewIfNeeded();await shot('localized-no-summary');}

  source='wrong-id';let end=hold();let req=page.waitForRequest(aRead);
  await retry.press('Enter');await req;
  assert.equal(await focusIs(retry),true);assert.equal(await retry.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');assert.equal(reads.length,2);
  end();await err.waitFor();assert.equal(await focusIs(retry),true);
  assert.equal(await result.count(),0);
  source='records';await retry.press('Enter');await result.waitFor();assert.equal(await focusIs(result),true);
  if(role==='owner')assert.match(await result.innerText(),/Сумма завершённых обращений TrakSOS на странице: 12\s*345 ₽ \(не подтверждает оплату\)/);
   else assert.doesNotMatch(await result.innerText(),/Сумма завершённых обращений|12\s*345|не подтверждает оплату/);
   await miniList.waitFor();await a.locator('details[aria-label="Диагностики этой машины"] summary').press('Enter');await result.press('Enter');
  const repair=a.getByRole('link',{name:/Учебный ремонт/});
  await repair.waitFor();assert.equal(await repair.getAttribute('href'),'#/order/isolated-repair');
  await repair.getByText('Было: Учебный ремонт',{exact:true}).waitFor();
  for(const [status,label] of bookingStatuses){
   const row=a.locator('a[href="#/booking/booking-'+status+'"]');
   await row.getByText(label,{exact:false}).waitFor();
   assert.doesNotMatch(await row.innerText(),/в сервисе/);
   if(status==='arrived')assert.doesNotMatch(await row.innerText(),/На месте/);
   if(status==='ready'){
    await row.getByText('Работы по записи: Учебная работа СТО',{exact:true}).waitFor();
    assert.equal(await row.getByText('Сделано: Учебная работа СТО',{exact:true}).count(),0);
   }
   if(status==='completed')await row.getByText('Сделано: Учебная работа СТО',{exact:true}).waitFor();
  }
  const next=()=>a.getByRole('button',{name:'Далее',exact:true});

  source='503';await next().press('Enter');await err.waitFor();
  await miniList.waitFor();await a.getByText(/Диагностики показаны по последней успешной загрузке/).waitFor();
  assert.deepEqual(reads.at(-1),[2,'503']);
  source='wrong-page';await retry.press('Enter');await err.waitFor();
  await miniList.waitFor({state:'hidden'});assert.equal(await close(),0);
  assert.deepEqual(reads.at(-1),[2,'wrong-page']);
  source='bad-repair';await retry.press('Enter');await err.waitFor();
  assert.equal(await miniList.count(),0);assert.equal(await close(),0);
  source='empty';await retry.press('Enter');await result.waitFor();
  assert.match(await result.innerText(),/обращений 0/);assert.equal(await focusIs(result),true);
  await b.getByRole('button',{name:/Scania R/}).press('Enter');
  await b.getByRole('button',{name:/История · обращений 0/}).waitFor();await trailer.waitFor();
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  source='unpaged';await page.reload();await b.getByRole('button',{name:/Scania R/}).press('Enter');
   const single=b.getByRole('button',{name:/История · обращений 1/});
   await single.waitFor();
   if(role==='owner'){
     assert.match(await single.innerText(),/Сумма завершённых обращений TrakSOS: 12\s*345 ₽ \(не подтверждает оплату\)/);
     assert.doesNotMatch(await single.innerText(),/на странице/);
   }else assert.doesNotMatch(await single.innerText(),/Сумма завершённых обращений|12\s*345|не подтверждает оплату/);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS workshop booking history status is not vehicle arrival',role,width,height);
   console.log('PASS vehicle history completed amount is not payment confirmation',role,width,height);
   console.log('PASS vehicle history isolation, retry and correct page',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,height,reads,errors,url:page.url(),body:(await page.locator('body').innerText()).slice(0,350)}));throw e;}
 finally{release?.();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['owner','driver'].map(role=>run(dims,role)));}finally{await browser.close();}
