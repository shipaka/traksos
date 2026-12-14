import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

// No server required: this origin is fulfilled only by this test, including all reads.
const base='http://partner-detail-test.invalid', root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
  '.svg':'image/svg+xml','.webp':'image/webp','.png':'image/png','.jpg':'image/jpeg',
  '.webmanifest':'application/manifest+json'};
const id='d1960000-0000-4000-8000-000000000121';
const fixtures=[
  {mode:'inspection',role:'inspection_operator',page:'#/inspections/'+id,
   endpoint:'/api/insurer/inspections/'+id,title:'Техосмотр №7121',back:/К техосмотрам/,
   data:{id,number:7121,kind:'inspection',brand:'Volvo',model:'FH 2022',year:2022,plate:'QA-7121',
     status:'sent_to_partner',vin:'YV2RT40A0NB123456',created_at:'2026-12-11T11:00:00Z',comment:'Учебный комментарий для проверки прокрутки. '.repeat(8)}},
  {mode:'courier',role:'courier',page:'#/courier/jobs/'+id,
   endpoint:'/api/courier/jobs/'+id,title:'Доставка №7121',back:/К моим доставкам/,
   data:{id,shopOrderId:id,orderNumber:7121,status:'arrived',items:[{productId:id,name:'Учебная посылка',qty:1}],
     deliveryAddress:null,codeVerified:false,codeAttemptsRemaining:3,updatedAt:'2026-12-11T11:00:00Z'}}
];
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?
  {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const focusVisible=el=>{
  const r=el.getBoundingClientRect();
  const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
  return document.activeElement===el && el.contains(hit);
};
try {
 for(const f of fixtures)for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({locale:'ru-RU',viewport:{width,height},reducedMotion:'reduce',serviceWorkers:'block',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try {
   await c.addInitScript(mode=>{
     localStorage.setItem('traksos.token','synthetic-only');
     localStorage.setItem('traksos.mode',mode);
     localStorage.setItem('traksos.cookie','1');
   },f.mode);
   await c.routeWebSocket('**/ws?*',()=>{});
   let status=503, gate=null, reads=0, inspectionSnapshot=null;
   const writes=[],errors=[];
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'synthetic'}});
    if(q.method()!=='GET'){writes.push(p);return r.abort();}
    if(p===f.endpoint){
      ++reads;if(gate)await gate;
      return status===503?r.fulfill({status:503,json:{error:'Учебный сбой'}}):r.fulfill({json:inspectionSnapshot??f.data});
    }
    if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(p==='/api/me')return r.fulfill({json:{id:'qa-'+f.role,roles:[f.role],name:'Учебная роль'}});
    if(p.startsWith('/api/'))return r.fulfill({json:/(legal|offers|notifications)/.test(p)?[]:{}});
    const path=resolve(root,p==='/'?'index.html':'.'+p);
    if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}
    catch{return r.fulfill({status:404,body:'not found'});}
   });
   const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
   const retry=p.getByRole('button',{name:'Повторить загрузку',exact:true});
   const title=p.getByRole('heading',{name:f.title,exact:true});
   const back=p.locator('main').getByRole('link',{name:f.back});
   const open=()=>p.goto(base+'/'+f.page,{waitUntil:'domcontentloaded'});
   const startHeld=async()=>{
    await retry.focus();
    let release;gate=new Promise(r=>{release=r;});
    const before=reads;
    await p.keyboard.press('Enter');
    await p.waitForFunction(()=>document.querySelector('main button[aria-disabled=true]')?.textContent?.trim()==='Повторить загрузку');
    assert.ok(await retry.evaluate(e=>document.activeElement===e),'pending retry keeps focus');
    await p.keyboard.press('Enter');
    return async()=>{release();gate=null;
      assert.equal(reads,before+1,'second Enter must not send another direct read');};
   };
   await open();await retry.waitFor();
   let release=await startHeld();await release();
   await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-disabled')==='false');
   assert.ok(await retry.evaluate(focusVisible),'repeat 503 keeps visible retry focus');
   status=200;
   await retry.press('Enter');await title.waitFor();
   assert.ok(await title.evaluate(focusVisible),'success focuses the visible card title');
   if(f.mode==='courier'){
     await p.keyboard.press('Tab');
     const code=p.getByRole('textbox',{name:'Шестизначный код вручения'});
     await code.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
     assert.ok(await code.evaluate(focusVisible),'the bottom menu must not hide the focused code field');
   }
   status=503;await p.reload();await retry.waitFor();
   release=await startHeld();await back.focus();status=200;await release();await title.waitFor();
   assert.ok(await back.evaluate(e=>document.activeElement===e),'late result does not steal focus');
   await p.reload();await title.waitFor();
   assert.ok(await title.evaluate(e=>document.activeElement!==e),'initial load does not move focus');
   if(f.mode==='inspection'){
     await p.getByText('VIN: YV2RT40A0NB123456',{exact:true}).waitFor();
     assert.match(await p.locator('.and20-inspection-vehicle strong').innerText(),/2022/);
     inspectionSnapshot={...f.data,status:'completed',result_at:'2026-12-11T11:30:00Z',updated_at:'2026-12-12T11:30:00Z'};
     await p.reload();await title.waitFor();
     await p.getByText(/Результат зафиксирован в TrakSOS:/).waitFor();
     assert.equal(await p.getByText(/Последнее обновление записи в TrakSOS:/).count(),0);
     inspectionSnapshot={...inspectionSnapshot,result_at:null,status:'rejected'};
     await p.reload();await title.waitFor();
     await p.getByText(/Дата фиксации результата не подтверждена отдельным событием/).waitFor();
     assert.equal(await p.getByText(/Результат зафиксирован в TrakSOS:/).count(),0);
   }
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS direct card retry',f.mode,width,height);
  } finally {await c.close();}
 }
} finally {await browser.close();}
