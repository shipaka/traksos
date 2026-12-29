// Actual web UI on a disposable loopback sandbox; synthetic business reads.
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.BASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const out=process.env.QA_LOG??'/tmp/traksos-station-history';
await mkdir(out,{recursive:true});
const json=async(path,opts={})=>{const r=await fetch(base+path,opts);assert.ok(r.ok,path+' '+r.status);return r.json();};
const tokens={};
for(const role of ['master','tow','service']){
  const {token}=await json('/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
    body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  tokens[role]=token;
  for(const a of ['performer','privacy']){
    const offer=await json('/api/offers/current/'+a);
    if(offer?.id)await json('/api/offers/'+offer.id+'/accept',{method:'POST',
      headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:'{}'});
  }
}
const moves={earnings:'33400',payouts:'0',adjustments:'0',refundCharges:'0',points:'0',legacyCashCommission:'0',
  legacyCashCommissionPaid:'0',other:'0',net:'33400',entries:'1',otherEntries:'0'};
const booking=id=>'d2000000-0000-4000-8000-'+String(id).padStart(12,'0');
const target=booking(123);
const closed=Array.from({length:23},(_,i)=>({
  id:booking(101+i),number:501+i,status:'closed',statusName:'Закрыто',
  vehicle:{brand:'Scania',model:'R450',plate:i===22?'А789МР78':'М123РТ78'},
  client:{name:i===22?'Тестовый клиент X':'Учебный клиент'},needName:'Электрика',
  createdAt:'2026-12-10T11:00:00Z',
}));
const center={name:'Учебная рембаза',address:'Тестовая улица',hours:'08:00–20:00',rating:0,reviews:0,
  verification:'approved',paused:false,closedToday:false,confirmDue:false,accepts:['quick']};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const baseline=process.env.QA_VISUAL_BASELINE==='1';
try{await Promise.all([[320,568],[390,844],[1440,900]].flatMap(([width,height])=>['master','tow','service'].map(async role=>{
  const context=await browser.newContext({viewport:{width,height},serviceWorkers:'block',locale:'ru-RU',reducedMotion:'reduce',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const layout=async locator=>locator.evaluate(el=>{
    const range=document.createRange();range.selectNodeContents(el);
    return [...range.getClientRects()].map(r=>Math.round(r.y));
  });
  try{
    const p=await context.newPage();p.setDefaultTimeout(10000);
    const issues=[];p.on('pageerror',e=>issues.push(e.message));
    await context.addInitScript(t=>localStorage.setItem('traksos.token',t),tokens[role]);
    const shot=async tag=>p.screenshot({path:`${out}/${role}-${width}-${tag}.png`});
    const active=loc=>loc.evaluate(el=>document.activeElement===el);
    const settleFocus=loc=>loc.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>resolve(document.activeElement===el))));
    let remove=false,reduced=false;
    const sockets=[];
    if(role==='service'&&!baseline)await context.routeWebSocket('**/ws?*',ws=>sockets.push(ws));
    await context.route('**/*',async r=>{
      const u=new URL(r.request().url());if(u.origin!==base)return r.abort();
      if(role==='service'&&!baseline&&r.request().method()==='POST'&&u.pathname==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
      if(r.request().method()!=='GET')return r.abort();
      if(role==='service'&&u.pathname==='/api/base')return r.fulfill({json:{center,groups:{requests:[],expected:[],repair:[],ready:[],
        done:reduced?closed.slice(0,19):remove?closed.filter(x=>x.id!==target):closed}}});
      if(role==='service'&&u.pathname==='/api/bookings/'+target)return r.fulfill({json:{...closed.at(-1),center,
        arrival:'self',whenDay:'2026-12-10',history:[],notes:[],works:[]}});
      if(u.pathname==='/api/performer/ledger/period')return r.fulfill({json:{
        fromDate:u.searchParams.get('fromDate'),untilDate:u.searchParams.get('untilDate'),currency:'RUB',
        timeZone:'Europe/Moscow',bankReceiptConfirmed:false,expenseCoverage:'unknown',movements:moves}});
      return r.continue();
    });
    const clearCookie=async()=>{const btn=p.getByRole('button',{name:'Понятно',exact:true}).first();
      if(await btn.isVisible())await btn.click();};
    if(role==='service'){
      await p.goto(base+'/#/base/inbox');
      const history=p.getByRole('button',{name:'История',exact:true});await history.click();await clearCookie();
      const search=p.getByRole('searchbox',{name:'Поиск по недавней истории'});
      const result=p.getByText(/^Найдено:/);
      for(const query of ['А789МР78','A789MP78','А 789 МР 78','Тестовый клиент X','523']){
        await search.fill(query);
        if(!baseline)assert.match(await result.textContent(),/^Найдено: 1 из 23/,query);
      }
      await search.fill('Тестовый клиент Х'); // not the same name: Cyrillic Х must not normalize globally
      if(!baseline)assert.match(await result.textContent(),/^Найдено: 0 из 23/);
      await p.getByRole('button',{name:'Сбросить поиск'}).press('Enter');
      if(!baseline)assert.ok(await active(search));
      await search.fill('Scania'); // Keep a non-empty filter across the history navigation.
      const next=p.getByRole('button',{name:'Следующая страница истории'});
      await next.press('Enter');
      await p.getByText(/страница 2 из 2/).waitFor();
      if(!baseline){
        assert.ok(await active(result));
        for(let i=0;i<150&&!sockets.length;i++)await new Promise(r=>setTimeout(r,50));
        assert.ok(sockets.length,'synthetic booking event socket');
        await search.focus();
        reduced=true;
        await sockets.at(-1).send(JSON.stringify({type:'booking'}));
        await p.getByText('Найдено: 19 из 19 · страница 1 из 1',{exact:true}).waitFor();
        assert.ok(await active(search),'refresh must not take search focus');
        reduced=false;
        await sockets.at(-1).send(JSON.stringify({type:'booking'}));
        await p.getByText('Найдено: 23 из 23 · страница 1 из 2',{exact:true}).waitFor();
        assert.ok(await active(search),'expanded history must preserve focus');
        await next.press('Enter');
        await p.getByText(/страница 2 из 2/).waitFor();
        assert.ok(await active(result));
      }
      const row=p.locator(`a[href="#/base/car/${target}"]`);
      await row.waitFor();await row.scrollIntoViewIfNeeded();
      const status=await layout(row.locator('.pill'));await shot('history');
      if(!baseline){
        assert.equal(new Set(status).size,1,JSON.stringify({width,status}));
        await row.press('Enter');await p.waitForURL('**/#/base/car/'+target);
        await p.getByText(/Госномер А789МР78/).waitFor();
        await p.goBack();await row.waitFor();
        assert.equal(await history.getAttribute('aria-pressed'),'true');
        assert.equal(await search.inputValue(),'Scania');
        assert.match(await result.textContent(),/страница 2 из 2/);
        assert.ok(await settleFocus(row));
        await row.press('Enter');await p.waitForURL('**/#/base/car/'+target);
        await p.getByText(/Госномер А789МР78/).waitFor();
        remove=true;
        await p.goBack();
        const notice=p.getByRole('status').filter({hasText:'Открытой записи больше нет'});
        await notice.waitFor();assert.ok(await settleFocus(notice));
        assert.equal(await row.count(),0);
      }
      console.log(role,width,'status lines',new Set(status).size);
    }else{
      await p.goto(base+'/#/work/me/money');
      await p.getByRole('button',{name:'Статистика за период',exact:true}).click();await clearCookie();
      await p.getByRole('button',{name:'Показать статистику',exact:true}).press('Enter');
      await p.getByText('Выбранный период',{exact:true}).waitFor();
      const row=p.locator('.sum').filter({hasText:'Погашение прежних обязательств'}).first();
      await row.scrollIntoViewIfNeeded();const money=await layout(row.locator('b'));await shot('money');
      if(!baseline){assert.equal(new Set(money).size,1);assert.equal(await row.locator('b').textContent(),'0,00 ₽');}
      console.log(role,width,'currency lines',new Set(money).size);
    }
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(issues,[]);
  }finally{await context.close();}
})));}finally{await browser.close();}
