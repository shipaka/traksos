// Local history and mocked handoff recovery. No real deliveries or handoff writes.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('courier',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(auth.status,200);const {token}=await auth.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
const offer=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
const out=process.env.QA_CAPTURE_DIR;if(out)await mkdir(out,{recursive:true});
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const id='b2000000-0000-4000-8000-000000000001';
// Convert the browser's CSS serialization to sRGB without depending on
// Chrome printing one exact syntax for literal colors.
const renderedPaint=locator=>locator.evaluate(async e=>{
 await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
 const style=getComputedStyle(e);
 const gradient=style.backgroundImage;
 const colors=gradient.match(/(?:rgba?|color|lab|lch|oklab|oklch)\([^()]*\)|#[0-9a-f]{3,8}\b/gi)??[];
 const canvas=document.createElement('canvas');canvas.width=canvas.height=1;
 const ctx=canvas.getContext('2d',{willReadFrequently:true});
 const pixel=css=>{
   if(!CSS.supports('color',css))return null;
   ctx.clearRect(0,0,1,1);ctx.fillStyle=css;ctx.fillRect(0,0,1,1);
   const [r,g,b,a]=ctx.getImageData(0,0,1,1).data;
   return a===255?[r,g,b]:null;
 };
 return {ink:pixel(style.color),stops:colors.map(pixel),gradient,cssColor:style.color,fill:style.backgroundColor};
});
const waitForPaint=(page,className)=>page.waitForFunction(sel=>{
 return [...document.querySelectorAll(sel)].some(e=>getComputedStyle(e).backgroundImage.startsWith('linear-gradient('));
},className);
const luma=rgb=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
 .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async ([width,height])=>{
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 try{
  const reads=[],writes=[],errors=[];
  let fail=true,shrink=false,attemptUsed=false,readsAfterRejection=0;
  let releaseRead;
  const refreshGate=new Promise(resolve=>{releaseRead=resolve;});
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.cookie','1')},token);
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url());
   if(u.origin!==base)return r.abort();
   if(req.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
   if(req.method()==='POST'&&u.pathname==='/api/courier/jobs/'+id+'/verify'){
    writes.push({path:u.pathname,body:req.postDataJSON()});attemptUsed=true;
    return r.fulfill({status:409,json:{error:'fixture_only',message:'Учебный код отклонён'}});
   }
   if(req.method()!=='GET'){writes.push(req.method()+u.pathname);return r.abort();}
   if(u.pathname==='/api/courier/jobs/'+id){
    if(attemptUsed){readsAfterRejection++;await refreshGate;}
    return r.fulfill({json:{id,shopOrderId:id,orderNumber:8201,status:'arrived',
     items:[{productId:id,name:'Учебная посылка',qty:1}],deliveryAddress:'Учебная улица, 1',codeAttemptsRemaining:attemptUsed?0:1}});
   }
   if(u.pathname!='/api/courier/jobs/page')return r.continue();
   const page=Number(u.searchParams.get('page')),view=u.searchParams.get('view'),q=u.searchParams.get('q');
   reads.push({page,view,q});
   if(view==='history'&&page===2&&fail)return r.fulfill({status:503,json:{message:'Учебный сбой страницы'}});
   const total=shrink?1:91;
   return r.fulfill({json:{view,page,pageSize:30,total,totalUnits:total,items:page===1||!shrink?[{id,shopOrderId:id,orderNumber:8201,status:view==='history'?'received':'picked_up',items:[{name:'Учебная посылка',qty:1}],deliveryAddress:'Учебная улица, 1'}]:[]}});
  });
  const p=await c.newPage();p.setDefaultTimeout(9000);p.on('pageerror',e=>errors.push(e.message));
  const frame=async n=>{if(out)await p.screenshot({path:out+'/'+width+'-'+n+'.png'});};
  const focused=l=>l.evaluate(e=>e===document.activeElement);
  await p.goto(base+'/#/courier/jobs');
  const m=p.locator('main'),nav=m.getByRole('navigation',{name:'Страницы доставок'});
  const search=m.getByRole('searchbox',{name:'Номер заказа'});
  const badge=m.locator('.courier-trip-state').filter({hasText:'Забрал'});
  await badge.waitFor();
  await waitForPaint(p,'.courier-trip-state');
  const statusPaint=await renderedPaint(badge);
  const {ink,stops}=statusPaint;
  assert.ok(ink&&stops.length===2&&stops.every(Boolean),
    'actual badge colors must be measurable: '+JSON.stringify(statusPaint));
  for(const stop of stops){
    const [dark,light]=[luma(ink),luma(stop)].sort((a,b)=>a-b);
    assert.ok((light+.05)/(dark+.05)>=4.5,'status must remain readable across the gradient');
  }
  await badge.evaluate(e=>e.scrollIntoView({block:'center'}));
  await frame('status-contrast');
  console.log('PASS courier badge contrast',width,height);
  await search.fill('82');
  await m.getByRole('button',{name:'История',exact:true}).click();
  const first=m.getByText(/страница 1 из 4/i),next=nav.getByRole('button',{name:'Следующая страница'}),previous=nav.getByRole('button',{name:'Предыдущая страница'});
  const retry=m.getByRole('button',{name:'Повторить',exact:true});
  await first.waitFor();await next.press('Enter');await retry.waitFor();
  assert.ok(await focused(retry)&&await previous.isEnabled()&&!await next.isEnabled());
  await frame('failed');
  await previous.press('Enter');await first.waitFor();assert.ok(await focused(first));
  await next.press('Enter');await retry.waitFor();
  fail=false;shrink=true;await retry.press('Enter');
  const gone=m.getByText(/Страница 2 больше недоступна. Последняя доступная: 1\./);
  await gone.waitFor();assert.ok(await focused(gone));
  assert.equal(await m.getByText(/страница 2 из 1/i).count(),0);
  await frame('range');
  await nav.getByRole('button',{name:'К последней доступной странице'}).press('Enter');
  const recovered=m.getByText(/страница 1 из 1/i);await recovered.waitFor();
  assert.ok(await focused(recovered)&&!await next.isEnabled());assert.equal(await search.inputValue(),'82');
  assert.equal(await m.getByRole('link',{name:'Открыть доставку'}).count(),1);
  assert.deepEqual(reads.filter(r=>r.view==='history').map(r=>[r.page,r.q]),[[1,'82'],[2,'82'],[1,'82'],[2,'82'],[2,'82'],[1,'82']]);
  await p.goto(base+'/#/courier/jobs/'+id);
  const code=p.getByRole('textbox',{name:'Шестизначный код вручения'});
  const verify=p.getByRole('button',{name:'Проверить код вручения',exact:true});
  await code.waitFor();assert.ok(await verify.isDisabled());
  const disabled=await verify.evaluate(e=>getComputedStyle(e).backgroundColor);
  await code.fill('123456');await p.locator('.courier-code button.courier-primary:enabled').waitFor();await code.press('Tab');
  assert.ok(await verify.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle==='solid'));
  await waitForPaint(p,'.courier-code button.courier-primary:enabled');
  const paint=await renderedPaint(verify);
  assert.notEqual(paint.fill,disabled);
  assert.ok(paint.ink&&paint.stops.length===2&&paint.stops.every(Boolean),
    'actual verification button colors must be measurable: '+JSON.stringify(paint));
  const verifyFg=luma(paint.ink);
  for(const bg of paint.stops){const [dark,light]=[verifyFg,luma(bg)].sort((x,y)=>x-y);assert.ok((light+.05)/(dark+.05)>=4.5,'verification label meets contrast across the button');}
  await verify.evaluate(e=>e.scrollIntoView({block:'center'}));
  if(out&&(width===390||width===1440))await p.screenshot({path:out+'/'+width+'-verify.jpg',type:'jpeg',quality:70});
  console.log('PASS courier verify contrast, disabled and keyboard focus',width,height);
  assert.deepEqual(writes,[]);
  await verify.press('Enter');
  try{
   await p.getByText(/актуальность доставки не подтверждена/).waitFor();
   assert.ok(await code.isDisabled()&&await verify.isDisabled(),'Code controls must stay locked until attempts are refreshed');
  }finally{releaseRead();}
  await p.getByText(/Попытки исчерпаны/).waitFor();
  assert.ok(await code.isDisabled()&&await verify.isDisabled(),'Zero attempts must close both code controls');
  assert.match(await code.getAttribute('aria-describedby'),/courier-code-exhausted/);
  const support=p.getByRole('link',{name:'Связаться с поддержкой по доставке'});
  assert.equal(await support.getAttribute('href'),'#/support/new?delivery='+id);
  assert.equal(readsAfterRejection,1,'A rejected mock attempt must be followed by one status read');
  assert.deepEqual(writes,[{path:'/api/courier/jobs/'+id+'/verify',body:{code:'123456'}}]);
  if(width===390||width===1440)await frame('attempts-exhausted');
  console.log('PASS courier rejected attempt, one refresh and locked code',width,height);
  assert.deepEqual(errors,[]);
  console.log('PASS courier history failure/last page',width,height);
 }finally{await c.close();}
}));}finally{await b.close();}
