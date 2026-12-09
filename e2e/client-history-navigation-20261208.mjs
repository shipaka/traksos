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
        assert.deepEqual(errors,[],role+' '+width+' JS errors');
        console.log('PASS client history navigation',role,width);
      }finally{await context.close();}
    }
  }
}finally{await browser.close();}
