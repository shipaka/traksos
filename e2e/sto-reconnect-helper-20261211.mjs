import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.PUBLIC_URL,out=process.env.QA_LOG;
assert.equal(process.env.SANDBOX_INSTANCE,'true');
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const auth=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({ticket:issueSandboxTicket('service',process.env.SANDBOX_SHARED_SECRET)})});
assert.ok(auth.ok);
const {token}=await auth.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const kind of ['performer','privacy']){
 const data=await fetch(base+'/api/offers/current/'+kind,{headers}).then(r=>r.json());
 if(data?.id)assert.ok((await fetch(base+'/api/offers/'+data.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const stored=await fetch(base+'/api/base',{headers}).then(r=>r.json());assert.ok(stored.center?.id);
const bid='e6130000-0000-4000-8000-000000000065';
const d={id:bid,status:'new',statusName:'Новый запрос',vehicle:{brand:'DAF',model:'QA-STO-65',year:2024},
 client:{name:'Учебный клиент'},need:'electric',needName:'Электрика',whenDay:'2026-12-12',whenTime:'16:45',arrival:'self',
 createdAt:'2026-12-11T06:00:00Z',comment:'Учебная запись СТО 65'};
// The fixture action text is small, so both visible gradients must stay above 4.5:1.
const luminance=rgb=>rgb.map(v=>v/255).map(v=>v<=0.04045?v/12.92:((v+0.055)/1.055)**2.4)
 .reduce((sum,v,i)=>sum+v*[.2126,.7152,.0722][i],0);
const colors=css=>[...css.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
const contrast=async (link,state)=>{
 const {fg,bg}=await link.evaluate(e=>{const s=getComputedStyle(e);return {fg:s.color,bg:s.backgroundImage};});
 const [text]=colors(fg), stops=colors(bg);
 assert.ok(text && stops.length>=2,JSON.stringify({state,fg,bg}));
 for(const stop of stops){
  const [dark,light]=[luminance(text),luminance(stop)].sort((a,b)=>a-b);
  assert.ok((light+.05)/(dark+.05)>=4.5,JSON.stringify({state,fg,bg}));
 }
};
const empty=()=>({requests:[],expected:[],repair:[],ready:[],done:[]});
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
const until=async(cb)=>{for(let i=0;i<90&&!cb();i++)await new Promise(r=>setTimeout(r,60));assert.ok(cb(),'Expected socket or response');};
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) {
  const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  // Older Android WebView does not expose Object.hasOwn.
  if(width===320)await c.addInitScript(()=>{delete Object.hasOwn;});
  await c.addInitScript(t=>{localStorage.setItem('traksos.token',t);localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');},token);
  const sockets=[],reads=[],writes=[],errors=[];
  let available=true, failed=false, repair=false, heldRead=null;
  await c.routeWebSocket('**/ws?*',w=>{sockets.push(w);});
  await c.route('**/*',async route=>{
   const q=route.request(),u=new URL(q.url());
   if(u.origin!==base)return route.abort();
   if(u.pathname==='/api/auth/realtime-ticket'&&q.method()==='POST')return route.fulfill({json:{ticket:'synthetic-ticket'}});
   if(q.method()!=='GET'){writes.push(q.method()+' '+u.pathname);return route.abort();}
   if(u.pathname==='/api/base'){
    reads.push([u.pathname,available,failed]);
    if(heldRead){const h=heldRead;heldRead=null;await new Promise(resolve=>h.release=resolve);}
    if(failed)return route.fulfill({status:503,json:{message:'Синтетическая ошибка очереди'}});
    const groups=empty();
    if(available)groups.requests.push(d);
    if(repair)groups.repair.push({...d,status:'repair',statusName:'В ремонте'});
    return route.fulfill({json:{...stored,groups}});
   }
   return route.continue();
  });
  const p=await c.newPage();p.setDefaultTimeout(8500);p.on('pageerror',e=>errors.push(e.message));
  await p.goto(base+'/#/base');
  const requestTab=p.getByRole(width===1440?'tab':'button',{name:/^Входящие/}).first();
  await requestTab.click();
  const action=p.getByRole('button',{name:'Готовы принять',exact:true});
  await action.waitFor();
  await until(()=>sockets.length>=1&&reads.length>0);
  await until(()=>reads.length>0&&sockets.length>0);
  const retry=p.getByRole('button',{name:'Обновить очередь СТО',exact:true});
  const decline=p.getByRole('button',{name:'Не можем',exact:true});
  const question=p.getByPlaceholder('Свой вопрос',{exact:true});
  // QA24H-121-01: focus stays in the decision workflow on every form.
  const clarify=p.getByRole('button',{name:'Уточнить',exact:true});
  const isFocused=el=>el===document.activeElement;
  for(const [trigger,form] of [
    [action,p.getByRole('group',{name:'Подтвердить запись',exact:true})],
    [decline,p.getByText('Причина — клиенту предложим другие сервисы рядом',{exact:true})],
    [clarify,p.getByText('Что уточнить у клиента?',{exact:true})],
  ]){
   await trigger.press('Enter');
   await form.waitFor();
   assert.equal(await form.evaluate(isFocused),true,'opened STO form must receive focus');
   if(await form.getAttribute('role')==='group'){
    await p.keyboard.press('Tab');
    assert.equal(await p.getByPlaceholder('например, 15:00',{exact:true}).evaluate(isFocused),true);
   }
   await p.getByRole('button',{name:'Назад',exact:true}).press('Enter');
   await trigger.waitFor();
   assert.equal(await trigger.evaluate(isFocused),true,'Back returns focus to the same STO action');
   await p.waitForFunction(()=>{
    const e=document.activeElement;
    if(!(e instanceof HTMLElement))return false;
    const r=e.getBoundingClientRect(),mid=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);
    return !!mid&&e.contains(mid);
   });
  }
  assert.deepEqual(writes,[],'open and cancel are local-only');
  console.log('PASS STO decision entry and return focus',width,height);
  if(width<900){
   assert.equal(await p.locator('.trakbot-dock-launcher').count(),0,'Floating bot can cover station action');
   await p.getByRole('link',{name:'Открыть TrakBot',exact:true}).waitFor();
   // Decline first opens a local form; no decision or booking write here.
   await decline.click();
   await p.getByText('Причина — клиенту предложим другие сервисы рядом',{exact:true}).waitFor();
   await p.getByRole('button',{name:'Назад',exact:true}).click();
   if(out)await p.screenshot({path:out+'/sto-in-flow-helper-'+width+'.png'});
  }
  await p.getByRole('button',{name:'Уточнить',exact:true}).click();
  await question.fill('Несохранённый учебный вопрос');
  // QA24H-02-16/18: a normal event for another booking is not a reconnect.
  const other='e6130000-0000-4000-8000-000000000099';
  const event=()=>sockets.at(-1).send(JSON.stringify({type:'booking',bookingId:other}));
  const qSubmit=p.getByRole('button',{name:'Спросить',exact:true});
  const pendingNotice=p.getByRole('status').filter({hasText:'Проверяем актуальность заявок СТО'});
  const hold={release:null};heldRead=hold;
  const beforeOrdinary=reads.length;
  await event();await until(()=>reads.length>beforeOrdinary&&typeof hold.release==='function');
  await pendingNotice.waitFor();
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  assert.ok(await qSubmit.isDisabled());
  hold.release();await pendingNotice.waitFor({state:'hidden'});
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  assert.ok(await qSubmit.isEnabled());
  const current=reads.length;failed=true;await event();
  await until(()=>reads.length>current);
  await retry.waitFor();
  await p.getByRole('status').filter({hasText:'Очередь СТО не обновилась'}).waitFor();
  assert.equal(await p.getByText(/Последняя успешная проверка:/).count(),1);
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  assert.ok(await qSubmit.isDisabled());
  if(out&&[390,1440].includes(width))await p.screenshot({type:'jpeg',quality:36,path:out+'/sto-booking-stale-'+width+'.jpg'});
  failed=false;await retry.press('Enter');
  await p.getByText('Очередь СТО обновлена.',{exact:true}).waitFor();
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  assert.ok(await qSubmit.isEnabled());
  console.log('PASS ordinary booking event keeps draft and marks stale read',width,height);
  const before=reads.length;
  failed=true;
  await sockets.at(-1).close({code:1011,reason:'synthetic network interruption'});
  await until(()=>sockets.length>=2&&reads.length>before);
  await retry.waitFor();
  assert.ok(await p.getByRole('button',{name:'Спросить',exact:true}).isDisabled());
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  assert.equal(await p.getByText(/Последняя успешная проверка:/).count(),1);
  if(out)await p.screenshot({path:out+'/sto-stale-draft-'+width+'.png'});
  failed=false;await retry.press('Enter');
  await retry.waitFor({state:'hidden'});
  await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Очередь СТО обновлена.');
  if(out)await p.screenshot({path:out+'/sto-fresh-retry-'+width+'.png'});
  assert.equal(await question.inputValue(),'Несохранённый учебный вопрос');
  await p.getByRole('button',{name:'Назад',exact:true}).click();
  await action.waitFor();
  let from=reads.length;
  available=false;
  await sockets.at(-1).close({code:1011,reason:'synthetic network interruption'});
  await until(()=>sockets.length>=3&&reads.length>from);
  await action.waitFor({state:'hidden'});
  await p.getByText(width===1440?'Заявок в этом разделе нет.':'Новых запросов пока нет.',{exact:true}).waitFor();
  repair=true;await p.reload();
  if(width<900){
   const current=p.getByRole('region',{name:'Текущий ремонт или ближайшая запись'});
   await current.getByText('Текущий ремонт',{exact:true}).waitFor();
   const links=[
    [current.getByRole('link',{name:'Открыть заказ',exact:true}),'#/base/car/'+bid],
    [current.getByRole('link',{name:'Подобрать запчасти',exact:true}),'#/shop?bookingId='+bid]
   ];
   await links[0][0].evaluate(e=>e.scrollIntoView({block:'center'}));
   if(out)await p.screenshot({path:out+'/sto-active-contrast-'+width+'.png'});
   for(const [link,href] of links){
    assert.equal(await link.getAttribute('href'),href);
    assert.ok((await link.boundingBox()).height>=44);
    await link.click({trial:true});
    await p.mouse.move(0,0);
    await contrast(link,'default');
    await link.hover();
    await contrast(link,'hover');
    await p.mouse.down();
    try{assert.ok(await link.evaluate(e=>e.matches(':active')));await contrast(link,'pressed');}finally{await p.mouse.move(0,0);await p.mouse.up();}
    // Keyboard modality exposes focus-visible, not just DOM focus.
    await p.keyboard.press('Tab');await link.focus();
    await contrast(link,'focus');
    assert.ok(await link.evaluate(e=>e===document.activeElement&&e.matches(':focus-visible')&&getComputedStyle(e).outlineStyle==='solid'));
   }
   console.log('PASS station active actions contrast in four states',width,height);
  }else{
   await p.getByText(/QA-STO-65/).first().waitFor();
   assert.equal(await p.locator('.and20-sto-focus-actions').count(),0);
   if(out)await p.screenshot({path:out+'/sto-active-desktop-control.png'});
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  console.log('PASS station reconnect, draft and click area',width,height);
  await c.close();
 }
}finally{await b.close();}
