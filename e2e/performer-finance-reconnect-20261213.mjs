import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
const base='http://127.0.0.1:18720',rev=process.env.TRAKSOS_BUILD_REV||'qa147-finance';
const id=n=>'79010000-0000-4000-8000-'+String(n).padStart(12,'0');
const orderId=id(1),bookingId=id(2);
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const roots=['web/dist','web/public'].map(x=>resolve(x));
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
const until=async cb=>{for(let i=0;i<140&&!cb();i++)await new Promise(r=>setTimeout(r,36));if(!cb())throw Error('Missing fixture transition');};
const cases=[];
async function run(width,height,role,failure) {
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const writes=[],errors=[],sockets=[];
 let balanceReads=0,ledgerReads=0,fresh=false,unavailable=failure;
 try {
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-only');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(p==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
   if(q.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/me')return r.fulfill({json:{id:'fixture-'+role,name:'Учебный исполнитель',roles:[role],performer:{kind:role,line_status:'online',verification:'approved',services:[role==='tow'?'tow':'electric']}}});
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(p.startsWith('/api/offers/'))return r.fulfill({json:{accepted:true}});
   if(p==='/api/me/referral')return r.fulfill({json:{balance:0,rules:{spendCapPct:10}}});
   if(p==='/api/performer/balance'){balanceReads++;if(fresh)await new Promise(r=>setTimeout(r,450));if(fresh&&unavailable==='balance')return r.fulfill({status:503,json:{error:'fixture-balance'}});return r.fulfill({json:{to_pay:fresh?250000:100000,paid:0,cash_debt:0,paused:false}});}
   if(p==='/api/performer/ledger'){ledgerReads++;if(fresh)await new Promise(r=>setTimeout(r,550));if(fresh&&unavailable==='ledger')return r.fulfill({status:503,json:{error:'fixture-ledger'}});return r.fulfill({json:[{id:fresh?202:101,kind:'payout',amount:150000,created_at:'2026-12-11T12:00:00Z',note:fresh?'Учебная свежая проводка':'Учебная старая проводка'}]});}
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   for(const root of roots){const path=resolve(root,p==='/'?'index.html':'.'+p);if(!path.startsWith(root+'/'))continue;
    try{await fs.access(path);return r.fulfill({path,contentType:mime[extname(path)]});}catch{}}
   return r.fulfill({status:404,body:''});
  });
  const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
  const main=p.locator('main').filter({has:p.getByRole('heading',{name:'Финансы',exact:true})});
  const old=main.getByText('Учебная старая проводка',{exact:true}),next=main.getByText('Учебная свежая проводка',{exact:true});
  const field=main.getByRole('textbox',{name:'Поиск в загруженных операциях'}); 
  await p.goto(base+'/#/work/me/money',{waitUntil:'domcontentloaded'});
  await old.waitFor();
  await field.fill('101');
  await until(()=>sockets.length>0&&balanceReads>0&&ledgerReads>0);
  const readSizes=()=>[balanceReads,ledgerReads];
  const visible=async()=>[await old.count(),await next.count(),(await main.locator('.sum.total').innerText()).replace(/\s+/g,' '),await field.inputValue()];
  const initial=await visible(),before=readSizes(),prevSocket=sockets.length;
  await sockets.at(-1).close({code:1001,reason:'normal fixture reconnect'});
  fresh=true;
  await until(()=>sockets.length>prevSocket);
  const checking=main.getByText('Связь восстановлена. Сверяем баланс и операции…',{exact:true});
  await checking.waitFor();
  assert.equal(await old.count(),1,'old operation remains during check');
  assert.match((await main.locator('.sum.total').innerText()).replace(/\s+/g,' '),/1 000/);
  await checking.waitFor({state:'hidden'});
  assert.deepEqual(readSizes(),[2,2],'one reread each, without duplicate first open');
  assert.deepEqual(before,[1,1]);
  assert.equal(await field.inputValue(),'101');
  assert.equal(await field.evaluate(e=>document.activeElement===e),true);
  assert.equal(new URL(p.url()).hash,'#/work/me/money');
  assert.equal(await old.count(),0,'do not render stale operation after a failed or successful read');
  if(failure){
    const retry=main.getByRole('button',{name:failure==='balance'?'Повторить загрузку баланса':'Повторить загрузку операций',exact:true});
    await retry.waitFor();
    assert.equal(await main.locator('.sum.total').count(),failure==='balance'?0:1);
    if(failure==='balance'){await field.fill('202');await next.waitFor();}
    unavailable='';
    await retry.click();
    await retry.waitFor({state:'hidden'});
    assert.deepEqual(readSizes(),failure==='balance'?[3,2]:[2,3],'retry only the failed read');
  }
  await field.fill('202');
  await next.waitFor();
  const recovered=await visible(),recoveredReads=readSizes();
  assert.match(recovered[2],/2 500/);
  assert.equal(await main.getByText('Сумма проводок не подтверждает поступление денег на банковский счёт.',{exact:true}).isVisible(),true);
  assert.equal(await main.evaluate(()=>document.documentElement.scrollWidth-innerWidth),0);
  await sockets.at(-1).send(JSON.stringify({type:'balance'}));
  await until(()=>balanceReads===recoveredReads[0]+1&&ledgerReads===recoveredReads[1]+1);
  await next.waitFor();
  const q=main.getByRole('button',{name:'Вопрос по операции',exact:true});await q.press('Enter');
  const draft=main.getByRole('textbox',{name:'Вопрос по операции №202'});
  await draft.waitFor();
  const openedFocus=await draft.evaluate(e=>e===document.activeElement);
  await main.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
  await draft.waitFor({state:'hidden'});
  const returnFocus=await q.evaluate(e=>e===document.activeElement);
  assert.ok(openedFocus&&returnFocus);
  if(width===390&&!failure){
    await q.press('Enter');
    await draft.fill('Учебный вопрос, ничего не отправляем');
    unavailable='ledger';
    const oldSocket=sockets.length;
    await sockets.at(-1).close({code:1001,reason:'normal fixture reconnect with open draft'});
    await until(()=>sockets.length>oldSocket);
    const retry=main.getByRole('button',{name:'Повторить загрузку операций',exact:true});
    await retry.waitFor();
    assert.equal(await draft.count(),0,'do not allow a write when the operation cannot be verified');
    unavailable='';
    await retry.click();
    await draft.waitFor();
    assert.equal(await draft.inputValue(),'Учебный вопрос, ничего не отправляем');
    await draft.fill('');
    await main.getByRole('button',{name:'Отмена',exact:true}).press('Enter');
    await draft.waitFor({state:'hidden'});
  }
  assert.deepEqual(errors,[]);
  assert.deepEqual(writes,[]);
  if(process.env.QA_REVIEW_CAPTURE==='1'&&!failure&&(width===390||width===1440)&&role==='master'){
    await fs.mkdir('shots',{recursive:true});await p.screenshot({path:'shots/'+width+'-fresh.png',fullPage:true});
  }
  cases.push({width,height,role,failure,initial,recovered,recoveredReads,openedFocus,returnFocus});
 }catch(e){cases.push({width,height,role,failure,error:String(e),writes,errors});}
 finally{await c.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]]) await Promise.all(['master','tow'].flatMap(role=>['','balance','ledger'].map(failure=>run(...dims,role,failure))));}
finally{await b.close()}
console.log(JSON.stringify(cases,null,2));
assert.equal(cases.length,24);
assert.deepEqual(cases.filter(r=>r.error),[]);
