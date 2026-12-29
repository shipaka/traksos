import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const base='http://qa-garage-overview.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-garage-list-read';
const types={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const tr=(id,brand,model)=>({id,brand,model,year:2022,plate:id==='a'?'А101ВА78':'В202АА78',kind:'truck'});
const cars=[tr('a','Volvo','FH'),{...tr('b','Scania','R'),trailer_plate:'С303КА78'}];
const latch=()=>{let release;return {promise:new Promise(r=>release=r),release:()=>release()};};
async function run([width,height],role){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 let listMode='first-fail',ticket=latch(),manual=null,manualEntered=null,recheck=null;const sockets=[];
 const listReads=[],writes=[],errors=[];
 const requestAt=(name)=>q=>new URL(q.url()).pathname===name;
 const sample=()=>page.evaluate(()=>{
  const a=document.activeElement,r=a?.getBoundingClientRect();
  return {tag:a?.tagName,text:a===document.body?'':a?.textContent?.trim().slice(0,105),hit:!!r&&a?.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)),y:Math.round(r?.y||0)};
 });
 const shot=s=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'-'+s+'.png'}):Promise.resolve();
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await ctx.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','qa-overview');});
  await ctx.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&p==='/api/auth/realtime-ticket'){if(ticket)await ticket.promise;return r.fulfill({json:{ticket:'qa-only'}});}
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   const ok=json=>r.fulfill({json});
   const fail=()=>r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
   if(p==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
   if(p==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-owner':null});
   if(p==='/api/vehicles'){
    const mode=listMode;listReads.push(mode);
    if(mode==='first-fail'||mode==='socket-fail')return fail();
    if(mode==='manual'&&manual){
     const held=manual;manualEntered?.release();await held.promise;
    }
     if(mode==='partial')return ok({items:cars});
    if(mode==='bad-row')return ok([{...cars[0],brand:{not:'text'}}]);
    if(mode==='empty')return ok([]);
    if(mode==='new'){
     if(recheck)await recheck.promise;
     return ok([{...cars[0],plate:'Н777ВА78'},cars[1]]);
    }
    return ok(cars);
   }
   if(p==='/api/vehicle-service-requests')return ok([]);
   if(p==='/api/me/mini-trailers')return ok({items:[{id:'safe',brand:'Krone',model:'Cool Liner',plate:'С808КА78',year:2020,archived_at:null,revision:1,truck_id:null,truck_label:null}]});
   if(/^\/api\/vehicles\/[^/]+\/history$/.test(p))return ok({summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],page:1,nextPage:null});
   if(p.startsWith('/api/'))return ok([]);
   const f=resolve(root,p==='/'?'index.html':'.'+p);
   if(!f.startsWith(root+'/'))return r.abort();
   try{await fs.access(f);return r.fulfill({path:f,contentType:types[extname(f)]});}catch{return r.fulfill({status:404,body:''});}
  });

  const main=page.locator('main.client-garage-page');
  const retry=main.getByRole('button',{name:'Повторить загрузку транспорта',exact:true});
  const field=main.getByRole('searchbox',{name:'Найти машину'});
  const section=main.locator('#garage-trailers-section');
  const error=main.getByText('Не удалось загрузить список машин.',{exact:true});
  const focusIs=el=>el.evaluate(n=>document.activeElement===n);
  const a=main.locator('#garage-vehicle-a');
  async function checkVisibleFocus(loc){
   const el=await loc.elementHandle();
   try{await page.waitForFunction(e=>{
     const r=e.getBoundingClientRect();
     return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   },el);}
   finally{await el?.dispose();}
  }
  await page.goto(base+'/#/garage');await retry.waitFor();assert.deepEqual(listReads,['first-fail']);
  // A request event can fire before this route handler snapshots listMode.
  // Hold the real manual response before releasing the first socket ticket.
  manual=latch();manualEntered=latch();listMode='manual';
  await retry.press('Enter');
  await Promise.race([manualEntered.promise, page.waitForTimeout(5000).then(()=>{throw new Error('Manual vehicles route did not enter');})]);
  listMode='socket-fail';ticket.release();ticket=null;
  const deadline=Date.now()+3500;
  while(!sockets.length&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
  assert.equal(sockets.length,1);
  // A stray first-socket read would win and give 503 while manual is pending.
  await page.waitForTimeout(150);
  assert.deepEqual(listReads,['first-fail','manual']);
  manual.release();manual=null;await field.waitFor();await checkVisibleFocus(field);
  assert.equal(await error.count(),0);assert.equal(await a.count(),1);
  const b=main.locator('#garage-vehicle-b');
  const shown=n=>main.getByText('Показано машин: '+n+' из 2',{exact:true});
  const beforeSearch=listReads.length;
  for(const query of ['A101BA78','А101BА78','А101ВА78','a101 ba 78']){
   await field.fill(query);await shown(1).waitFor();await a.waitFor();assert.equal(await b.count(),0);
  }
  for(const query of ['C303KA78','Scania']){
   await field.fill(query);await shown(1).waitFor();await b.waitFor();assert.equal(await a.count(),0);
  }
  await field.fill('A101');await shown(0).waitFor(); // no partial-plate transliteration
  await main.getByRole('button',{name:'Сбросить поиск',exact:true}).press('Enter');
  await shown(2).waitFor();await checkVisibleFocus(field);
  assert.equal(await field.inputValue(),'');assert.equal(listReads.length,beforeSearch);
  console.log('PASS complete plate equivalence, unchanged ordinary search and reset focus',role,width,height);

  recheck=latch();listMode='new';const before=listReads.length,old=sockets[0];
  const rechecking=main.getByText('Сверяем список машин с сервером. Пока показаны данные последней успешной загрузки.',{exact:true});
  const fresh=page.waitForRequest(requestAt('/api/vehicles'));
  await old.close({code:1012,reason:'Изолированный перезапуск'});
  await fresh;await rechecking.waitFor();
  await a.getByText('А101ВА78',{exact:false}).waitFor();await shown(2).waitFor();
  assert.equal(await a.getByText('Н777ВА78',{exact:false}).count(),0);
  assert.equal(await a.getByRole('button',{expanded:false}).count(),1);
  recheck.release();await a.getByText('Н777ВА78',{exact:false}).waitFor();
  await rechecking.waitFor({state:'detached'});recheck=null;
  assert.equal(sockets.length,2);assert.equal(listReads.length,before+1);
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));

  const jump=main.getByRole('button',{name:'Прицепы',exact:true});
  const trHeading=section.getByRole('heading',{name:'Прицепы и полуприцепы'});
  await jump.press('Enter');await checkVisibleFocus(trHeading);await shot('trailers-focus');
  await page.keyboard.press('Tab');
  await checkVisibleFocus(section.getByRole('button',{name:'Обновить',exact:true}));
  await jump.click();assert.equal(await focusIs(trHeading),false);
  if(role==='owner'){
   const quick=main.getByRole('button',{name:'Добавить машину',exact:true});
   const form=main.locator('#garage-add-form');
   const addHeading=form.getByRole('heading',{name:'Добавить машину',exact:true});
   await quick.press('Enter');await checkVisibleFocus(addHeading);
   await page.keyboard.press('Tab');await checkVisibleFocus(form.getByRole('combobox',{name:'Марка'}));
  }else assert.equal(await main.locator('#garage-add-form').count(),0);

  listMode='partial';await page.reload();await error.waitFor();
  await section.locator('#garage-trailer-safe').waitFor();
  assert.equal(await a.count(),0);assert.equal(await page.getByText('Не удалось открыть раздел',{exact:true}).count(),0);
  assert.equal(await main.getByText('Ваш автопарк пока пуст',{exact:true}).count(),0);
  await shot('local-list-failure');
  listMode='bad-row';await retry.press('Enter');await error.waitFor();await section.waitFor();
  listMode='empty';await retry.press('Enter');
  const empty=main.getByText(role==='owner'?'Ваш автопарк пока пуст':'Транспорт ещё не назначен',{exact:true});
  await empty.waitFor();assert.equal(await error.count(),0);
  if(role==='owner'){
   const compact=main.getByRole('button',{name:/Добавить машину/});
   await compact.press('Enter');await checkVisibleFocus(main.locator('#garage-add-form').getByRole('heading',{name:'Добавить машину'}));
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS vehicle list cold/manual/reconnect, malformed and shortcuts',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,error:String(e),url:page.url(),listReads,sockets:sockets.length,focus:await sample(),body:(await page.locator('body').innerText()).slice(0,1000)}));throw e;}
 finally{ticket?.release();manual?.release();recheck?.release();await ctx.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['owner','driver'].map(role=>run(dims,role)));}finally{await browser.close();}
