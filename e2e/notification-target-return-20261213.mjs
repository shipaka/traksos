import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import {build} from 'esbuild';
const base='http://notification-target-qa.invalid',rev='f'.repeat(40);
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-notice-target-'));
await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
 outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
 external:['/*.webp','/*.png','/*.jpg','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const bookingId='50d604cb-62a8-4528-9d8c-000000000841',insuranceId='50d604cb-62a8-4528-9d8c-000000000842';
const time='2026-12-11T14:00:00Z',notice=(id,title,data,read=true)=>({id,title,body:'Учебное уведомление',kind:'normal',created_at:time,read_at:read?time:null,data});
async function run([width,height],role){
 const id=width+'x'+height+'-'+role;
 const context=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await context.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],queries=[],records=[],pdf=[];
 const bookingName=role==='service'?'Клиент ответил':'Запись СТО подтверждена';
 let removeBooking=false, releaseRead;
 const pendingRead=new Promise(r=>releaseRead=r);
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await context.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.token','fixture-qa');},role);
  await context.routeWebSocket('**/ws?*',()=>{});
  await context.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),path=u.pathname;
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&path==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(req.method()==='POST'&&path==='/api/me/notifications/201/read'){
    writes.push(path);await pendingRead;
    return r.fulfill({status:503,json:{error:'fixture-ack-lost'}});
   }
   if(req.method()!=='GET'){writes.push(path);return r.abort();}
   if(path==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(path==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный участник',roles:[role]}});
   if(path==='/api/me/notifications'){
     const before=u.searchParams.get('before');queries.push(before);
     return r.fulfill({json:before==='300'?
       {unread:1,nextBefore:null,items:[...(!removeBooking?[notice(201,bookingName,{bookingId},false)]:[]),notice(202,'Готовый страховой полис',{requestId:insuranceId}),notice(203,'Без точной записи',{bookingId:'new'})]}:
       {unread:1,nextBefore:300,items:[notice(301,'Новое уведомление',{})]}});
   }
   if(path==='/api/bookings/'+bookingId){
     records.push(bookingId);
     return r.fulfill({json:{mine:role==='service',id:bookingId,number:841,needName:'Учебная запись 841',status:'closed',statusName:'Закрыта',whenDay:'2026-12-12',vehicle:{brand:'DAF',model:'XF 106',plate:'А555ВС47'},center:{name:'Учебная СТО',address:'Учебная улица'},notes:[],history:[],works:[],toPay:0}});
   }
   if(path==='/api/insurance/requests/'+insuranceId){
     records.push(insuranceId);
     return r.fulfill({json:{request:{id:insuranceId,owner_id:'qa-client',status:'completed',insurance_stage:'policy_issued',brand:'Scania',model:'S 500',plate:'Е111АР47',created_at:time},isPartner:false,isClient:true,proposals:[],messages:[],hasPolicy:true}});
   }
   if(path==='/api/insurance/requests/'+insuranceId+'/policy'){
     pdf.push(insuranceId);return r.fulfill({contentType:'application/pdf',body:'%PDF-1.4\n%%EOF'});
   }
   if(path.startsWith('/api/'))return r.fulfill({json:[]});
   const file=resolve(root,path==='/'?'index.html':'.'+path);
   if(!file.startsWith(root+'/'))return r.abort();
   try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
  });
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const bookingRow=page.getByRole('button',{name:new RegExp('Уведомление: '+bookingName)});
  const policyRow=page.getByRole('button',{name:/Уведомление: Готовый страховой полис/});
  const heading=page.getByRole('main').getByRole('heading',{name:'Уведомления',exact:true});
  const waitExactFocus=async locator=>{
    await locator.waitFor();
    const el=await locator.elementHandle();
    try{await page.waitForFunction(e=>{const r=e.getBoundingClientRect();return e===document.activeElement&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));},el,{timeout:3500});}
    finally{await el.dispose();}
  };
  await page.goto(base+'/#/notifications');
  await button('Более старые').press('Enter');await bookingRow.waitFor();
  await bookingRow.press('Enter');
  await page.waitForURL(base+'/#/'+(role==='service'?'base/car/':'booking/')+bookingId);
  await page.getByText('Учебная запись 841',{exact:role==='service'}).first().waitFor();
  assert.ok(records.includes(bookingId));assert.equal(writes.length,1);
  if(width===568)await page.goBack();
  else await page.getByRole('main').getByRole('link',{name:role==='service'?/Рембаза/:/Заявки/}).first().press('Enter');
  await page.waitForURL(base+'/#/notifications');await waitExactFocus(bookingRow);
  assert.ok(await page.getByText('Страница 2',{exact:true}).isVisible());assert.ok(queries.includes('300'));
  releaseRead();
  await page.getByText(/Предыдущую отметку прочтения не удалось подтвердить/).waitFor();
  assert.equal(writes.length,1);assert.equal(pdf.length,0);
  assert.ok((await page.evaluate(()=>JSON.stringify(history.state??{}))).includes('traksosNoticeReturn'));
  assert.ok(!(await page.evaluate(()=>JSON.stringify(history.state??{}))).includes(bookingId));

  await page.getByRole('button',{name:/Уведомление: Без точной записи/}).press('Enter');
  await page.getByText(/Не удалось определить точную запись СТО/).waitFor();
  assert.equal(new URL(page.url()).hash,'#/notifications');assert.equal(writes.length,1);
  if(role==='client'){
   await policyRow.press('Enter');await page.waitForURL(base+'/#/insurance/request/'+insuranceId);
   const download=button('Скачать PDF-полис');await download.waitFor();assert.ok(await download.isEnabled());
   assert.equal(pdf.length,0);
   // The request event may precede the route handler that records the fetch.
   const [served]=await Promise.all([
    page.waitForResponse(r=>new URL(r.url()).pathname==='/api/insurance/requests/'+insuranceId+'/policy'),
    download.click(),
   ]);
   assert.equal(served.status(),200);
   assert.deepEqual(pdf,[insuranceId]);
   const link=page.getByRole('link',{name:/К уведомлениям/});await link.press('Enter');
   await page.waitForURL(base+'/#/notifications');await waitExactFocus(policyRow);
   assert.ok(await page.getByText('Страница 2',{exact:true}).isVisible());
   removeBooking=false;
   await policyRow.press('Enter');await page.waitForURL(base+'/#/insurance/request/'+insuranceId);
   await button('Скачать PDF-полис').waitFor();
   assert.equal(pdf.length,1,'Returning to a dossier must not retrieve PDF automatically');
   await page.goBack();await page.waitForURL(base+'/#/notifications');await waitExactFocus(policyRow);
  }
  // The missing exact item falls back to the heading, never to the next row.
  const explicitMark=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/me/notifications/201/read'&&r.request().method()==='POST');
  await bookingRow.press('Enter');await page.waitForURL(base+'/#/'+(role==='service'?'base/car/':'booking/')+bookingId);
  assert.equal((await explicitMark).status(),503);
  await page.getByText('Учебная запись 841',{exact:role==='service'}).first().waitFor();
  const oldWrites=writes.length;
  assert.equal(oldWrites,2);
  removeBooking=true;
  await page.goBack();await page.waitForURL(base+'/#/notifications');
  await waitExactFocus(heading);await page.getByText(/Ранее открытого уведомления больше нет/).waitFor();
  assert.equal(await bookingRow.count(),0);assert.equal(writes.length,oldWrites);
  assert.deepEqual(errors,[]);
  console.log('PASS exact booking, scoped cursor, failure notice, missing row and policy',id);
 }catch(e){console.error(JSON.stringify({id,location:page.url(),queries,records,pdf,writes,errors,body:(await page.locator('body').innerText()).slice(0,1700)}));throw e;}
 finally{releaseRead();await context.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['client','service'].map(r=>run(dims,r)));}
finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
