import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.SANDBOX_BROWSER_BASE_URL??process.env.PUBLIC_URL,rev=process.env.TRAKSOS_BUILD_REV;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
const h=await fetch(base+'/api/health').then(x=>x.json());assert.ok(h.sandbox===true&&h.db===true);if(rev&&/^[a-f0-9]{40}$/.test(rev))assert.equal(h.buildRevision,rev);
const enroll=async role=>{
  const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(r.status,200);const token=(await r.json()).token;
  for(const a of ['client','privacy','performer']){
    const headers={authorization:'Bearer '+token,'content-type':'application/json'};
    const offer=await fetch(base+'/api/offers/current/'+a,{headers}).then(x=>x.json());
    if(offer?.id)await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers,body:'{}'});
  }
  return token;
};
const tokens={owner:await enroll('owner'),driver:await enroll('driver'),master:await enroll('master')};
const browser=await chromium.launch(process.env.QA_CHROMIUM?{executablePath:process.env.QA_CHROMIUM}:{});
const scenario=[];
const timeline=Array.from({length:44},(_,i)=>({id:'script-'+(1+i),author:'Учебный участник',body:'Учебная реплика №'+(1+i)+' — отмечаем позицию в ленте.',createdAt:'2026-12-13T11:00:00Z',isBot:false}));
const cfg={botEnabled:false,canModerate:false,canConfigure:false,canPost:true,publicForDrivers:true};
for(const [width,height,role] of [[1440,900,'owner'],[390,844,'driver'],[320,568,'owner'],[568,320,'driver']]){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<800?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await ctx.newPage();p.setDefaultTimeout(7500);
 const writes=[],errors=[],attempts=[],reads=[],receipts=[];const m={width,height,role,writes,errors};let mode='online',pendingCommit=false,failReceipt=false;
 await ctx.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');},tokens[role]);
 p.on('pageerror',e=>errors.push(String(e)));
 const phrase='Учебная запись для проверки подтверждения '+width+'.';
 const second='Учебная новая строка '+width+'\nДругая строка.';
 const normalizedSecond=second.replace(/\s+/g,' ');
 const header={authorization:'Bearer '+tokens[role]};
 const hasActual=async(body=phrase)=>{const r=await fetch(base+'/api/air/messages',{headers:header});assert.equal(r.status,200);return (await r.json()).messages.filter(m=>m.body===body);};
 try{
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url());if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.continue();
   if(u.pathname==='/api/air/messages'&&q.method()==='GET'){
    const act=await hasActual(),other=await hasActual(normalizedSecond);reads.push({mode,n:act.length+other.length});return r.fulfill({json:{...cfg,messages:[...timeline,...act,...other]}});
   }
   if(u.pathname.startsWith('/api/air/send-receipts/')&&q.method()==='GET'){
    receipts.push(u.pathname.split('/').at(-1));
    if(failReceipt)return r.fulfill({status:503,json:{error:'fixture_only'}});
    return r.continue();
   }
   if(u.pathname==='/api/air/messages'&&q.method()==='POST'){
    const data=q.postDataJSON();assert.ok([phrase,second].includes(data.body),'only known fixture writes permitted');
    attempts.push(data);
    assert.match(data.requestId,/^[a-f0-9-]{36}$/);
    if(attempts.length===2)return r.abort('connectionreset');
    const ack=await r.fetch(); // real isolated PostgreSQL, never a production POST
    if(attempts.length===1){assert.equal(ack.status(),200);pendingCommit=true;return r.abort('connectionreset');}
    assert.equal(ack.status(),200);return r.fulfill({response:ack});
   }
   if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return r.abort();}
   return r.continue();
  });
  await p.goto(base+'/#/air');
  const log=p.getByRole('log',{name:'Сообщения эфира',exact:true});
  const field=p.getByRole('textbox',{name:'Сообщение в эфир',exact:true});
  const send=p.getByRole('button',{name:'Отправить',exact:true});
  await field.waitFor();await log.getByText('Учебная реплика №44 — отмечаем позицию в ленте.').waitFor();
  m.compose=await field.evaluate(e=>{const r=e.getBoundingClientRect(),b=e.form.querySelector('button[type=submit]').getBoundingClientRect();return {tag:e.tagName,type:e.type,w:r.width,h:r.height,buttonWidth:b.width,buttonHeight:b.height,x:r.x,buttonX:b.x,overflow:document.documentElement.scrollWidth-innerWidth}});
  assert.ok(m.compose.tag==='TEXTAREA'&&m.compose.w>=145&&m.compose.w>m.compose.buttonWidth&&m.compose.h>=66&&m.compose.buttonHeight>=44&&m.compose.overflow===0,JSON.stringify(m.compose));
  const snap=()=>log.evaluate(e=>{
   const r=e.getBoundingClientRect();const a=Array.from(e.querySelectorAll('.card.flat')).find(a=>a.getBoundingClientRect().bottom>=r.top+1);
   return {scroll:e.scrollTop,height:e.clientHeight,total:e.scrollHeight,top:a?.innerText.match(/реплика №\d+/)?.[0]??null};
  });
  await log.evaluate(e=>{e.scrollTop=e.scrollHeight*.44;e.dispatchEvent(new Event('scroll'));});
  await p.waitForTimeout(100);
  const mid=await snap();assert.ok(mid.scroll>100&&mid.total-mid.scroll-mid.height>96);
  if([390,1440].includes(width)){await log.scrollIntoViewIfNeeded();await p.screenshot({path:'shots/'+width+'-reading-before.jpg',quality:68});}
  mode='offline';
  await p.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>false});dispatchEvent(new Event('offline'));});
  await log.getByText('Сообщения пока недоступны.').waitFor();
  mode='online';await p.evaluate(()=>{Object.defineProperty(navigator,'onLine',{configurable:true,get:()=>true});dispatchEvent(new Event('online'));});
  await log.getByText('Учебная реплика №44 — отмечаем позицию в ленте.').waitFor();
  await p.waitForTimeout(100);
  const resume=await snap();
  if([390,1440].includes(width))await p.screenshot({path:'shots/'+width+'-reading-after.jpg',quality:68});
  m.reconnect={mid,resume,reads:reads.slice()};
  assert.equal(resume.top,mid.top,'reconnect must preserve the same visible message');
  assert.ok(Math.abs(mid.scroll-resume.scroll)<=2);
  await field.fill(phrase);
  const theme=await field.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor];});
  assert.deepEqual(theme,['rgb(240, 248, 255)','rgb(16, 47, 65)']);
  await send.press('Enter');
  await p.getByRole('status').filter({hasText:'Отправлено'}).waitFor();
  await log.getByText(phrase,{exact:true}).waitFor();await field.waitFor();
  assert.ok(pendingCommit);assert.equal(attempts.length,1);assert.deepEqual(receipts,[attempts[0].requestId]);
  assert.equal((await hasActual()).length,1);assert.equal(await field.inputValue(),'');
  assert.equal(await send.isEnabled(),false);assert.equal(await field.evaluate(e=>document.activeElement===e),true);
  assert.equal(await p.getByRole('alert').count(),0);
  m.afterLost={draft:await field.inputValue(),sendEnabled:await send.isEnabled(),receipts:receipts.slice()};
  if([390,1440].includes(width)){await field.scrollIntoViewIfNeeded();await p.screenshot({path:'shots/'+width+'-confirmed.jpg',quality:68});}
  const currentKey=attempts[0].requestId;
  const getReceipt=async(requestId,token)=>await fetch(base+'/api/air/send-receipts/'+requestId,{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
  assert.deepEqual(await getReceipt(currentKey,tokens[role]),{state:'sent',supportSuggested:false});
  assert.deepEqual(await getReceipt(currentKey,tokens[role==='owner'?'driver':'owner']),{state:'missing'});
  assert.equal((await fetch(base+'/api/air/send-receipts/'+currentKey,{headers:{authorization:'Bearer '+tokens.master}})).status,403);
  const request=(body,requestId)=>fetch(base+'/api/air/messages',{method:'POST',headers:{...header,'content-type':'application/json'},body:JSON.stringify({body,requestId})});
  const changed=await request('Учебный изменённый текст '+width,currentKey);
  assert.equal(changed.status,400);assert.equal((await changed.json()).error,'air_request_changed');
  const sameReplay=await request(phrase,currentKey);assert.equal(sameReplay.status,200);assert.equal((await hasActual()).length,1);
  // A genuinely failed first try must stay editable later and resend only
  // on explicit retry, with the original id and multiline draft preserved.
  failReceipt=true;
  await field.fill(second);await send.press('Enter');
  const verify=p.getByRole('button',{name:'Проверить отправку',exact:true});await verify.waitFor();
  assert.equal(attempts.length,2);assert.equal(await field.inputValue(),second);assert.equal(await send.isEnabled(),false);
  assert.equal(await p.getByRole('button',{name:'Повторить ту же попытку',exact:true}).count(),0);
  failReceipt=false;
  await verify.press('Enter');
  const retry=p.getByRole('button',{name:'Повторить ту же попытку',exact:true});
  await retry.waitFor();assert.equal(attempts.length,2);
  assert.equal(await field.inputValue(),second);assert.equal(await retry.isEnabled(),true);
  await retry.press('Enter');await p.getByRole('status').filter({hasText:'Отправлено'}).waitFor();
  await log.getByText(normalizedSecond,{exact:true}).waitFor();
  assert.equal((await hasActual(normalizedSecond)).length,1);
  assert.equal(attempts.length,3);assert.deepEqual(attempts[2],attempts[1]);
  assert.equal(await field.inputValue(),'');
  m.retry={attempts:attempts.length,receipts:receipts.length};
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  scenario.push(m);console.log(JSON.stringify(m));
 }catch(e){console.error(width,String(e),(await p.locator('body').innerText()).slice(0,2000));throw e;}finally{await ctx.close();}
}
await fs.writeFile('metrics.json',JSON.stringify(scenario,null,2));await browser.close();
