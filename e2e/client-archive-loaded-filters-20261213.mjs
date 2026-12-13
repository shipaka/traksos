import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium} from 'playwright';
const base='http://archive-filters.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-archive-filters';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const order=(id,number,status,service,extra={})=>({id,number,status,service,description:'Учебный шаг',created_at:'2026-12-01T10:00:00Z',payment_method:'cash',v_brand:'Volvo',v_model:'FH4',...extra});
const rows=[order('root',9501,'completed','consult'),order('next',9502,'no_performer','electric',{consult_of:'root'}),order('other',9503,'cancelled','tow',{v_brand:'Scania',v_model:'R450'}),order('active',9504,'accepted','electric')];
const booking=(id,number,status,extra={})=>({id,number,status,statusName:status==='closed'?'Закрыта':'Отменена',whenDay:'2026-12-02',center:{name:'Учебная СТО'},needName:'Ремонт',vehicle:{brand:'MAN',model:'TGX'},...extra});
const bookings=[booking('linked',19901,'closed',{fromOrderId:'root'}),booking('loose',19902,'cancelled')];
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{for(const who of ['driver','owner'])for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 const writes=[],errors=[],searchLeaks=[];const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 let missing=true;
 try{
 await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-archive');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  if([...u.searchParams.values()].some(s=>s.includes('19901')||s.includes('9501')||s.includes('R450')))searchLeaks.push(u.search);
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-'+who,name:'Учебный клиент',roles:who==='driver'?['client','driver']:['client'],owner_id:who==='driver'?'qa-owner':null});
  if(a==='/api/orders')return ok(rows);
  if(a==='/api/bookings')return missing?r.fulfill({status:503,json:{error:'qa-only'}}):ok(bookings);
  return ok([]);
 });
 const link=(kind,id)=>p.locator('a[href="#/'+kind+'/'+id+'"]');
 const empty=()=>p.getByText('В загруженной истории совпадений нет.',{exact:true}).waitFor();
 const search=p.getByRole('searchbox',{name:'Номер, марка или модель'});
 await p.goto(base+'/#/orders/history');
 await p.getByText('Не удалось загрузить историю записей на СТО.',{exact:true}).waitFor();
 await p.getByText('Фильтры истории',{exact:true}).click();
 await search.fill('№ 19901');
 await p.getByText('Совпадений в доступной части нет. Дождитесь загрузки или повторите её.',{exact:true}).waitFor();
 assert.equal(await link('order','root').count(),0);
 missing=false;
 await p.getByRole('button',{name:'Повторить загрузку записей'}).click();
 await link('booking','linked').waitFor();
 assert.equal(await search.inputValue(),'№ 19901');
 assert.equal(await link('order','root').count(),1);
 assert.equal(await link('order','next').count(),1);
 assert.equal(await link('booking','loose').count(),0);
 assert.equal(await link('order','other').count(),0);
 const kind=p.getByRole('combobox',{name:'Тип работы'});
 const status=p.getByRole('combobox',{name:'Результат работы'});
 await kind.selectOption('order');await empty();
 await kind.selectOption('booking');await link('booking','linked').waitFor();
 await status.selectOption('cancelled');await empty();
 await status.selectOption('all');await kind.selectOption('all');
 await search.fill('scania R450');await link('order','other').waitFor();
 assert.equal(await link('booking','linked').count(),0);
 await search.fill('950');await empty();
 await search.fill('9504');await empty();
 await search.fill('№9501');await link('order','root').waitFor();
 assert.equal(await p.evaluate(()=>[location.href,...Object.values(localStorage),...Object.values(sessionStorage),JSON.stringify(history.state)].some(v=>v.includes('№9501'))),false);
 const reset=p.getByRole('button',{name:'Сбросить фильтры'});
 await reset.press('Enter');
 assert.equal(await search.evaluate(el=>document.activeElement===el),true);
 assert.equal(await search.inputValue(),'');
 assert.equal(await link('order','other').count(),1);
 assert.equal(await link('booking','loose').count(),1);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false);
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);assert.deepEqual(searchLeaks,[]);
 console.log('PASS client archive filters, grouped steps, partial load, no persistence',who,width,height);
 }finally{await c.close();}
}}finally{await b.close();}
