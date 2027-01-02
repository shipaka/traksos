import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import assert from 'node:assert/strict';
const fake='http://qa-trailer-regression.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-trailers-recovery';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml'};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const marker='А123ЕТ';
const row=(id,brand,model,plate,truck_id=null,truck_label=null)=>({id,brand,model,plate,truck_id,truck_label,year:2020,archived_at:null,revision:1});
async function run([width,height],role,missingTruck=false){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await c.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],reads=[],sockets=[];
 page.on('pageerror',e=>errors.push(String(e)));
 page.on('console',m=>{if(m.type()==='error'&&/TypeError|ReferenceError|Cannot read|Error: /.test(m.text()))console.error('BROWSER',m.text().slice(0,480));});
 let readMode='fail',historyMode='fail',coupled=true,revision=1,holdList=null,holdHistory=null;
 let truckMode=missingTruck?'fail':'normal';
 const p0='/api/me/mini-trailers';
 const take=()=>{
  let end;const pending=new Promise(r=>end=r);return {pending,end};
 };
 await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','qa');});
 await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
 await c.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),p=u.pathname;
  if(u.origin!==fake)return r.abort();
  if(q.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
  if(q.method()!=='GET'){writes.push(p);return r.abort();}
  if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
  if(p==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:role==='driver'?['client','driver']:['client'],owner_id:role==='driver'?'qa-owner':null}});
  if(p==='/api/vehicles'){
   if(truckMode==='fail')return r.fulfill({status:503,json:{error:'Временный учебный отказ транспорта'}});
   const trucks=[{id:'t1',brand:'Volvo',model:'FH',plate:'A002',year:2021,kind:'truck'}];
   if(truckMode==='both')trucks.push({id:'t2',brand:'Scania',model:'R',plate:'A003',year:2022,kind:'truck'});
   return r.fulfill({json:trucks});
  }
  if(p==='/api/vehicles/t1/history')return r.fulfill({json:{summary:{total:0,isPage:false,spent:0},items:[],diagnostics:[],nextPage:null}});
  if(p===p0){
   const mode=readMode;reads.push(['list',mode]);
   if(holdList)await holdList.pending;
   if(mode==='fail')return r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
   return r.fulfill({json:{items:[{...row('a','Kögel','Cargo',marker,coupled?'t1':null,coupled?'Volvo FH · A002':null),revision},row('b','Schmitz','SCS','А345ЕТ')]}});
  }
  if(p===p0+'/a/couplings'){
   const mode=historyMode;reads.push(['history',mode]);
   if(holdHistory)await holdHistory.pending;
   if(mode==='fail')return r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
   return r.fulfill({json:{items:[{id:'h1',truck_id:'t1',truck_label:'Volvo FH · A002',started_at:'2026-12-10T07:00:00Z',ended_at:null}],next:null}});
  }
  if(p.startsWith('/api/'))return r.fulfill({json:[]});
  const f=resolve(root,p==='/'?'index.html':'.'+p);
  if(!f.startsWith(root+'/'))return r.abort();
  try{await fs.access(f);return r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404,body:''});}
 });
 const sec=page.locator('#garage-trailers-section');
 const refresh=sec.getByRole('button',{name:'Обновить',exact:true});
 const a=sec.locator('#garage-trailer-a'),notice=sec.getByRole('alert');
 const auditFocus=async loc=>{
  const handle=await loc.elementHandle();
  try{await page.waitForFunction(e=>{
   const r=e.getBoundingClientRect();
   return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
  },handle);}
  finally{await handle?.dispose();}
 };
 const shot=n=>process.env.QA_SHOTS?page.screenshot({path:process.env.QA_SHOTS+'/'+role+'-'+width+'-'+n+'.png'}):Promise.resolve();
 
 try{
  if(role==='driver'||missingTruck)readMode='ok';
  await page.goto(fake+'/#/garage');await sec.getByRole('heading',{name:'Прицепы и полуприцепы'}).waitFor();
  if(missingTruck){
   const retryTruck=page.getByRole('button',{name:'Повторить загрузку транспорта',exact:true});
   await retryTruck.waitFor();
   await a.getByText('Сцепка: Volvo FH · A002',{exact:true}).waitFor();
   await a.getByRole('button',{name:'Изменить сцепку',exact:true}).click();
   const select=a.getByRole('combobox',{name:'Тягач'}),save=a.getByRole('button',{name:'Сохранить сцепку',exact:true});
   const selected=select.locator('option:checked');
   await selected.filter({hasText:'Текущая сцепка: Volvo FH · A002 · нет в текущем списке'}).waitFor({state:'attached'});assert.equal(await selected.textContent(),'Текущая сцепка: Volvo FH · A002 · нет в текущем списке');
   assert.equal(await select.inputValue(),'t1');assert.equal(await selected.isDisabled(),true);assert.equal(await save.isDisabled(),true);
   assert.equal(await select.getByRole('option',{name:'Без сцепки',exact:true}).isEnabled(),true);
   truckMode='both';await retryTruck.click();
   await selected.filter({hasText:'Volvo · FH · A002'}).waitFor({state:'attached'});assert.equal(await selected.textContent(),'Volvo · FH · A002');
   assert.equal(await select.inputValue(),'t1');assert.equal(await selected.isEnabled(),true);assert.equal(await save.isDisabled(),true);
   await select.selectOption('t2');assert.equal(await save.isEnabled(),true);
   const deadline=Date.now()+3500;while(!sockets.length&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
   assert.equal(sockets.length,1);
   truckMode='normal';
   await sockets[0].close({code:1012,reason:'Изолированный перезапуск транспорта'});
   const retryBy=Date.now()+5500;while(sockets.length<2&&Date.now()<retryBy)await new Promise(r=>setTimeout(r,25));
   assert.equal(sockets.length,2);
   await selected.filter({hasText:'Ранее выбранный тягач — нет в текущем списке'}).waitFor({state:'attached'});assert.equal(await selected.textContent(),'Ранее выбранный тягач — нет в текущем списке');
   await page.waitForFunction(()=>document.querySelector('#garage-trailers-section button[aria-disabled=false]')?.textContent.trim()==='Обновить');
   assert.equal(await select.inputValue(),'t2');assert.equal(await selected.isDisabled(),true);assert.equal(await save.isDisabled(),true);
   await save.evaluate(e=>e.click());assert.deepEqual(writes,[]);
   await select.selectOption('');assert.equal(await save.isEnabled(),true);
   await a.getByText('Сцепка: Volvo FH · A002',{exact:true}).waitFor();
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS missing truck selection is not detachment',width,height);
   return;
  }
  if(role!=='driver'){
   await notice.getByText('Не удалось загрузить список прицепов.',{exact:false}).waitFor();
   const pending=holdList=take();readMode='ok';const get=page.waitForRequest(r=>new URL(r.url()).pathname===p0);
   await refresh.press('Enter');await get;
   assert.equal(await refresh.evaluate(e=>document.activeElement===e),true);
   assert.equal(await refresh.getAttribute('aria-disabled'),'true');await auditFocus(refresh);await page.keyboard.press('Enter');
   assert.equal(reads.filter(r=>r[0]==='list').length,2);
   await shot('list-pending');
   pending.end();holdList=null;await a.waitFor();assert.equal(await refresh.evaluate(e=>document.activeElement===e),true);
   const open=a.getByRole('button',{name:'История сцепок',exact:true});
   const hist=a.getByRole('region',{name:'История сцепок'});
   await open.press('Enter');await hist.getByRole('alert').waitFor();
   const retry=hist.getByRole('button',{name:'Повторить загрузку истории'});
   historyMode='ok';const wait=holdHistory=take();
   const hreq=page.waitForRequest(r=>new URL(r.url()).pathname===p0+'/a/couplings');
   await retry.press('Enter');await hreq;
   assert.equal(await retry.evaluate(e=>document.activeElement===e),true);
   assert.equal(await retry.getAttribute('aria-disabled'),'true');await auditFocus(retry);await page.keyboard.press('Enter');
   assert.equal(reads.filter(r=>r[0]==='history').length,2);await shot('history-pending');
   wait.end();holdHistory=null;await hist.getByText(/Volvo FH/).waitFor();
   await page.waitForFunction(()=>document.activeElement?.id==='trailer-couplings-a');
  }else await a.waitFor();
  // Reopen the normal transport session only; no real changes or public account.
  await page.waitForFunction(()=>!!document.querySelector('#garage-trailer-a'));
  const deadline=Date.now()+3500;while(!sockets.length&&Date.now()<deadline)await new Promise(r=>setTimeout(r,25));
  assert.equal(sockets.length,1);
  coupled=false;const before=reads.filter(r=>r[0]==='list').length;
  await sockets[0].close({code:1012,reason:'Изолированный перезапуск'});
  const retryBy=Date.now()+5500;while(sockets.length<2&&Date.now()<retryBy)await new Promise(r=>setTimeout(r,25));
  assert.equal(sockets.length,2);
  await a.getByText('Без сцепки',{exact:true}).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  assert.equal(reads.filter(r=>r[0]==='list').length,before+1);
  await shot('reconnect-fresh');
  if(role!=='driver'){
   const edit=a.getByRole('button',{name:'Изменить',exact:true});
   const field=sec.getByRole('textbox',{name:'Марка',exact:true});
   await edit.press('Enter');await sec.getByRole('heading',{name:'Редактировать прицеп'}).waitFor();await field.fill('Рабочая правка без сохранения');
   readMode='fail';await refresh.press('Enter');await notice.getByText('Не удалось загрузить список прицепов.',{exact:false}).waitFor();
   assert.equal(await field.inputValue(),'Рабочая правка без сохранения');
   readMode='ok';const get=page.waitForResponse(r=>new URL(r.url()).pathname===p0);
   await refresh.press('Enter');await get;
   const editor=sec.getByRole('heading',{name:'Редактировать прицеп'});
   const save=sec.getByRole('button',{name:'Сохранить',exact:true});await editor.waitFor();
   await page.waitForFunction(()=>document.querySelector('#garage-trailers-section button[aria-disabled=false]')?.textContent.trim()==='Обновить');
   assert.equal(await field.inputValue(),'Рабочая правка без сохранения');
   assert.equal(await save.isEnabled(),true);
   revision=2;await refresh.press('Enter');
   await notice.getByText('Карточка изменилась. Черновик сохранён', {exact:false}).waitFor();
   assert.equal(await field.inputValue(),'Рабочая правка без сохранения');assert.equal(await save.isDisabled(),true);
   await field.press('Enter');assert.deepEqual(writes,[]);
   await shot('revision-conflict');
  }else{
   assert.equal(await a.getByRole('button',{name:'Изменить',exact:true}).count(),0);
   assert.equal(await a.getByRole('link',{name:/История диагностик прицепа/}).count(),1);
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);

  console.log('PASS trailer recovery',role,width,height);
 }catch(e){console.error(JSON.stringify({role,width,height,error:String(e),url:page.url(),reads,sockets:sockets.length,body:(await page.locator('body').innerText()).slice(-1800)}));throw e;}
 finally{holdHistory?.end();holdList?.end();await c.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all([run(dims,'owner'),run(dims,'driver'),run(dims,'owner',true)]);}finally{await browser.close();}
