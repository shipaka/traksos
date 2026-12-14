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
     status:'sent_to_partner',created_at:'2026-12-11T11:00:00Z',comment:'Учебный комментарий для проверки прокрутки. '.repeat(8)}},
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
   let status=503, gate=null, reads=0, exhausted=false;
   const writes=[],errors=[],handoffs=[];
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),p=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&p==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'synthetic'}});
    if(f.mode==='courier'&&q.method()==='POST'&&p===f.endpoint+'/verify'){
      handoffs.push(q.postDataJSON());exhausted=true;
      return r.fulfill({status:409,json:{error:'fixture_only',message:'Учебный код отклонён'}});
    }
    if(q.method()!=='GET'){writes.push(p);return r.abort();}
    if(p===f.endpoint){
      ++reads;if(gate)await gate;
      return status===200?r.fulfill({json:exhausted?{...f.data,codeAttemptsRemaining:0}:f.data}):r.fulfill({status,json:{error:'fixture_only',message:'Учебный ответ'}});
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
     const verify=p.getByRole('button',{name:'Проверить код вручения',exact:true});
     assert.ok(await verify.isDisabled());
     await code.fill('123456');
     let release;
     gate=new Promise(r=>{release=r;});
     const before=reads;
     try{
       const [rejected]=await Promise.all([
        p.waitForResponse(r=>new URL(r.url()).pathname===f.endpoint+'/verify'&&r.request().method()==='POST'),
        verify.press('Enter'),
       ]);
       assert.equal(rejected.status(),409);
       await p.getByText(/актуальность доставки не подтверждена/).waitFor();
       assert.ok(await code.isDisabled()&&await verify.isDisabled(),'pending read must lock both controls');
     }finally{release();gate=null;}
     await p.getByText(/Попытки исчерпаны/).waitFor();
     assert.ok(await code.isDisabled()&&await verify.isDisabled(),'zero attempts must lock both controls');
     assert.equal(await code.getAttribute('aria-describedby'),'courier-code-exhausted');
     assert.equal(await p.getByRole('link',{name:'Связаться с поддержкой по доставке'}).getAttribute('href'),'#/support/new?delivery='+id);
     assert.deepEqual(handoffs,[{code:'123456'}]);
     assert.equal(reads,before+1);
     console.log('PASS courier rejected handoff and confirmed exhaustion',width,height);
   }
   status=503;await p.reload();await retry.waitFor();
   release=await startHeld();await back.focus();status=200;await release();await title.waitFor();
   assert.ok(await back.evaluate(e=>document.activeElement===e),'late result does not steal focus');
   await p.reload();await title.waitFor();
   assert.ok(await title.evaluate(e=>document.activeElement!==e),'initial load does not move focus');
   if(f.mode==='courier'){
     const gone=p.getByRole('heading',{name:'Доставка больше недоступна',exact:true});
     const list=p.getByRole('link',{name:'Открыть мои доставки',exact:true});
     const code=p.getByRole('textbox',{name:'Шестизначный код вручения'});
     status=503;await p.reload();await retry.waitFor();
     status=404;await retry.press('Enter');await gone.waitFor();
     assert.ok(await gone.evaluate(focusVisible),'failed assignment lookup returns keyboard focus to the new heading');
     assert.equal(await list.getAttribute('href'),'#/courier/jobs');
     assert.equal(await retry.count(),0);assert.equal(await title.count(),0);assert.equal(await code.count(),0);
     status=403;await p.reload();await gone.waitFor();
     assert.equal(await retry.count(),0);assert.equal(await title.count(),0);assert.equal(await code.count(),0);
     await list.press('Enter');await p.waitForURL(base+'/#/courier/jobs');
     console.log('PASS unavailable courier delivery, 503 to 404 and 403',width,height);
   }
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS direct card retry',f.mode,width,height);
  } finally {await c.close();}
 }
} finally {await browser.close();}
