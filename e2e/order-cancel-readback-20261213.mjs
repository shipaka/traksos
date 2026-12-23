import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://cancel-client-qa.invalid', rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const id='31b40000-0000-4000-8000-000000000311',path='/api/orders/'+id,number=73111;
const hold=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const done=[],shots=process.env.QA_SHOTS;if(shots)await fs.mkdir(shots,{recursive:true});
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
// Isolate each initial render. This fixture checks readback and keyboard state,
// not concurrent rendering. Keep the existing cash cases and exercise an online
// payment with no bank confirmation at both narrow phone widths.
for(const [service,paymentMethod] of [
 ['electric','cash'],['consult','cash'],...(width<=390?[['electric','online']]:[]),
]){
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const sockets=[],reads=[],simulated=[],unexpected=[],errors=[];
 const metrics={service,paymentMethod,width,height,reads,simulated,unexpected,errors};let mode='ok',held=null,entered=null,status='accepted',putEntered=null,putHeld=null,writeMode='lost';
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-cancel');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()==='POST'&&a===path+'/cancel'){
      const was=status;simulated.push({request:q.postDataJSON(),original:was,writeMode});
      if(was==='cancelled')return r.fulfill({status:409,json:{error:'Учебный ответ: заявка уже отменена'}});
      status='cancelled';const gate=putHeld;putEntered?.go();if(gate)await gate.p;
      if(writeMode==='lost')return r.fulfill({status:503,json:{error:'Квитанция в учебной сети потеряна'}});
      return ok({id,status});
    }
    if(q.method()!=='GET'){unexpected.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/me')return ok({id:'qa-client',name:'Учебный участник',roles:['client']});
    if(a===path){
      const current=mode,currentStatus=status;reads.push({mode:current,status:currentStatus});
      if(current==='hold'){const gate=held;entered.go();await gate.p;}
      if(current==='getfail')return r.fulfill({status:503,json:{error:'Учебный сбой чтения'}});
      return ok({id,number,service,createdAt:'2026-12-13T10:00:00Z',you:'client',actions:currentStatus==='accepted'?['cancel']:[],
        status:currentStatus,statusLabel:currentStatus==='accepted'?'Принял заявку':'Отменена',events:[],unilateralClosure:null,
        performer:null,paymentMethod,estimate:{zoneName:'Учебная зона'},money:{callOut:0,total:0},
        ...(currentStatus==='cancelled'?{cancelReason:'Долго ждать'}:{})});
    }
    if(a===path+'/chat')return ok([]);
    if(a.startsWith('/api/'))return ok([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const title=p.getByRole('heading',{name:new RegExp('^№'+number+' · ')});
  const trigger=p.getByRole('button',{name:'Отменить заявку',exact:true});
  const form=p.getByRole('region',{name:'Отмена заявки'});
  const reason=form.getByRole('button',{name:'Долго ждать',exact:true});
  const back=form.getByRole('button',{name:'Не отменять',exact:true});
  const cancel=form.getByRole('button',{name:'Отменить',exact:true});
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,120),href:e?.getAttribute('href')};});
  const tick=async fn=>{for(let i=0;i<130&&!fn();i++)await p.waitForTimeout(20);};
  const shot=async label=>{if(shots&&[320,568,1440].includes(width))await p.screenshot({path:shots+'/'+service+(paymentMethod==='online'?'-online':'')+'-'+width+'-'+label+'.png'});};
  const openHeading=form.getByRole('heading',{name:'Отменить заявку?',exact:true});
  await p.goto(base+'/#/order/'+id);await title.waitFor();await tick(()=>sockets.length>0);await p.waitForTimeout(140);await trigger.waitFor();
  await trigger.press('Enter');await openHeading.waitFor();
  assert.equal(await openHeading.evaluate(e=>document.activeElement===e),true);
  assert.equal(await cancel.isDisabled(),true);
  await reason.press('Enter');
  assert.equal(await reason.getAttribute('aria-pressed'),'true');
  await shot('selected');

  mode='hold';held=hold();entered=hold();
  sockets.at(-1).send(JSON.stringify({type:'order',orderId:id}));
  await Promise.race([entered.p,p.waitForTimeout(5500).then(()=>{throw Error('matching notification was not consumed');})]);
  await cancel.waitFor({state:'hidden'});
  assert.equal(await cancel.count(),0,'no write controls while authorization is refreshed');
  held.go();held=null;await reason.waitFor();
  assert.equal(await reason.getAttribute('aria-pressed'),'true');
  assert.equal(await reason.evaluate(e=>document.activeElement===e),true);
  mode='ok';

  const contrast=async()=>cancel.evaluate(e=>{
    const css=getComputedStyle(e),rgb=(s)=>[...s.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    const l=(x)=>x.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const fg=l(rgb(css.color)[0]),bg=rgb(css.backgroundImage).map(l);
    return Math.min(...bg.map(n=>(Math.max(n,fg)+.05)/(Math.min(n,fg)+.05)));
  });
  assert.ok(await contrast()>=4.5);
  if(width>=900){await cancel.hover();assert.ok(await contrast()>=4.5);}
  putHeld=hold();putEntered=hold();await cancel.press('Enter');
  await Promise.race([putEntered.p,p.waitForTimeout(5500).then(()=>{throw Error('fixture cancellation did not start');})]);
  await form.getByText(/действие уже нельзя отозвать/i).waitFor();
  assert.equal(await back.count(),0);
  assert.equal(await cancel.count(),0);
  assert.equal(await trigger.count(),0);
  await shot('sending');
  const before=reads.length;
  mode=service==='electric'?'getfail':'ok';
  const lost=p.waitForResponse(r=>new URL(r.url()).pathname===path+'/cancel');
  putHeld.go();putHeld=null;
  assert.equal((await lost).status(),503);
  const confirmed=p.getByRole('region',{name:'Расчёт отменённой заявки'});
  if(service==='electric'){
    await p.getByText(/Отмена не подтверждена\. Повторите только загрузку заявки/).waitFor();
    assert.equal(await trigger.count(),0);
    assert.equal(await cancel.count(),0);
    assert.equal(reads.length,before+1);
    mode='ok';
    await p.getByRole('button',{name:'Повторить загрузку заявки',exact:true}).press('Enter');
  }
  await confirmed.waitFor();
  if(paymentMethod==='online'){
    await confirmed.getByText('Заявка отменена',{exact:true}).waitFor();
    await confirmed.getByText('Состояние резерва или возврата пока не подтверждено.',{exact:true}).waitFor();
    assert.equal(await confirmed.getByText(/^(Возвращён|Подтверждена банком|Фактически удержано|Не удержано из резерва)$/).count(),0);
  }
  assert.equal(await trigger.count(),0);assert.equal(await back.count(),0);
  assert.equal(reads.length,before+(service==='electric'?2:1));
  assert.deepEqual(simulated,[{request:{reason:'Долго ждать'},original:'accepted',writeMode:'lost'}]);
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS cancellation explicit action and readback',service,paymentMethod,width,height);
  metrics.finished=true;
 }catch(e){metrics.error=String(e);metrics.body=(await p.locator('body').innerText()).slice(0,2400);}
 finally{held?.go();putHeld?.go();await c.close();}
 if(metrics.error)console.error(JSON.stringify(metrics));done.push(metrics);
}
}
await browser.close();
assert.equal(done.length,10);
assert.equal(done.filter(x=>x.finished).length,10);

