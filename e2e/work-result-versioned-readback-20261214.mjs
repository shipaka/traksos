import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const root=resolve(process.env.QA_WEB_DIST??'web/dist'),assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
// Secure context is required for the actual browser SHA-256 recovery path.
const base='https://work-result-fixture.invalid';
const id='6328302d-e7a1-4d85-8fa0-0aaac2c92a05',endpoint='/api/orders/'+id;
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const initial={id,number:6094,status:'working',you:'performer',service:'electric',createdAt:'2026-12-14T09:00:00Z',
  arrivedAt:'2026-12-14T09:20:00Z',workStartedAt:'2026-12-14T09:20:00Z',actions:[],events:[],unilateralClosure:null,
  brand:'Учебный автомобиль',address:'Учебный адрес',paymentMethod:'cash',billingStep:60,
  estimate:{zoneName:'Учебная зона',hour:250000},money:{callOut:410000,work:0,amount:410000,total:410000}};
const bill={minutes:40,step:60,units:1,hour:250000,time:250000,waitMinutes:0,waitRate:null,wait:0,extras:[],extrasSum:0,total:250000};
try{
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(10000);
  const writes=[],errors=[],unexpected=[];let reads=0,mode='missing',saved={...initial};
  const proposed=(note,n)=>({...initial,status:'awaiting_confirmation',amountVersion:'awaiting_confirmation:'+n,
    result:'solved',resultNote:note,bill:{...bill},money:{callOut:410000,work:250000,amount:660000,total:660000}});
  p.on('pageerror',e=>errors.push(String(e)));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture-work');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    const ok=json=>r.fulfill({json});
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return ok({ticket:'fixture-only'});
    if(a===endpoint+'/amount'&&q.method()==='POST'){
     const body=q.postDataJSON();writes.push(body);
     if(mode==='lost'){
      saved=proposed(body.note,1);
      return r.fulfill({status:503,json:{error:'fixture_lost_response'}});
     }
     if(mode==='conflict'){
      saved=proposed('Новая редакция сервера',2);
      return r.fulfill({status:409,json:{error:'amount_version_changed',message:'Расчёт уже изменился'}});
     }
     unexpected.push('unexpected amount POST in '+mode);return r.abort();
    }
    if(q.method()!=='GET'){unexpected.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'unknown'});
    if(a==='/api/me')return ok({id:'qa-master',name:'Учебный мастер',roles:['master'],performer:{kind:'master',verification:'approved',line_status:'on_job'}});
    if(a.startsWith(endpoint+'/amount-receipts/')){
     const requestKey=a.split('/').at(-1);
     return ok({orderId:id,requestKey,received:mode!=='lost'&&mode!=='missing-receipt'&&writes.some(x=>x.requestKey===requestKey)});
    }
    if(a===endpoint){
     reads++;
     // The first GET after the lost POST is deliberately stale. F5 must not
     // turn the unresolved operation into a fresh send.
     return ok(mode==='lost'?{...initial,amountVersion:'working:0'}:saved);
    }
    if(a.startsWith('/api/'))return ok([]);
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(base+'/#/order/'+id);
   assert.equal(await p.evaluate(()=>window.isSecureContext&&!!crypto.subtle),true);
   const actions=p.locator('#order-performer-actions');
   const send=actions.getByRole('button',{name:'Отправить клиенту',exact:true});
   const amend=actions.getByRole('button',{name:'Исправить сумму',exact:true});
   const note=actions.getByPlaceholder('Что сделали — одной строкой');
   const retry=p.getByRole('button',{name:'Повторить сверку результата',exact:true});
   const recovery=p.getByRole('region',{name:'Сверка результата работы'});
   const waitEnabled=async locator=>{await locator.waitFor();await p.waitForFunction(()=>{const b=[...document.querySelectorAll('#order-performer-actions button')].find(x=>['Отправить клиенту','Исправить сумму'].includes(x.textContent.trim()));return b&&!b.matches(':disabled');});};
   await p.getByText('Версия расчёта недоступна. Отправка заблокирована до обновления заявки.',{exact:true}).waitFor();
   assert.equal(await send.isDisabled(),true);assert.deepEqual(writes,[]);
   mode='ready';saved={...initial,amountVersion:'working:0'};
   await p.getByRole('button',{name:'Обновить заявку',exact:true}).click();
   await waitEnabled(send);
   await note.fill('Учебный результат');
   mode='lost';
   await send.evaluate(e=>{e.click();e.click();});
   await retry.waitFor();
   assert.equal(writes.length,1);
   assert.match(writes[0].requestKey,/^[a-f0-9]{32}$/);
   assert.equal(writes[0].expectedVersion,'working:0');
   assert.equal(writes[0].note,'Учебный результат');
   assert.deepEqual(writes[0].extras,[]);
   assert.equal(await send.isDisabled(),true);
   const markers=()=>p.evaluate(()=>Object.keys(sessionStorage).filter(k=>k.startsWith('traksos.workPending.v1:')).map(k=>JSON.parse(sessionStorage.getItem(k))));
   const stored=await markers();assert.equal(stored.length,1);assert.deepEqual(Object.keys(stored[0]).sort(),['digest','nonce']);assert.equal(stored[0].nonce,writes[0].requestKey);
   await p.reload();await retry.waitFor();
   assert.equal(await send.isDisabled(),true);assert.deepEqual(await markers(),stored);assert.equal(writes.length,1);
   const before=reads;mode='missing-receipt';
   await retry.click();await retry.waitFor();
   assert.deepEqual(await markers(),stored);assert.equal(writes.length,1);
   mode='ready';
   if(width===1440)saved=proposed('Изменено после отправки',1);
   await retry.click();
   await recovery.getByText(width===1440?'Сервер подтвердил прежнюю отправку. Расчёт с тех пор изменился; отображается актуальная заявка.':'Текущий результат и строки расходов подтверждены чтением заявки.',{exact:true}).waitFor();
   await waitEnabled(amend);assert.ok(reads>before);assert.equal(writes.length,1);assert.deepEqual(await markers(),[]);
   await note.fill('Моя устаревшая правка');mode='conflict';
   await amend.click();
   await recovery.getByText('Сервер отклонил устаревший расчёт. Проверьте обновлённую заявку перед новой отправкой.',{exact:true}).waitFor();
   await waitEnabled(amend);
   assert.equal(await note.inputValue(),'Новая редакция сервера');
   assert.equal(writes.length,2);assert.equal(writes[1].expectedVersion,'awaiting_confirmation:1');
   assert.notEqual(writes[1].requestKey,writes[0].requestKey);assert.deepEqual(await markers(),[]);
   assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS versioned work result: missing version, double click, lost response, F5, readback, stale conflict',width,height);
  }catch(e){console.error({width,height,errors,unexpected,writes,body:(await p.locator('body').innerText()).slice(0,2500)});throw e;}finally{await c.close();}
 }
}finally{await browser.close();}
