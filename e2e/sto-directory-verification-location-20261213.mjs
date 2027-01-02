import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://sto-directory-local.invalid',root=resolve('web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined,args:['--disable-dev-shm-usage']});
const caseId='11111111-2222-4333-8444-111111111119', deniedId='11111111-2222-4333-8444-111111111129';
const st=(id,name,distanceKm,load)=>({id,name,distanceKm,load,lat:distanceKm?59.81:null,lng:distanceKm?30.38:null,address:'Учебный адрес',hours:'08:00–21:00',brands:['DAF'],staff:{air:'own'},conditions:[],accepts:[],rating:distanceKm?3:4.9,reviews:1,verification:distanceKm?'approved':undefined,popularity:'new',closedToday:false,openNow:true,knowsBrand:null});
const busy={...st('busy','СТО · пять активных',4,5),conditions:['parking']},free=st('free','СТО · нет активных',null,0);
const unknown=st('unknown','СТО · число записей неизвестно',6,null);
const rows=[busy,free,unknown];

try{for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
 const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
 ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const reads=[],external=[],writes=[],errors=[];let caseReads=0,detailReviews=[];
 let release;const pending=new Promise(done=>{release=done;});
 try{
 await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-sto');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.svcsearch.v2:qa-owner',JSON.stringify({place:'center',radius:0,sort:'near'}));});
 await c.routeWebSocket('**/ws?*',()=>{});
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({status,json});
  if(u.origin!==base){external.push(u.origin);return r.abort();}
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404,body:''}));}
  if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return j({id:'qa-owner',roles:['client','owner'],name:'Учебный участник'});
  if(a==='/api/orders/'+caseId){
    caseReads++;reads.push(['case',caseReads===1?503:200]);
    if(caseReads===1)return j({error:'temporary',message:'Учебная ошибка'},503);
    await pending;return j({number:808,brand:'Scania',address:'Учебное место заявки',lat:59.73,lng:30.6});
  }
  if(a==='/api/orders/'+deniedId){reads.push(['denied',403]);return j({error:'forbidden',message:'Не показывать чужой адрес'},403);}
  if(a==='/api/vehicles')return j([{id:'qa-vehicle',brand:'DAF',model:'XF'}]);
  if(a==='/api/services'){reads.push(['list',u.searchParams.get('lat'),u.searchParams.get('lng'),u.searchParams.get('need'),u.searchParams.get('brand')]);return j(rows.map(x=>({...x,distanceKm:u.searchParams.has('lat')?x.distanceKm:null,knowsBrand:u.searchParams.has('brand')?x.id==='busy':null})));}
  if(a==='/api/services/busy')return j({...busy,reviews:detailReviews});
  if(a==='/api/services/free')return j({...free,reviews:[]});
  return j([]);
 });
 const p=await c.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
 await p.goto(base+'/#/services');
 const heading=p.getByRole('heading',{name:'Найти рембазу',exact:true});await heading.waitFor();
 const a=p.getByRole('link',{name:/СТО · пять активных/}),z=p.getByRole('link',{name:/СТО · нет активных/}),u=p.getByRole('link',{name:/СТО · число записей неизвестно/});
 await a.waitFor();await z.waitFor();await u.waitFor();
 await a.getByText('Учтено записей TrakSOS: 5',{exact:true}).waitFor();
 await z.getByText('Учтено записей TrakSOS: 0',{exact:true}).waitFor();
 await u.getByText('Число записей неизвестно',{exact:true}).waitFor();
 await p.getByText('Записи TrakSOS не показывают свободные посты. Время подтверждает СТО.',{exact:true}).waitFor();
 assert.equal(await p.getByText('свободно',{exact:true}).count(),0);
 const freeButton=p.getByRole('button',{name:'Меньше записей',exact:true});
 await freeButton.press('Enter');assert.equal(await freeButton.getAttribute('aria-pressed'),'true');
 const order=()=>a.evaluate(e=>[...e.parentElement.querySelectorAll('a')].map(x=>x.querySelector('b')?.textContent));
 assert.deepEqual(await order(),[free.name,busy.name,unknown.name]);
 await p.getByRole('button',{name:'Рейтинг',exact:true}).press('Enter');
 assert.deepEqual(await order(),[free.name,busy.name,unknown.name]);
 await p.getByRole('button',{name:'Ближе',exact:true}).press('Enter');
 assert.deepEqual(await order(),[busy.name,unknown.name,free.name]);
 assert.match(await a.innerText(),/Проверен/i);
 assert.doesNotMatch(await z.innerText(),/Проверен|Партнёр/i);
 // A linked service-category hint is an entry default, not a forced filter on Back.
 await p.goto(base+'/#/services?need=air');
 const air=p.getByRole('button',{name:'Пневматика',exact:true});
 const all=p.getByRole('button',{name:'Всё',exact:true});
 await a.waitFor();assert.equal(await air.getAttribute('aria-pressed'),'true');
 await all.press('Enter');await a.waitFor();
 assert.equal(await all.getAttribute('aria-pressed'),'true');
 assert.doesNotMatch(await a.getAttribute('href'),/need=/);
 await a.press('Enter');await p.getByRole('heading',{name:busy.name,exact:true}).waitFor();
 await p.goBack();await a.waitFor();
 assert.equal(await all.getAttribute('aria-pressed'),'true');
 assert.doesNotMatch(await a.getAttribute('href'),/need=/);
 assert.equal(reads.filter(x=>x[0]==='list').at(-1)[3],null);
 await a.press('Enter');await p.getByRole('heading',{name:busy.name,exact:true}).waitFor();
 await p.goto(base+'/#/services?need=air');await a.waitFor();
 assert.equal(await air.getAttribute('aria-pressed'),'true','fresh linked entry must still apply its hint');
 assert.match(await a.getAttribute('href'),/need=air/);
 // Save the real brand filter before entering a case whose brand is unavailable.
 await p.getByText('Фильтры',{exact:true}).click();
 await p.getByRole('checkbox',{name:'Знают DAF'}).check();
 await z.waitFor({state:'hidden'});
 await a.waitFor();
 await p.getByText('Фильтры · 1',{exact:true}).waitFor();
 await a.click();await p.getByRole('heading',{name:busy.name,exact:true}).waitFor();
 assert.match(await p.locator('main').innerText(),/Проверен/i);
 await p.goto(base+'/#/services?case='+caseId+'&need=air');
 const retry=p.getByRole('button',{name:'Повторить проверку места',exact:true});
 await retry.waitFor();await a.waitFor();await z.waitFor();
 await p.getByText('Фильтры',{exact:true}).waitFor();
 assert.equal(await p.getByRole('checkbox',{name:/Знают/}).count(),0);
 assert.equal(await p.getByText('Проверяем место обращения…',{exact:true}).count(),0);
 assert.ok(reads.some(x=>x[0]==='list'&&!x[1]&&!x[2]&&x[3]==='air'&&!x[4]));
 if(process.env.QA_SHOTS)await p.screenshot({path:process.env.QA_SHOTS+'/case-failed-'+w+'.png',fullPage:true});
 try {
   await retry.press('Enter');
   const checking=p.getByRole('button',{name:'Проверяем место…',exact:true});
   await checking.waitFor();
   assert.equal(await checking.getAttribute('aria-disabled'),'true');
   await checking.press('Enter');
   assert.equal(caseReads,2);
 }finally{release();}
 await p.getByText(/Адрес грузовика: Учебное место заявки/).waitFor();
 await a.waitFor();await z.waitFor({state:'hidden'});
 await p.getByText('Фильтры · 1',{exact:true}).waitFor();
 assert.ok(reads.some(x=>x[0]==='list'&&x[1]==='59.73'&&x[2]==='30.6'&&x[3]==='air'&&x[4]==='Scania'));
 assert.equal(await p.getByText(/Адрес грузовика: Учебное место заявки/).evaluate(e=>document.activeElement===e),true);
 assert.equal(caseReads,2);
 if(process.env.QA_SHOTS)await p.screenshot({path:process.env.QA_SHOTS+'/case-confirmed-'+w+'.png',fullPage:true});
 await p.goto(base+'/#/services?case='+deniedId+'&need=air');
 await p.getByText(/Заявка недоступна/).waitFor();await a.waitFor();await z.waitFor();
 await p.getByText('Фильтры',{exact:true}).waitFor();
 assert.equal(await retry.count(),0);assert.equal(await p.getByText(/Не показывать чужой адрес|Учебное место заявки/).count(),0);
 await p.getByRole('button',{name:'Изменить',exact:true}).press('Enter');
 await p.getByRole('button',{name:'Шушары',exact:true}).press('Enter');
 await p.locator('b').filter({hasText:/^Шушары$/}).waitFor();await a.waitFor();
 assert.ok(reads.some(x=>x[0]==='list'&&x[1]==='59.8'&&x[2]==='30.38'&&x[3]==='air'));
 await p.goto(base+'/#/services');
 await a.waitFor();
 const filters=p.locator('details').filter({hasText:'Фильтры'});
 if(await filters.getAttribute('open')===null)await filters.locator('summary').click();
 // Returning from an incident to the ordinary directory reactivates the saved
 // brand preference now that the garage brand is known. Reset via the real control.
 const brandFilter=filters.getByRole('checkbox',{name:'Знают DAF',exact:true});
 await brandFilter.waitFor();assert.equal(await brandFilter.isChecked(),true);
 await z.waitFor({state:'hidden'});await u.waitFor({state:'hidden'});
 await brandFilter.uncheck();await z.waitFor();await u.waitFor();
 await filters.getByText('Условия по анкете СТО',{exact:true}).waitFor();
 const parkingFilter=filters.getByRole('button',{name:'Стоянка для фуры',exact:true});
 await parkingFilter.click();await a.waitFor();await z.waitFor({state:'hidden'});await u.waitFor({state:'hidden'});
 await parkingFilter.click();await z.waitFor();await u.waitFor();
 await p.goto(base+'/#/services/busy');
 await p.getByRole('heading',{name:busy.name,exact:true}).waitFor();
 await p.getByText('Условия по анкете СТО',{exact:true}).waitFor();
 await p.getByText('Стоянка для фуры',{exact:true}).waitFor();
 await p.getByText('Сведения о стоянке не подтверждают её охрану или наличие свободного места.',{exact:true}).waitFor();
 await p.getByText('★ 3.0',{exact:true}).waitFor();
 await p.getByText('Показано отзывов: 0',{exact:true}).waitFor();
 await p.getByText('В карточке пока нет отзывов для показа.',{exact:true}).waitFor();
 detailReviews=[{stars:5,text:'Учебный отзыв',who:'Учебный клиент',at:'2026-12-13T04:30:01Z'}];
 await p.reload();await p.getByText('Показано отзывов: 1',{exact:true}).waitFor();
 await p.getByText('Учебный отзыв',{exact:true}).waitFor();
 await p.getByText('★ 3.0',{exact:true}).waitFor();
 assert.equal(await p.getByText(/\[object Object\]/).count(),0);
 await p.goto(base+'/#/services/free');
 await p.getByRole('heading',{name:free.name,exact:true}).waitFor();
 await p.getByText('Условия по анкете СТО',{exact:true}).waitFor();
 await p.getByText('Не указано',{exact:true}).waitFor();
 assert.equal(await p.getByText('Стоянка для фуры',{exact:true}).count(),0);
 await p.getByText('Показано отзывов: 0',{exact:true}).waitFor();
 console.log('PASS station declared parking and displayed review count',w,h);
 assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);assert.deepEqual(external,[]);
 assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
 console.log('PASS load count is not capacity',w,h);
 console.log('PASS order rating/free/near, verified list/detail, denied case, exact retry, no GPS fallback, dormant brand filter',w,h);
 }finally{await c.close();}
}}finally{await b.close();}

