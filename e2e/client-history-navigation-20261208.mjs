// Real browser regression on the disposable, fictitious-account sandbox only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { config } from '../server/src/config.ts';
import { issueSandboxTicket } from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL;
const db=new URL(config.databaseUrl);
if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(base||'') ||
    db.hostname!=='127.0.0.1' || db.pathname!=='/traksos_workdesk_sandbox' ||
    !config.sandboxInstance || process.env.TRAKSOS_RUN_DISPOSABLE_SCENARIO!=='true')
  throw Error('Disposable localhost workdesk sandbox required');
async function api(method,path,token,body){
  const res=await fetch(base+path,{method,headers:{
    ...(token?{authorization:'Bearer '+token}:{}),
    ...(body===undefined?{}:{'content-type':'application/json'})
  },body:body===undefined?undefined:JSON.stringify(body),signal:AbortSignal.timeout(9000)});
  assert.ok(res.ok,method+' '+path+' HTTP '+res.status);
  return res.json();
}
const health=await api('GET','/api/health');
assert.equal(health.sandbox,true);
assert.equal(health.db,true);
const browser=await chromium.launch();
const routes=[
  ['#/orders/history',/^История$/],
  ['#/orders',/^Сейчас(?: · \d+)?$/],
  ['#/orders/masters',/^Мои мастера$/],
  ['#/orders/blacklist',/^Чёрный список$/]
];
try{
  for(const role of ['driver','owner']){
    const {token}=await api('POST','/api/sandbox/exchange',null,
      {ticket:issueSandboxTicket(role,config.sandboxSharedSecret)});
    for(const kind of ['privacy','client']){
      const doc=await api('GET','/api/offers/current/'+kind);
      if(doc?.id)await api('POST','/api/offers/'+doc.id+'/accept',token,{});
    }
    for(const width of [390,1440]){
      const context=await browser.newContext({viewport:{width,height:900},locale:'ru-RU',serviceWorkers:'block'});
      try{
        await context.addInitScript(value=>{
          localStorage.setItem('traksos.token',value);
          localStorage.setItem('traksos.mode','client');
        },token);
        const page=await context.newPage();
        const errors=[];
        page.on('pageerror',e=>errors.push(e.message));
        const active=async ([hash,label])=>{
          await page.waitForURL(url=>url.hash===hash);
          await page.getByRole('tab',{name:label}).and(page.locator('[aria-pressed="true"]')).waitFor();
          assert.equal(await page.locator('.client-orders-page [role="tab"][aria-pressed="true"]').count(),1);
        };
        await page.goto(base+'/#/',{waitUntil:'domcontentloaded'});
        const summary=page.locator('.account-menu > summary');
        await summary.waitFor();
        const cookie=page.getByRole('button',{name:'Понятно',exact:true});
        if(await cookie.count()&&await cookie.first().isVisible())await cookie.first().click();
        if(width===1440){
          if(role==='owner'){
            await page.getByRole('link',{name:'История затрат и заказов →',exact:true}).click();
            await active(routes[0]);
            await page.goto(base+'/#/',{waitUntil:'domcontentloaded'});
          }
          await page.locator('.approved-pc-case-actions a').filter({hasText:/^История заявок$/}).click();
          await active(routes[0]);
          await page.goto(base+'/#/',{waitUntil:'domcontentloaded'});
        }
        await summary.click();
        await page.locator('.account-menu nav a[href="#/orders/history"]').click();
        await active(routes[0]);
        for(const item of routes){
          await page.getByRole('tab',{name:item[1]}).click();
          await active(item);
          await page.reload({waitUntil:'domcontentloaded'});
          await active(item);
        }
        await page.getByRole('tab',{name:routes[0][1]}).click();
        await active(routes[0]);
        await page.getByRole('tab',{name:routes[1][1]}).click();
        await active(routes[1]);
        await page.goBack();
        await active(routes[0]);
        await page.goForward();
        await active(routes[1]);
        // The API contract is also exercised through actual cancellation in server tests.
        // Here fixed rows isolate presentation: a cancelled appointment is never active.
        const day='2026-12-15', calendarHash='#/orders/calendar/'+day+'/day';
        const cards=[
          {id:'a6fe6fbc-9ae3-42b0-92a5-827899acd401',number:8401,requested_time:'11:00',confirmed_time:'12:00'},
          {id:'a6fe6fbc-9ae3-42b0-92a5-827899acd402',number:8402,requested_time:'11:30',confirmed_time:null},
          {id:'a6fe6fbc-9ae3-42b0-92a5-827899acd403',number:8403,requested_time:null,confirmed_time:null},
        ].map(x=>({...x,kind:'service',service:'electric',brand:'DAF',model:'XF',day,confirmation:'cancelled'}));
        await context.route('**/api/client/calendar?*',async request=>{
          const {searchParams}=new URL(request.request().url());
          if(searchParams.get('from')!==day||searchParams.get('to')!==day)return request.continue();
          assert.equal(request.request().method(),'GET');
          await request.fulfill({json:{timezone:'Europe/Moscow',from:day,to:day,items:cards,truncated:false}});
        });
        await page.goto(base+'/'+calendarHash);
        for(const [card,label] of cards.map((c,i)=>[c,[
          'Согласованное до отмены время: 12:00',
          'Желаемое время: 11:30 · не было подтверждено',
          'Время не было согласовано',
        ][i]])){
          const row=page.locator(`a[href="#/booking/${card.id}"]`);
          await row.getByText(label,{exact:true}).waitFor();
          await row.getByText('Отменено',{exact:true}).waitFor();
          assert.equal(await row.locator('.pill.good').count(),0);
          if(card.confirmed_time)assert.doesNotMatch(await row.innerText(),/11:00|Желаемое время/);
        }
        await page.goBack();
        await active(routes[1]);
        await page.goForward();
        await page.waitForURL(url=>url.hash===calendarHash);
        await page.getByText('Согласованное до отмены время: 12:00',{exact:true}).waitFor();
        assert.deepEqual(errors,[],role+' '+width+' JS errors');
        console.log('PASS client history navigation',role,width);
      }finally{await context.close();}
    }
  }
}finally{await browser.close();}
