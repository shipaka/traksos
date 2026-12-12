// #432 / #982: normal read-only workdesk flows, dummy offers, no mutations.
import {chromium,devices} from 'playwright';
import {mkdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const out=process.env.QA_LOG??'/tmp/performer-assigned-recovery';
const db=new URL(process.env.DATABASE_URL);
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/traksos_workdesk_sandbox');
await mkdir(out,{recursive:true});
async function account(role){
 const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,secret)})});
 assert.equal(r.status,200);
 const {token}=await r.json();
 for(const audience of ['privacy','performer']){
   const h={authorization:'Bearer '+token,'content-type':'application/json'};
   const d=await fetch(base+'/api/offers/current/'+audience,{headers:h}).then(r=>r.json());
   if(d?.id)assert.ok((await fetch(base+'/api/offers/'+d.id+'/accept',{method:'POST',headers:h,body:'{}'})).ok);
 }
 return token;
}
const auth=Object.fromEntries(await Promise.all(['master','tow'].map(async r=>[r,await account(r)])));
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
const until=async(cb)=>{for(let i=0;i<110&&!cb();i++)await new Promise(r=>setTimeout(r,60));assert.ok(cb(),'Expected loopback read and socket');};
try{
for(const [w,h] of [[320,568],[390,844],[568,320],[1280,800],[1440,900],[1920,1080]])await Promise.all(['master','tow'].map(async role=>{
 const mobile=w<900, service=role==='master'?'electric':'tow';
 const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',reducedMotion:'reduce',serviceWorkers:'block',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 await c.addInitScript(token=>{localStorage.setItem('traksos.token',token);localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');},auth[role]);
 const id=role==='master'?'20a50000-0000-4000-8000-000000000072':'20a50000-0000-4000-8000-000000000073';
 const active={id,number:role==='master'?6902:6903,status:'accepted',service,created_at:new Date().toISOString(),
  accepted_at:new Date().toISOString(),description:'Учебная назначенная работа',address:'Учебная улица',destination:'Учебная стоянка',v_brand:'DAF',v_model:'XF105',v_year:2015,v_plate:'А123ВС47'};
 let read=0, offerRead=0, phase='active', photoFails=false;const sockets=[],writes=[];
 let detailRead=0, detailMode='normal', confirmedStatus='accepted';const steps=[];
 const currentRow=()=>phase==='photo'?{...active,vehicle:{brand:'DAF',model:'XF105',year:2015}}:active;
 await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
 await c.route('**/*',r=>{
  const q=r.request(),u=new URL(q.url());if(u.origin!==base)return r.abort();
  if(u.pathname==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-ticket'}});
  if(q.method()==='POST'&&u.pathname==='/api/orders/'+id+'/step'){
   assert.ok(!mobile);steps.push(q.postDataJSON().action);
   // Local fixture models a committed departure with a lost response.
   detailMode='adjacent';confirmedStatus='en_route';
   return r.fulfill({status:503,json:{error:'Учебный ответ после записи потерян'}});
  }
  if(q.method()!=='GET'){writes.push([q.method(),u.pathname]);return r.abort();}
  if(photoFails&&u.pathname.endsWith('/daf-xf105.webp'))return r.abort();
  if(u.pathname==='/api/orders'&&u.searchParams.get('as')==='performer'){
    read++;
    if(phase==='failed')return r.fulfill({status:503,json:{error:'Учебная ошибка списка работ'}});
    return r.fulfill({json:phase==='empty'?[]:[currentRow()]});
  }
  if(u.pathname==='/api/performer/auctions'){offerRead++;return r.fulfill({json:[]});}
  if(u.pathname==='/api/orders/'+id){
   detailRead++;
   if(detailMode==='fail')return r.fulfill({status:503,json:{error:'Учебная ошибка чтения'}});
   const useId=detailMode==='adjacent'?'unrelated-order':id;
   return r.fulfill({json:{...currentRow(),id:useId,status:detailMode==='stale'?'accepted':confirmedStatus,you:'performer',events:[]}});
  }
  return r.continue();
 });
 const p=await c.newPage();p.setDefaultTimeout(9500);const errors=[];p.on('pageerror',e=>errors.push(e.message));
 const shot=part=>p.screenshot({path:out+'/active-'+role+'-'+w+'-'+part+'.png'});
 try{
  await p.goto(base+'/#/work');
  const desk=p.locator(mobile?'.work-mobile':'.approved-pc-performer');await desk.waitFor();
  const activeLink=mobile?desk.getByRole('link',{name:'Открыть · подтвердить выезд',exact:true}):desk.locator('.desk-priority-action');
  await activeLink.waitFor();
  assert.equal(await activeLink.getAttribute('href'),'#/order/'+id);
  await until(()=>sockets.length>0&&offerRead>0);await shot('fresh');
  if(mobile){
    const helper=desk.getByRole('button',{name:'Открыть TrakBot',exact:true});
    await helper.waitFor();
    assert.equal(await p.locator('.trakbot-dock-launcher').count(),0,'no floating launcher over order actions');
    if(h>w){
      // Extra line-height models layout drift seen with the CI browser's
      // font metrics; require the entire button, not a sliver above the menu.
      const stress=w===320?await p.addStyleTag({content:'.work-mobile-header{padding-bottom:24px!important}'}):null;
      const hit=await activeLink.evaluate(link=>{
        const r=link.getBoundingClientRect(),bar=document.querySelector('nav.tabbar')?.getBoundingClientRect();
        const y=r.top+r.height/2, menuTop=bar?.top??innerHeight;
        const points=[r.left+5,(r.left+r.right)/2,r.right-5];
        const winners=points.map(x=>{const el=document.elementFromPoint(x,y);return [link.contains(el),el?.closest('button, a, nav')?.getAttribute('class')??null];});
        return {rTop:r.top,rBottom:r.bottom,menuTop,winners};
      });
      assert.ok(hit.rTop>=0&&hit.rBottom<=hit.menuTop&&hit.winners.every(([ok])=>ok),
        'the full initial action stays above the bottom menu and accepts three touches: '+JSON.stringify(hit));
      if(stress)await stress.evaluate(el=>el.remove());
    }
    const box=await helper.boundingBox();
    assert.ok(box?.width>=44&&box?.height>=44,'helper tap target is at least 44×44');
    await helper.tap(); const dialog=p.getByRole('dialog',{name:'TrakBot — личный помощник'});
    await dialog.waitFor();
    await dialog.getByRole('button',{name:'Закрыть TrakBot',exact:true}).click();
    await dialog.waitFor({state:'hidden'});
    assert.ok(await helper.evaluate(e=>e===document.activeElement),'closing returns focus to the in-page opener');
    await helper.press('Enter');await dialog.waitFor();
    await p.keyboard.press('Escape');await dialog.waitFor({state:'hidden'});
    assert.ok(await helper.evaluate(e=>e===document.activeElement),'Escape also returns focus');
    console.log('PASS mobile in-page TrakBot, primary hit test and focus return',role,w,h);
  }

  if(!mobile){
   const geometry=await p.evaluate(()=>{
    const n=document.querySelector('.approved-pc-row.current .approved-pc-row-copy strong');
    const ribbon=document.querySelector('.approved-pc-performer-next .approved-pc-stage-steps');
    const last=ribbon?.lastElementChild;
    const rangeFor=e=>{const r=document.createRange();r.selectNodeContents(e);return [...r.getClientRects()];};
    if(!n||!last||!ribbon)throw Error('Missing active order row or steps');
    const pane=ribbon.closest('.approved-pc-pane')?.getBoundingClientRect();
    return {numberLines:rangeFor(n).length,stepCount:ribbon.children.length,
      stageFits:!!pane&&rangeFor(last).every(r=>r.left>=pane.left&&r.right<=pane.right+0.5)};
   });
   assert.deepEqual(geometry,{numberLines:1,stepCount:5,stageFits:true},role+' '+w);
   // QA24H-93-01: the detail card keeps the explanation, the dense row fits.
   const thumbnail=desk.locator('.approved-pc-row.current .approved-pc-photo').first();
   const checkThumbnail=async (label,fullLabel)=>{
    const placeholder=thumbnail.getByRole('img',{name:new RegExp(fullLabel)});
    await placeholder.waitFor();
    assert.equal(await placeholder.locator('span').last().textContent(),label);
    assert.equal(await thumbnail.evaluate(el=>{
     const clip=el.getBoundingClientRect(),t=el.querySelector('.trak-vehicle-no-photo-thumb > span:last-child');
     if(!t)return false;
     const range=document.createRange();range.selectNodeContents(t);
     const lines=[...range.getClientRects()];
     return lines.length>0&&lines.every(x=>x.left>=clip.left+1&&x.right<=clip.right-1&&x.top>=clip.top+1&&x.bottom<=clip.bottom-1);
    }),true,'Short label entirely visible in the thumbnail');
   };
   await checkThumbnail('Нет фото','Точное фото модели пока не добавлено');
   await desk.locator('.approved-pc-case').getByText('Точное фото модели пока не добавлено',{exact:true}).waitFor();
   await shot('compact-placeholder');
   if(w===1280){
    // Deliberately widen Cyrillic glyph spacing; the caption must still fit
    // the narrower frame rather than relying on a particular installed font.
    const widerText=await p.addStyleTag({content:'.trak-vehicle-no-photo-thumb > span:last-child { letter-spacing:2px; }'});
    await checkThumbnail('Нет фото','Точное фото модели пока не добавлено');
    await widerText.evaluate(e=>e.remove());
    phase='photo';await p.reload();await activeLink.waitFor();
    await p.waitForFunction(()=>{const e=document.querySelector('.approved-pc-row.current .approved-pc-photo img');return e?.complete&&e.naturalWidth>0&&e.src.endsWith('/daf-xf105.webp');});
    assert.equal(await thumbnail.locator('.trak-vehicle-no-photo-thumb').count(),0);
    photoFails=true;await p.reload();await activeLink.waitFor();
    await checkThumbnail('Сбой','Не удалось загрузить фото модели');
    await desk.locator('.approved-pc-case').getByText('Не удалось загрузить фото модели',{exact:true}).waitFor();
    await shot('compact-photo-error');
    const previousSockets=sockets.length, previousOffers=offerRead;
    photoFails=false;phase='active';await p.reload();await activeLink.waitFor();
    await until(()=>sockets.length>previousSockets&&offerRead>previousOffers);
   }
   console.log('PASS desktop thumbnail size, long accessible name and detail scope',role,w,h);
   const preview=desk.locator('.approved-pc-performer-case');
   const tabs=preview.getByRole('tablist',{name:'Разделы выбранной заявки'});
   const work=tabs.getByRole('tab',{name:'Работа',exact:true});
   const finance=tabs.getByRole('tab',{name:'Расчёт',exact:true});
   assert.equal(await tabs.locator('[tabindex="0"]').count(),1);
   await work.press('End');
   assert.ok(await tabs.getByRole('tab',{name:'История',exact:true}).evaluate(e=>e===document.activeElement));
   await tabs.getByRole('tab',{name:'История',exact:true}).press('Home');
   await work.press('ArrowRight');
   const client=tabs.getByRole('tab',{name:'Клиент и ТС',exact:true});
   assert.ok(await client.evaluate(e=>e===document.activeElement));
   await client.press('ArrowRight');
   assert.ok(await finance.evaluate(e=>e===document.activeElement));
   assert.equal(await tabs.locator('[tabindex="0"]').count(),1);
   let readsBefore=detailRead;
   detailMode='fail';await sockets.at(-1).send(JSON.stringify({type:'order',orderId:id}));await until(()=>detailRead>readsBefore);
   const retryDetail=preview.getByRole('button',{name:'Повторить чтение',exact:true});
   await retryDetail.waitFor();
   assert.equal(await finance.getAttribute('aria-selected'),'true');
   assert.match(await preview.innerText(),/краткий снимок заявки/);
   detailMode='normal';readsBefore=detailRead;await retryDetail.press('Enter');await until(()=>detailRead>readsBefore);
   await retryDetail.waitFor({state:'hidden'});await work.click();
   readsBefore=detailRead;await preview.getByRole('button',{name:'Выехал',exact:true}).click();
   await until(()=>detailRead>readsBefore);await retryDetail.waitFor();
   assert.deepEqual(steps,['depart']);
   assert.equal(await preview.getByRole('button',{name:'Подтвердить прибытие',exact:true}).count(),0,'adjacent result never advances selected order');
   detailMode='stale';await retryDetail.press('Enter');
   const check=preview.getByRole('button',{name:'Сверить этап',exact:true});
   await check.waitFor();assert.equal(await preview.getByRole('button',{name:'Выехал',exact:true}).isDisabled(),true);
   detailMode='normal';await check.press('Enter');
   await p.waitForFunction(()=>[...document.querySelectorAll('.approved-pc-performer-case button')].some(e=>e.textContent==='Подтвердить прибытие'&&!e.disabled));
   assert.deepEqual(steps,['depart']);
   assert.match(await preview.innerText(),/Этап подтверждён сервером/);
   confirmedStatus='accepted';
   console.log('PASS desktop stage readback, per-case 503 retry, roving tabs',role,w,h);


  }
  const before=read, sock=sockets.length;
  phase='failed';await sockets.at(-1).close({code:1001,reason:'read-only fixture reconnect 1'});
  await until(()=>sockets.length>sock&&read>before);
  const retry=desk.getByRole('button',{name:'Повторить загрузку моих заявок',exact:true});
  await retry.waitFor();await activeLink.waitFor({state:'hidden'});
  await desk.getByText(/Не удалось подтвердить список моих заявок/).waitFor();
  assert.equal(await retry.count(),1);
  assert.equal(await desk.getByRole('button',{name:'Выехал',exact:true}).count(),0);
  if(!mobile)assert.match(await desk.getByRole('tab',{name:/Текущая работа/}).innerText(),/Текущая работа · —/);
  await shot('failed');
  if(mobile){
   // QA24H-86-01: use Tab, not locator.click(), which would scroll the link for us.
   const beforeFailure=read;
   await retry.press('Enter');
   await until(()=>read>beforeFailure);
   await retry.waitFor();
   assert.equal(await retry.evaluate(e=>document.activeElement===e),true,'Repeated failure leaves retry focused');
   assert.equal(await activeLink.count(),0,'Failed retry must not restore stale action');
   const beforeSuccess=read;phase='active';
   await retry.press('Enter');
   await until(()=>read>beforeSuccess);
   await activeLink.waitFor();
   await retry.waitFor({state:'hidden'});
   await p.keyboard.press('Tab');
   assert.equal(await activeLink.evaluate(e=>document.activeElement===e),true,'Natural next Tab reaches current action');
   await p.waitForFunction(()=>{
    const e=document.activeElement,bar=document.querySelector('nav.tabbar');
    if(!e?.matches('.work-mobile-primary')||!bar)return false;
    const r=e.getBoundingClientRect(),b=bar.getBoundingClientRect();
    const center=document.elementFromPoint((r.left+r.right)/2,(r.top+r.bottom)/2);
    return r.top>=0&&r.bottom<=b.top&&!!center&&e.contains(center);
   });
   await shot('keyboard-action-visible');
   const beforeSocket=read, sockBefore=sockets.length;
   phase='failed';await sockets.at(-1).close({code:1001,reason:'read-only fixture reconnect 2'});
   await until(()=>sockets.length>sockBefore&&read>beforeSocket);
   await retry.waitFor();
   await activeLink.waitFor({state:'hidden'});
   console.log('PASS assigned retry keeps recovered focused action above menu',role,w,h);
  }
  const before2=read;phase='empty';await retry.press('Enter');
  await until(()=>read>before2);
  await activeLink.waitFor({state:'hidden'});await retry.waitFor({state:'hidden'});
  let emptyLink=mobile?desk.getByRole('link',{name:'График',exact:true}):desk.getByRole('link',{name:/Мой график и доступность/});
  assert.equal(await emptyLink.getAttribute('href'),'#/work/me/schedule');
  await shot('empty');
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS assigned work read, action safety and desktop layout',role,w,h);
 }finally{await c.close()}
}));
}finally{await browser.close()}
