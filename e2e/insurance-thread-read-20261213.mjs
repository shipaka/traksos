import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://insurance-fixture.invalid',root=resolve('web/dist'),rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const id='50000000-0000-4000-8000-000000000001',url='/api/insurance/requests/'+id;
const roles={owner:['client','owner'],insurer:['insurer']};
const cases=[[320,568],[390,844],[568,320],[1440,900]];
const l=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const sizes={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const capture=process.env.QA_INSURANCE_SHOTS;
let failures=0;
if(capture)await fs.mkdir(capture,{recursive:true});
for(const [width,height] of cases){
 await Promise.all(Object.keys(roles).map(async role=>{
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage(),read=[],writes=[],errors=[],sockets=[];
  p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const d={role,width,height,read,writes,errors};let mode='cold-fail', held=null,ticket=l(),policyHeld=null,policyReads=0;
  const response=()=>p.waitForResponse(r=>new URL(r.url()).pathname===url);
  const req=()=>p.waitForRequest(r=>new URL(r.url()).pathname===url);
   const paint=()=>p.evaluate(()=>{let a=document.activeElement;return {tag:a?.tagName,text:a===document.body?'BODY':a?.textContent?.trim().slice(0,80),overflow:document.documentElement.scrollWidth-innerWidth};});
  try{
   await c.addInitScript(role=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode',role==='insurer'?'insurer':'client');localStorage.setItem('traksos.cookie','1');},role);
   await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket'){if(ticket)await ticket.p;return ok({ticket:'fixture-only'});}
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:roles[role]});
    if(a===url+'/policy'){
     policyReads++;
     if(policyHeld)await policyHeld.p;
     return r.fulfill({status:503,json:{error:'Временный учебный отказ PDF'}});
    }
    if(a===url){
     const x=mode;read.push(x);if(held)await held.p;
     if(['cold-fail','socket-fail'].includes(x))return r.fulfill({status:503,json:{error:'Временный учебный отказ'}});
     if(x==='denied')return r.fulfill({status:403,json:{error:'Доступ отозван'}});
     const data={request:{id,owner_id:'qa-owner',assigned_to:'qa-insurer',status:'sent_to_partner',insurance_stage:'preparing',insurance_choice_id:null,brand:'Scania',model:'Учебный R',year:2019,plate:'А001АА78',agent_name:'Учебный агент',created_at:'2026-12-11T12:00:00Z'},proposals:[],messages:[],hasPolicy:false,isClient:role==='owner',isPartner:role==='insurer'};
     if(x==='offer-comparison'){
      data.request.insurance_stage='offers_sent';
      data.proposals=[
       {id:'quote-a',company:'Учебный страховщик А',product:'Учебный вариант А',premium_kopecks:1250000,coverage:'Учебные условия агента',description:'Учебное описание А'},
       {id:'quote-b',company:'Учебный страховщик Б',product:'Учебный вариант Б',premium_kopecks:1300000,coverage:width===320||width===568?'   ':'',description:'Учебное описание Б'}
      ];
     }
     if(x==='policy-retry'){
      data.request.status='completed';data.request.insurance_stage='policy_sent';data.request.insurance_choice_id='quote-a';data.hasPolicy=true;
     }
     if(x==='missing-message')delete data.messages;
     if(x==='broken-proposals')data.proposals={items:[]};
     return ok(data);
    }
    if(a.startsWith('/api/'))return ok([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path:f,contentType:sizes[extname(f)]});}catch{return r.fulfill({status:404});}
   });
   const main=p.locator('main');
   const local=p.getByText('Не удалось подтвердить актуальное состояние заявки',{exact:true});
   const retry=p.getByRole('button',{name:'Повторить чтение заявки',exact:true});
   const input=p.getByRole('textbox',{name:'Сообщение агенту / клиенту'});
   const shot=async n=>{if((role==='owner'&&[320,1440].includes(width))||(role==='insurer'&&width===568))if(capture)await p.screenshot({path:resolve(capture,role+'-'+width+'-'+n+'.png')});};
   await p.goto(base+'/#/insurance/request/'+id);
   await retry.waitFor();await retry.focus();
   mode='socket-fail';ticket.go();ticket=null;
   await p.waitForFunction(()=>document.readyState==='complete'); 
   for(let i=0;i<80&&sockets.length===0;i++)await p.waitForTimeout(25);
   assert.equal(sockets.length,1);await p.waitForTimeout(170);
   assert.deepEqual(read,['cold-fail'],'initial WebSocket does not take away the retry');
   assert.equal(await retry.evaluate(e=>document.activeElement===e),true);
   mode='manual-ok';
   await retry.press('Enter');await input.waitFor();await input.fill('Несохранённые учебные уточнения');
   await input.focus();await input.evaluate(e=>e.setSelectionRange(3,8));
   mode='healthy-refresh';held=l();const refreshed=req();
   await sockets[0].send(JSON.stringify({type:'vehicle_service',kind:'insurance',requestId:id}));
   await refreshed;
   await p.getByText('Сверяем состояние заявки…',{exact:true}).waitFor();
   const send=p.getByRole('button',{name:'Отправить сообщение',exact:true});
   assert.equal(await send.isDisabled(),true);
   assert.equal(await input.isDisabled(),false);
   const selection=()=>input.evaluate(e=>[document.activeElement===e,e.selectionStart,e.selectionEnd]);
   assert.deepEqual(await selection(),[true,3,8]);
   await p.keyboard.type('у');assert.equal(await input.inputValue(),'Несуённые учебные уточнения');
   const okay=response();held.go();held=null;await okay;await send.waitFor();
   await p.waitForFunction(()=>!document.querySelector('.insurance-send-message')?.disabled);
   assert.deepEqual(await selection(),[true,4,4]);
   await send.focus();
   assert.deepEqual(await send.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor,s.backgroundImage,getComputedStyle(e).outlineWidth];}),['rgb(20, 32, 44)','rgb(250, 139, 57)','none','2px']);
   if(width>=900){await send.hover();assert.equal(await send.evaluate(e=>getComputedStyle(e).backgroundColor),'rgb(255, 161, 85)');}
   await shot('fresh');
   mode='socket-restored';const restored=response();
   await sockets[0].close({code:1012,reason:'Учебный обрыв'});
   assert.equal((await restored).status(),200);
   assert.equal(sockets.length,2);
   await p.waitForFunction(()=>!document.querySelector('.insurance-send-message')?.disabled);
   for(const malformed of ['missing-message','broken-proposals']){
    mode=malformed;const next=response();await p.reload();assert.equal((await next).status(),200);
    await local.waitFor();await retry.waitFor();
    assert.equal(await p.getByText('Не удалось открыть раздел',{exact:true}).count(),0);
    assert.equal(await input.count(),0);assert.equal(await send.count(),0);
    await shot(malformed);
    mode='manual-ok';await retry.press('Enter');await input.waitFor();
    assert.equal(await p.getByRole('heading',{name:/Учебный R/}).count(),1);
   }
   for(let i=0;i<80&&sockets.length<4;i++)await p.waitForTimeout(25);
   assert.equal(sockets.length,4,'each real navigation opened its own socket');
   mode='denied';const blocked=response();
   await sockets.at(-1).send(JSON.stringify({type:'vehicle_service',kind:'insurance',requestId:id}));
   assert.equal((await blocked).status(),403);
   await retry.waitFor();await input.waitFor({state:'hidden'});
   assert.equal(await p.getByRole('heading',{name:/Учебный R/}).count(),0);
   mode='manual-ok';held=l();const pending=req();await retry.press('Enter');await pending;
   assert.equal(await p.getByRole('heading',{name:/Учебный R/}).count(),0);
   assert.equal(await input.count(),0);assert.equal(await send.count(),0);
   const authorized=response();held.go();held=null;assert.equal((await authorized).status(),200);await input.waitFor();
   mode='offer-comparison';const quoted=response();await p.reload();assert.equal((await quoted).status(),200);
   const cards=p.locator('.insurance-offer');
   await p.getByText('Предложения страховых компаний · 2',{exact:true}).waitFor();assert.equal(await cards.count(),2);
   const first=cards.filter({has:p.getByRole('heading',{name:'Учебный страховщик А',exact:true})});
   const second=cards.filter({has:p.getByRole('heading',{name:'Учебный страховщик Б',exact:true})});
   await first.getByText('Покрытие / условия: Учебные условия агента',{exact:true}).waitFor();
   await second.getByText('Покрытие / условия: отдельно не указаны',{exact:true}).waitFor();
   await first.getByText(/^12\s+500\s+₽$/).waitFor();await second.getByText(/^13\s+000\s+₽$/).waitFor();
   await second.getByText('Учебное описание Б',{exact:true}).waitFor();
   await p.getByText('Окончательные условия и цена уточняются агентом перед выдачей полиса.',{exact:true}).waitFor();
   await p.getByText('Лимиты, франшиза, исключения и срок могут быть в описании; уточните недостающие условия у агента.',{exact:true}).waitFor();
   assert.equal(await p.locator('.insurance-offer.chosen').count(),0);
   if(role==='owner')assert.ok(await p.getByRole('button',{name:'Оформить выбранный вариант',exact:true}).isDisabled());
   assert.ok((await paint()).overflow<=1);
   console.log('PASS insurance offer missing coverage',role,width,height);
   mode='policy-retry';const policyCase=response();await p.reload();assert.equal((await policyCase).status(),200);
   const download=p.getByRole('button',{name:'Скачать PDF-полис',exact:true});
   const downloading=p.getByRole('button',{name:'Скачиваем PDF…',exact:true});
   const policyError=p.getByRole('alert').filter({hasText:'Не удалось скачать PDF. Проверьте интернет и повторите.'});
   const policyPath=r=>new URL(r.url()).pathname===url+'/policy'&&r.request().method()==='GET';
   const waitPolicy=()=>p.waitForResponse(policyPath);
   for(let n=1;n<=2;n++){
    await download.waitFor();assert.equal(await download.isDisabled(),false);
    policyHeld=l();const rejected=waitPolicy();
    const requested=p.waitForRequest(r=>new URL(r.url()).pathname===url+'/policy'&&r.method()==='GET');
    if(n===1)await download.evaluate(e=>{e.click();e.click();});else await download.click();
    await requested;await downloading.waitFor();assert.equal(await downloading.isDisabled(),true);
    await p.waitForTimeout(100);assert.equal(policyReads,n);
    policyHeld.go();policyHeld=null;assert.equal((await rejected).status(),503);
    await policyError.waitFor();await download.waitFor();assert.equal(await download.isDisabled(),false);
   }
   assert.equal(policyReads,2);
   console.log('PASS insurance policy download single flight and retry',role,width,height);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS insurance detail',role,width,height,'first socket, draft and selection, incomplete response, denied retry, CTA contrast');
  }catch(e){failures++;d.error=String(e);d.focus=await paint();d.body=(await p.locator('body').innerText()).slice(0,800);console.error(JSON.stringify(d));}
  await c.close();
 }));
}
await browser.close();
assert.equal(failures,0,'insurance thread failures');
