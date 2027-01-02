import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';

const base='http://admin-order-pages.invalid', root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.json':'application/json','.webmanifest':'application/manifest+json'};
const out=process.env.QA_LOG;if(out)await mkdir(out,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const first='10000000-0000-4000-8000-000000000001',second='10000000-0000-4000-8000-000000000002';
const number=(n)=>'QA-'+n;
const item=(n,status='completed')=>({id:'fixture-'+n,number:number(n),status,service:'electric',is_sos:false,created_at:'2026-12-10T01:00:00Z',payment_method:'cash',call_out_amount:null});
const card=(id)=>({
  user:{id,name:id===first?'Учебный пользователь А':'Учебный пользователь Б',phone:'+79000000000',roles:['client','master'],
    created_at:'2026-01-01',status:'active',rating:0,rating_count:0},
  pricing:{defaultFeePct:5,feePctOverride:null,bonus:0,bonusEntries:[]},
  sessions:[],asClient:[],asPerformer:[],vehicles:[],drivers:[],
  performer:{line_status:'offline'},owner:null,reviewsAbout:[],reviewsBy:[],audit:[],ledger:[],payouts:[],balance:null,
  payments:id===first?[
    {id:'hold',number:25,service:'consult',kind:'call_out',method:'sbp',total:81000,status:'held',refunded_amount:0},
    {id:'bill',number:26,service:'consult',kind:'work',method:'invoice',total:70000,status:'pending',refunded_amount:0},
    {id:'visit',number:27,service:'electric',kind:'call_out',method:'card',total:500000,status:'captured',refunded_amount:0},
  ]:[],
});
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async([width,height])=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage(), writes=[],errors=[],reads=[];p.setDefaultTimeout(8500);
 p.on('pageerror',e=>errors.push(String(e)));
 let fail=true,hold=false,release,heldReady;
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-admin-pages');localStorage.setItem('traksos.mode','admin');localStorage.setItem('traksos.cookie','1');});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:'qa-admin',name:'Учебный администратор',roles:['admin']}});
    const match=a.match(/^\/api\/admin\/users\/([^/]+)(\/orders)?$/);
    if(match){
      const id=match[1];
      if(!match[2])return r.fulfill({json:card(id)});
      const role=u.searchParams.get('role'),offset=Number(u.searchParams.get('offset'));
      reads.push([id,role,offset]);
      if(id===first&&role==='client'&&offset>0){
        if(fail)return r.fulfill({status:503,json:{error:'Временная недоступность'}});
        if(hold){await new Promise(r=>{release=r;heldReady?.();});}
      }
      const total=id===second?0:role==='performer'?1:52;
      const items=total===0?[]:role==='performer'?[item('EXEC','en_route')]:offset>0?[item('51'),item('52')]:
        [item('ACTIVE','working'),...Array.from({length:49},(_,i)=>item(i+2))];
      return r.fulfill({json:{items,total,pageSize:50,offset,nextOffset:offset===0&&total>50?50:null}});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{
      try{return await r.fulfill({path:resolve('web/public','.'+a),contentType:mime[extname(path)]});}
      catch{return r.fulfill({status:404,body:''});}
    }
  });
  const switchTo=id=>p.evaluate(id=>{location.hash='#/admin/user/'+id},id);
  await p.goto(base+'/#/admin/user/'+first);
  await p.getByRole('heading',{name:'Учебный пользователь А'}).waitFor();
  const paymentTab=p.getByRole('button',{name:'Платежи',exact:true});
  await paymentTab.click();
  const held=p.getByText('№25 · консультация · СБП',{exact:true});
  await held.waitFor();
  const heldCard=held.locator('xpath=../..');
  assert.match(await heldCard.innerText(),/заморожен/);
  assert.match(await heldCard.innerText(),/810\s*₽/);
  await p.getByText('№26 · консультация · счёт',{exact:true}).waitFor();
  await p.getByText('№27 · выезд · карта',{exact:true}).waitFor();
  assert.equal(await p.getByText('Сумма операции',{exact:true}).count(),3);
  assert.equal(await p.getByText('Списано с клиента',{exact:true}).count(),0);
  assert.equal(await heldCard.getByRole('button',{name:'Вернуть деньги'}).count(),0);
  assert.equal(await p.getByRole('button',{name:'Вернуть деньги'}).count(),1);
  if(out&&[390,1440].includes(width))await p.screenshot({path:out+'/payments-'+width+'.png',fullPage:true});
  const tab=p.getByRole('button',{name:'Заявки',exact:true});await tab.click();
  const client=p.getByRole('region',{name:'Как клиент'}), executor=p.getByRole('region',{name:'Как исполнитель'});
  const next=client.getByRole('button',{name:'Следующая страница'});
  const prior=client.getByRole('button',{name:'Предыдущая страница'});
  const active=client.getByRole('link',{name:/QA-ACTIVE/});
  await active.waitFor();
  assert.match(await client.getByRole('link').first().textContent(),/QA-ACTIVE/);
  assert.equal(await active.getAttribute('href'),'#/order/fixture-ACTIVE');
  await executor.getByRole('link',{name:/QA-EXEC/}).waitFor();
  assert.equal(await client.getByRole('link',{name:/QA-EXEC/}).count(),0);
  assert.equal(await client.getByRole('link').count(),50);
  assert.ok(await prior.isDisabled());
  if(out&&[390,1440].includes(width)){await client.getByRole('heading').scrollIntoViewIfNeeded();await p.screenshot({path:out+'/pages-'+width+'.png'});}
  await next.press('Enter');
  const retry=client.getByRole('button',{name:'Повторить загрузку заявок'});await retry.waitFor();
  assert.ok(await retry.evaluate(e=>document.activeElement===e));
  assert.equal(await client.getByRole('link').count(),0);
  fail=false;await retry.press('Enter');
  const summary=client.getByText(/^Показано 51–52 из 52/);await summary.waitFor();
  assert.ok(await summary.evaluate(e=>document.activeElement===e));
  assert.equal(await client.getByRole('link').count(),2);
  assert.ok(await next.isDisabled());
  assert.equal(reads.filter(r=>r[1]==='performer').length,1);
  await prior.press('Enter');await active.waitFor();
  hold=true;
  const delayed=p.waitForRequest(q=>q.url().includes(first+'/orders?role=client&offset=50'));
  const paused=new Promise(r=>{heldReady=r;});
  let timer;
  const waitPaused=Promise.race([paused,new Promise((_,reject)=>{
    timer=setTimeout(()=>reject(new Error('The previous account request was not actually held')),8500);
  })]);
  try{await Promise.all([next.press('Enter'),delayed,waitPaused]);}finally{clearTimeout(timer);}
  await switchTo(second);
  await p.getByRole('heading',{name:'Учебный пользователь Б'}).waitFor();
  // Switching accounts returns to Profile before the operator re-opens Orders.
  // An early tab click can race this reset, instead of testing stale results.
  await tab.and(p.locator('[aria-pressed="false"]')).waitFor();
  assert.equal(await client.count(),0,'previous account orders are not rendered during the switch');
  const fetchSecond=role=>p.waitForResponse(r=>{
    const u=new URL(r.url());
    return u.pathname===`/api/admin/users/${second}/orders`&&
      u.searchParams.get('role')===role&&u.searchParams.get('offset')==='0'&&r.status()===200;
  });
  const secondReads=[fetchSecond('client'),fetchSecond('performer')];
  await tab.click();
  release();release=undefined;hold=false;
  await Promise.all(secondReads);
  await client.getByText('Заявок нет.',{exact:true}).waitFor();
  await executor.getByText('Выездов нет.',{exact:true}).waitFor();
  assert.equal(await client.getByRole('link').count(),0);
  assert.equal(await executor.getByRole('link').count(),0);
  await paymentTab.click();
  await p.getByText('Платежей через площадку не найдено',{exact:true}).waitFor();
  assert.equal(await held.count(),0);
  assert.doesNotMatch(await p.locator('main').innerText(),/заявки оплачивались наличными/);
  assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
  console.log('PASS CRM user orders pages',width,height);
 }finally{if(release)release();await c.close();}
}));}finally{await browser.close();}
