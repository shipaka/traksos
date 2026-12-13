import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
const base='http://workdesk-recovery-qa.invalid',rev='e'.repeat(40);
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-workdesk-retry-'));
await build({stdin:{resolveDir:process.cwd(),loader:'ts',contents:`
 import './web/src/main.tsx';
 import {onEvent} from './web/src/api.ts';
 onEvent(e=>{
  if(e.type==='connection_restored')document.documentElement.dataset.qaSocketOpened=e.reconnected===false?'first':'again';
 });
 `},bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
 outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
 external:['/*.webp','/*.png','/*.jpg','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const roles={
 insurer:{role:'insurer',route:'#/insurance/requests',path:'/api/insurer/requests/page',retry:'Повторить загрузку заявок',loaded:/СТРАХОВОЕ ДЕЛО · А555ВС47/},
 inspection:{role:'inspection_operator',route:'#/inspections/processing',path:'/api/insurer/inspections/page',retry:'Повторить загрузку техосмотров',loaded:/Открыть техосмотр и этапы/},
 courier:{role:'courier',route:'#/courier',path:'/api/courier/jobs/page',retry:'Повторить',loaded:/Доставка №5501/},
 chat:{role:'courier',route:'#/courier/chat',path:'/api/courier/jobs/page',retry:'Повторить',loaded:/Доставка №5501/},
};
const last='50d604cb-62a8-4528-9d8c-000000000001',time='2026-12-11T14:00:00Z';
const makeRow=kind=>({id:last,kind:kind==='inspection'?'inspection':'insurance',status:'sent_to_partner',insurance_stage:kind==='insurer'?'received':null,case_number:'5501',brand:'DAF',model:'XF 106',year:2020,plate:'А555ВС47',customer_name:'Учебный клиент',created_at:time,comment:'Учебный комментарий для проверки.',agent_name:'Учебный партнёр'});
const job={id:last,shopOrderId:'50d604cb-62a8-4528-9d8c-00000000003a',orderNumber:5501,status:'assigned',
 deliveryAddress:'Учебный адрес, дом 1',codeAttemptsRemaining:5,items:[{productId:'example-item',name:'Учебный фильтр',article:'AB-1234',qty:2}]};
async function run([width,height,mobile],kind){
 const f=roles[kind==='pages'?'insurer':kind], id=kind+'-'+width+'x'+height+'-'+(mobile?'mobile':'desktop');
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const errors=[],requests=[],writes=[];
 p.on('pageerror',e=>errors.push(String(e)));
 let phase=kind==='pages'?'page31':'fail',hold=null, socket=null;
 let allowTicket;
 const lateFirstSocket=(kind==='insurer'&&width===390)||(kind==='courier'&&width===568);
 const openingTicket=new Promise(resolve=>{allowTicket=resolve;});
 try{
  await c.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role==='courier'?'courier':'client');localStorage.setItem('traksos.token','fixture-qa');},f.role);
  await c.routeWebSocket('**/ws?*',s=>{socket=s});
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),path=u.pathname;
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&path==='/api/auth/realtime-ticket'){
    if(lateFirstSocket)await openingTicket;
    return r.fulfill({json:{ticket:'fixture-only'}});
   }
   if(req.method()!=='GET'){writes.push(path);return r.abort();}
   if(path==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(path==='/api/me')return r.fulfill({json:{id:'qa-'+f.role,name:'Учебный участник',roles:[f.role]}});
   if(path==='/api/courier/presence')return r.fulfill({json:{online:true}});
   if(path==='/api/insurer/finance')return r.fulfill({json:{entries:[],totals:[]}});
   if(path===f.path){
     const q=Object.fromEntries(u.searchParams);requests.push({q,phase});
     if(hold)await hold.promise;
     if(phase==='fail')return r.fulfill({status:503,json:{error:'Временный учебный сбой'}});
     const pageSize=30,number=Number(q.page);
     const ids=phase==='page31'?Array.from({length:31},(_,i)=>i+1).slice((number-1)*pageSize,number*pageSize):phase==='page30'?Array.from({length:30},(_,i)=>i+1).slice((number-1)*pageSize,number*pageSize):null;
     const items=ids?ids.map(i=>({...makeRow(kind),id:last.slice(0,-3)+String(i).padStart(3,'0'),case_number:String(5500+i)})):phase==='empty'?[]:[f.role==='courier'?job:makeRow(kind)];
     if(ids)return r.fulfill({json:{items,active:phase==='page31'?31:30,history:0,action:phase==='page31'?31:30,working:0,completed:0,page:number,pageSize,stages:{received:phase==='page31'?31:30}}});
     if(f.role==='courier')return r.fulfill({json:{view:q.view,page:Number(q.page),pageSize:30,total:items.length,totalUnits:items.length*2,items}});
     return r.fulfill({json:{items,active:items.length,history:0,action:items.length,working:0,completed:0,page:Number(q.page),pageSize:30,stages:{received:items.length}}});
   }
   if(path.startsWith('/api/'))return r.fulfill({json:[]});
   const file=resolve(root,path==='/'?'index.html':'.'+path);
   if(!file.startsWith(root+'/'))return r.abort();
   try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{
     for(const folder of ['web/public','web/dist']){
       const asset=resolve(folder,'.'+path);
       if(!asset.startsWith(resolve(folder)+'/'))continue;
       try{await fs.access(asset);return r.fulfill({path:asset,contentType:mime[extname(asset)]});}catch{}
     }
     return r.fulfill({status:404,body:''});
   }
  });
  const main=p.locator('main');
  const retry=main.getByRole('button',{name:f.retry,exact:true});
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;const r=e?.getBoundingClientRect();const hit=r&&document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {tag:e?.tagName,text:e===document.body?'':e?.textContent?.trim().slice(0,100),label:e?.getAttribute('aria-label')||null,top:Math.round(r?.top??0),hit:e===document.body?null:!!hit&&e?.contains(hit)};});
  const hit=locator=>locator.evaluate(el=>{const r=el.getBoundingClientRect();return el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});
  await p.goto(base+'/'+f.route);
  if(kind==='pages'){
   
   await main.getByText(/Страница 1 из 2 · Всего: 31/).waitFor();
   const field=main.getByRole('searchbox',{name:'Найти автомобиль'});
   await field.fill('DAF');await field.press('Enter');
   await main.getByText(/Страница 1 из 2 · Всего: 31/).waitFor();
   await main.getByRole('button',{name:'Далее',exact:true}).press('Enter');
   await main.getByText(/Страница 2 из 2 · Всего: 31/).waitFor();
   const fresh=p.waitForRequest(x=>new URL(x.url()).pathname===f.path);
   phase='page30';await socket.send(JSON.stringify({type:'vehicle_service',kind:'insurance',requestId:last}));
   await fresh;
   const nav=main.getByRole('navigation',{name:'Страницы страховых заявок'});
   await nav.getByText(/Страница 2 больше недоступна/).waitFor();
   assert.equal(await main.getByText(/По запросу в выбранной очереди ничего не найдено|Страница 2 из 1/).count(),0);
   await nav.getByRole('button',{name:'К последней странице',exact:true}).press('Enter');
   await nav.getByText(/Страница 1 из 1 · Всего: 30/).waitFor();
   assert.equal(await field.inputValue(),'DAF');
   assert.equal(requests.at(-1).q.q,'DAF');
   assert.equal((await focus()).text,'Страница 1 из 1 · Всего: 30');
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS insurance shrinking page and retained filter/focus',id);
   return;
  }
  await retry.waitFor();
  if(lateFirstSocket){
   await retry.focus();
   const before=requests.length;
   allowTicket();
   await p.waitForFunction(()=>document.documentElement.dataset.qaSocketOpened==='first');
   // The real WS listener's first-open event must not start another queue read.
   await p.waitForTimeout(125);
   assert.equal(requests.length,before,'First socket open interrupted explicit recovery');
   assert.equal((await focus()).text,f.retry);
  }
  const desktopCourier=kind==='courier'&&width>=900;
  const shotDir=process.env.QA_RETRY_CAPTURE;
  if(shotDir){await fs.mkdir(shotDir,{recursive:true});await retry.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));await p.screenshot({path:resolve(shotDir,id+'-error.png')});}
  if(desktopCourier){
   await main.getByRole('heading',{name:'Не удалось проверить назначения'}).waitFor();
   assert.equal(await main.getByText(/Маршрут ещё не назначен|Нет текущей доставки|Пока нет назначенных доставок/).count(),0);
   assert.ok(await main.getByText('Доставка не подтверждена',{exact:true}).isVisible());
  }
  const retryStatus=main.getByRole('alert').filter({has:p.getByRole('button',{name:f.retry,exact:true})});
  await retryStatus.waitFor();
  let unlock;hold={promise:new Promise(r=>unlock=r)};
  const rq=p.waitForRequest(x=>new URL(x.url()).pathname===f.path);
  await retry.press('Enter');await rq;
  if(kind==='inspection'){
   await retry.waitFor({state:'hidden'});
  }else{
   await p.waitForFunction(label=>[...document.querySelectorAll('main button')].some(e=>e.textContent?.trim()===label&&e.getAttribute('aria-disabled')==='true'),f.retry);
   assert.equal((await focus()).text,f.retry);
  }
  const accesses=requests.length;
  await p.keyboard.press('Enter');await p.waitForTimeout(90);
  assert.equal(requests.length,accesses);
  phase='ready';hold=null;unlock();
  const dest=main.getByText(f.loaded).first();
  await dest.waitFor();
  if(kind==='insurer')assert.equal((await focus()).text,'Рабочая очередь');
  if(kind==='inspection')assert.match((await focus()).text,/Страница 1 из 1/);
  if(desktopCourier)assert.equal((await focus()).text,'Доставка №5501');
  if(kind==='chat')assert.match((await focus()).text,/Доставка №5501/);
  if(kind==='courier'&&!desktopCourier)assert.match((await focus()).text,/Открыть доставку/);
  if(kind!=='inspection')assert.equal((await focus()).hit,true);
  if(shotDir)await p.screenshot({path:resolve(shotDir,id+'-ready.png')});
  const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-document.documentElement.clientWidth);
  assert.equal(overflow,0);
  if(lateFirstSocket){
   const closedSocket=socket;
   assert.ok(closedSocket);
   const getAfterReconnect=p.waitForResponse(x=>new URL(x.url()).pathname===f.path);
   await closedSocket.close({code:1012,reason:'Учебный обрыв соединения'});
   assert.equal((await getAfterReconnect).status(),200);
   assert.notEqual(socket,closedSocket,'The actual reconnect must refresh the queue');
   await dest.waitFor();
  }
  const rq2=p.waitForRequest(x=>new URL(x.url()).pathname===f.path);
  phase='fail';
  for(let i=0;i<60&&!socket;i++)await p.waitForTimeout(30);
  assert.ok(socket);
  await socket.send(JSON.stringify(f.role==='courier'?{type:'shop',shopOrderId:job.shopOrderId}:{type:'vehicle_service',kind:kind==='inspection'?'inspection':'insurance',requestId:last}));
  await rq2;await retry.waitFor();await dest.waitFor({state:'hidden'});
  if(kind!=='inspection'){
   let done;hold={promise:new Promise(r=>done=r)};
   const readsAgain=p.waitForRequest(x=>new URL(x.url()).pathname===f.path);
   await retry.press('Enter');await readsAgain;
   assert.equal(await retry.getAttribute('aria-disabled'),'true');
   // A repeated failure keeps the same focused control.
   hold=null;done();
   await p.waitForFunction(label=>[...document.querySelectorAll('main button')].some(e=>e.textContent?.trim()===label&&e.getAttribute('aria-disabled')!=='true'),f.retry);
   assert.equal((await focus()).text,f.retry);
   if(desktopCourier){
    phase='empty';await retry.press('Enter');
    await main.getByRole('heading',{name:'Нет текущей доставки'}).waitFor();
    assert.equal(await main.getByText('Доставка не подтверждена',{exact:true}).count(),0);
   }else{
    // Moving to a different persistent control cancels the later handoff.
    let finish;hold={promise:new Promise(r=>finish=r)};
    const again=p.waitForRequest(x=>new URL(x.url()).pathname===f.path);
    await retry.press('Enter');await again;
    const stay=kind==='chat'?main.getByRole('link',{name:'Открыть обращения в поддержку'}):kind==='insurer'?main.getByRole('searchbox',{name:'Найти автомобиль'}):main.getByRole('heading',{name:'Рабочий стол',exact:true});
    await stay.focus();
    phase='ready';hold=null;finish();await dest.waitFor();
    assert.equal(await stay.evaluate(e=>document.activeElement===e),true);
   }
  }
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS explicit queue retry, stale actions closed and pending focus',id);
 }catch(e){console.error(JSON.stringify({id,error:String(e),requests,body:(await p.locator('body').innerText()).slice(0,2200)}));throw e;}
 finally{await c.close();}
}
try{for(const dims of [[320,568,true],[390,844,true],[568,320,true],[1440,900,false]])await Promise.all([...Object.keys(roles),'pages'].map(k=>run(dims,k)));}
finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
