import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const base='http://drop-control-fixture.invalid';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const id='6328302d-e7a1-4d85-8fa0-0aaac2c92a04';
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const messages={
 search:'Вы отказались. Ищем замену.',
 empty:'Вы отказались. Другой исполнитель пока не найден.',
 other:'Вы отказались от заявки.',
 malformed:'Не удалось подтвердить отказ.',
 failure:'Не удалось подтвердить отказ.',
 denied:'Отказ недоступен.'
};
try{
 for(const [w,h,service,outcome] of [
  [320,568,'electric','empty'],[390,844,'electric','search'],[568,320,'electric','malformed'],[1440,900,'electric','failure'],
  [320,568,'consult','search'],[390,844,'consult','empty'],[568,320,'consult','denied'],[1440,900,'consult','other']
 ]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  const writes=[],errors=[],unexpected=[];
  let releaseTicket,releaseRead,reads=0;
  const ticketGate=new Promise(r=>releaseTicket=r),readGate=new Promise(r=>releaseRead=r);
  const endpoint='/api/orders/'+id;
  const order={id,number:6093,status:'accepted',you:'performer',service,createdAt:new Date().toISOString(),
    actions:[],events:[],brand:'Учебный автомобиль',address:'Учебный адрес',money:{callOut:410000,total:430500},limits:{floor:300000,usual:450000,ceil:600000}};
  p.on('pageerror',e=>errors.push(e.stack));
  p.on('console',m=>{if(m.type()==='error'&&/failed to render|TypeError|ReferenceError/i.test(m.text()))errors.push(m.text());});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    const ok=json=>r.fulfill({json});
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST'){await ticketGate;return ok({ticket:'qa-only'});}
    if(a===endpoint+'/drop'&&q.method()==='POST'){
     writes.push(q.postDataJSON());
     if(outcome==='failure')return r.fulfill({status:503,json:{error:'fixture_only'}});
     if(outcome==='denied')return r.fulfill({status:409,json:{error:'bad_status'}});
     if(outcome==='malformed')return ok({ok:true,orderId:'другая заявка',status:'searching'});
     return ok({ok:true,orderId:id,status:outcome==='search'?'searching':outcome==='empty'?'no_performer':'accepted'});
    }
    if(q.method()!=='GET'){unexpected.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'962b951b67f800da842101ce48899983854a50d6'});
    if(a==='/api/me')return ok({id:'qa-master',name:'Учебный мастер',roles:['master'],performer:{kind:'master',verification:'approved',line_status:'on_job'}});
    if(a===endpoint){if(++reads===2)await readGate;return ok(order);}
    if(a.startsWith('/api/'))return ok([]);
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(base+'/#/order/'+id);
   const open=p.getByRole('button',{name:service==='consult'?'Не могу проконсультировать':'Не смогу приехать',exact:true});
   const form=p.getByRole('form',{name:service==='consult'?'Отказ от консультации':'Отказ от выезда',exact:true});
   const note=form.getByRole('textbox',{name:'Причина',exact:true});
   const send=form.getByRole('button',{name:'Отказаться',exact:true});
   // Settle the initial socket reconciliation before exercising drop actions.
   // This suite tests drop semantics, not an order refresh during keyboard input.
   await open.waitFor();
   releaseTicket();
   await open.waitFor({state:'detached'});
   releaseRead();
   await open.waitFor();
   assert.equal(reads,2);
   await open.press('Enter');await note.waitFor();
   assert.ok(await note.evaluate(e=>document.activeElement===e));
   await note.fill('  ');assert.ok(await send.isDisabled());
   await form.getByRole('button',{name:'Оставить заявку',exact:true}).press('Enter');
   assert.ok(await open.evaluate(e=>document.activeElement===e));assert.deepEqual(writes,[]);
   await open.press('Enter');await note.fill('  Учебная причина  ');
   await send.evaluate(e=>{e.click();e.click();});
   await p.getByText(messages[outcome],{exact:!['malformed','failure','denied'].includes(outcome)}).waitFor();
   assert.deepEqual(writes,[{reason:'Учебная причина'}]);
   assert.equal(await p.getByText('Заявка передана другим',{exact:true}).count(),0);
   if(['malformed','failure','denied'].includes(outcome)){
    assert.equal(new URL(p.url()).hash,'#/order/'+id);
    assert.ok(await p.getByRole('link',{name:'К моим заявкам',exact:true}).isVisible());
    assert.equal(await send.count(),0);
   }else await p.waitForURL(/#\/work$/);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS shared drop form',service,outcome,w,h);
  }catch(e){console.error({w,h,service,outcome,errors,body:(await p.locator('body').innerText()).slice(0,2000)});throw e;}finally{await c.close();}
 }
}finally{await browser.close();}
