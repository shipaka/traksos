// Real browser regression on the disposable, fictitious-account sandbox only.
import assert from 'node:assert/strict';
import { chromium } from 'playwright';
import { config } from '../server/src/config.ts';
import { issueSandboxTicket } from '../server/src/services/sandboxTickets.ts';

async function openHistoryFromAccountMenu(page){
  const account=page.locator('header.top .account-menu');
  const menu=account.locator(':scope > summary');
  await menu.waitFor({state:'visible'});
  if(await account.getAttribute('open')===null)await menu.click();

  const group=account.locator('details.web-cabinet-menu-group[data-group="history"]');
  const link=group.locator('a[href="#/orders/history"]');
  await link.waitFor({state:'attached'});
  assert.equal(await link.count(),1,'one exact archive link in the account History group');
  if(await group.getAttribute('open')===null)await group.locator(':scope > summary').click();
  await link.waitFor({state:'visible'});
  await link.click();
}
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
        await openHistoryFromAccountMenu(page);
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
        // CAL-01: read-only long history; back and reload restore a link-relative position.
        const scrollRows=Array.from({length:28},(_,i)=>({
          id:'79010000-0000-4000-8000-'+String(i+1).padStart(12,'0'),
          number:9500+i,service:'electric',description:'Учебный архив '+i,
          created_at:new Date(Date.UTC(2026,11,1,i)).toISOString(),status:'completed',payment_method:'cash'
        }));
        const scrollOrders='**/api/orders?as=client',scrollBookings='**/api/bookings',scrollClaims='**/api/warranty-claims';
        const mockOrders=r=>{assert.equal(r.request().method(),'GET');return r.fulfill({json:scrollRows});};
        const mockBookings=r=>{assert.equal(r.request().method(),'GET');return r.fulfill({json:[]});};
        let claimsUnavailable=false;
        let requestRetry,finishRetry;
        const retryRequested=new Promise(resolve=>{requestRetry=resolve;});
        const retryPending=new Promise(resolve=>{finishRetry=resolve;});
        let holdNextClaimsRead=false;
        const mockClaims=async r=>{
          assert.equal(r.request().method(),'GET');
          if(holdNextClaimsRead){
            holdNextClaimsRead=false;requestRetry();
            await retryPending;
            // The earlier page is gone by the time the retry is released.
            await r.fulfill({status:503,json:{error:'Учебная временная ошибка'}}).catch(error=>{
              if(!/Target.*closed|Invalid InterceptionId/i.test(String(error)))throw error;
            });
            return;
          }
          if(claimsUnavailable)return r.fulfill({status:503,json:{error:'Учебная временная ошибка'}});
          await new Promise(resolve=>setTimeout(resolve,200));
          return r.fulfill({json:[{id:'fixture-claim',number:1,orderNumber:9500,status:'reviewing'}]});
        };
        const targetId=scrollRows[13].id;
        // On each armed F5, observe geometry and passive event timing only.
        // Never change scroll, layout, application cache, delays or assertions.
        await page.addInitScript(id=>{
          if(window!==window.top||sessionStorage.getItem('testArchiveF5TraceArmed')!=='1')return;
          sessionStorage.removeItem('testArchiveF5TraceArmed');
          const trace=[],events=[];
          window.testArchiveF5Trace=trace;
          window.testArchiveF5Events=events;
          const start=performance.now(),ids=new WeakMap();
          let prior='',lastSample=-Infinity,nextId=0;
          const nodeId=node=>{
            if(!node)return null;
            if(!ids.has(node))ids.set(node,++nextId);
            return ids.get(node);
          };
          const position=()=>{
            const row=document.querySelector('a[href="#/order/'+id+'"]');
            const main=row?.closest('main');
            const claims=document.querySelector('[aria-label="Мои претензии"]');
            const token=history.state?.traksosArchiveEntry20261211;
            let saved;
            try{saved=JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token];}catch{}
            const top=row?.getBoundingClientRect().top??null;
            return {y:scrollY,top,documentTop:top===null?null:scrollY+top,
              row:nodeId(row),main:nodeId(main),claims:nodeId(claims),
              connected:row?.isConnected??null,
              mainHeight:main?.getBoundingClientRect().height??null,
              claimsHeight:claims?.getBoundingClientRect().height??null,
              pageHeight:document.documentElement?.scrollHeight??null,
              fonts:document.fonts?.status??null,restoration:history.scrollRestoration,
              saved:saved?{top:saved.top,y:saved.y,anchorIsTarget:saved.href==='#/order/'+id}:null};
          };
          const types=['scroll','focusin','wheel','pointerdown','touchstart','keydown','pagehide','hashchange'];
          const detach=()=>{for(const t of types)window.removeEventListener(t,onEvent,true);};
          function onEvent(e){
            const ms=Math.round(performance.now()-start);
            if(ms>3000||events.length>=64){detach();return;}
            // No keyboard value, element content, identifier or URL is logged.
            events.push({ms,type:e.type,trusted:e.isTrusted,...position()});
          }
          for(const t of types)window.addEventListener(t,onEvent,{capture:true,passive:true});
          function sample(now){
            if(now-start>3000||trace.length>=48){detach();return;}
            if(now-lastSample>=64){
              lastSample=now;
              const p=position(),key=JSON.stringify(p);
              if(key!==prior){prior=key;trace.push({ms:Math.round(now-start),...p});}
            }
            requestAnimationFrame(sample);
          }
          requestAnimationFrame(sample);
        },targetId);
        const detailPattern='**/api/orders/'+targetId;
        const mockDetail=r=>{assert.equal(r.request().method(),'GET');return r.fulfill({status:404,json:{error:'Учебная карточка'}});};
        await context.route(scrollOrders,mockOrders);
        await context.route(scrollBookings,mockBookings);
        await context.route(scrollClaims,mockClaims);
        await context.route(detailPattern,mockDetail);
        await page.goto(base+'/#/orders/history');
        await active(routes[0]);
        const target=page.locator('a[href="#/order/'+targetId+'"]');
        await target.waitFor();
        await page.getByText('Претензия №1 · заявка №9500',{exact:true}).waitFor();
        await target.evaluate(a=>window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-190,behavior:'instant'}));
        const top=await target.evaluate(a=>a.getBoundingClientRect().top);
        assert.ok(await page.evaluate(()=>window.scrollY)>100,'fixture must scroll');
        // A direct reload with no previously opened detail must work too.
        await page.reload({waitUntil:'domcontentloaded'});
        await active(routes[0]);
        await page.waitForFunction(({id,top})=>{
          const a=document.querySelector('a[href="#/order/'+id+'"]');
          return !!a&&Math.abs(a.getBoundingClientRect().top-top)<6;
        },{id:targetId,top});
        // Hit-test the point that is on screen now. A locator click can
        // auto-scroll before input on an otherwise visible archive card.
        const hit=await target.evaluate(a=>{
          const rect=a.getBoundingClientRect(),x=rect.x+rect.width/2,y=rect.y+rect.height/2;
          return {x,y,inside:a.contains(document.elementFromPoint(x,y))};
        });
        assert.ok(hit.inside,'archive card must be the visible interaction target');
        await page.mouse.click(hit.x,hit.y);
        await page.waitForURL(url=>url.hash==='#/order/'+targetId);
        await page.goBack();
        await active(routes[0]);
        await target.waitFor();
        await page.waitForFunction(({id,top})=>{
          const a=document.querySelector('a[href="#/order/'+id+'"]');
          return !!a&&Math.abs(a.getBoundingClientRect().top-top)<6;
        },{id:targetId,top});
        // Move before reloading to prove F5 stores the current position, not the old click.
        await target.evaluate(a=>window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-260,behavior:'instant'}));
        const reloadTop=await target.evaluate(a=>a.getBoundingClientRect().top);
        await page.reload({waitUntil:'domcontentloaded'});
        await active(routes[0]);
        await page.waitForFunction(({id,top})=>{
          const a=document.querySelector('a[href="#/order/'+id+'"]');
          return !!a&&Math.abs(a.getBoundingClientRect().top-top)<6;
        },{id:targetId,top:reloadTop});
        // Force a real DOM reflow after F5, not another scroll. Suppress
        // native CSS scroll anchoring so the app's own hold is exercised.
        await target.evaluate(a=>{
          document.documentElement.style.overflowAnchor='none';
          const panel=a.closest('main').querySelector('[aria-label="Мои претензии"]');
          panel.style.paddingBottom='144px';
        });
        await page.waitForFunction(({id,top})=>{
          const row=document.querySelector('a[href="#/order/'+id+'"]');
          return !!row&&Math.abs(row.getBoundingClientRect().top-top)<6;
        },{id:targetId,top:reloadTop});
        // Move the visible row without resizing any observed box. Turn off
        // motion on this anchor so the precondition measures the real displacement.
        const rowStyles=await target.evaluate(a=>{
          const main=a.closest('main');
          const snapshot=()=>({top:a.getBoundingClientRect().top,main:main.offsetHeight,
            claims:main.querySelector('[aria-label="Мои претензии"]').offsetHeight,
            body:document.body.offsetHeight,y:window.scrollY});
          const previous=['translate','transition','animation'].map(key=>[key,a.style.getPropertyValue(key),a.style.getPropertyPriority(key)]);
          a.style.setProperty('transition','none','important');
          a.style.setProperty('animation','none','important');
          const before=snapshot();
          a.style.setProperty('translate','0px 36px','important');
          const after=snapshot();
          if(Math.abs(after.top-before.top-36)>1||after.main!==before.main||
              after.claims!==before.claims||after.body!==before.body||after.y!==before.y)
            throw Error('Fixture geometry: '+JSON.stringify({before,after,translate:getComputedStyle(a).translate}));
          return previous;
        });
        await page.waitForFunction(({id,top})=>{
          const row=document.querySelector('a[href="#/order/'+id+'"]');
          return !!row&&Math.abs(row.getBoundingClientRect().top-top)<6;
        },{id:targetId,top:reloadTop});
        await target.evaluate((a,previous)=>{
          for(const [key,value,priority] of previous){
            if(value)a.style.setProperty(key,value,priority);
            else a.style.removeProperty(key);
            if(key==='translate')a.getBoundingClientRect();
          }
        },rowStyles);
        await page.waitForFunction(({id,top})=>{
          const row=document.querySelector('a[href="#/order/'+id+'"]');
          return !!row&&Math.abs(row.getBoundingClientRect().top-top)<6;
        },{id:targetId,top:reloadTop});
        // Move deliberately, then reflow again. The hold must not fight it.
        await page.mouse.move(Math.floor(width*0.65),400);
        await page.mouse.wheel(0,150);
        await page.waitForFunction(({id,top})=>{
          const row=document.querySelector('a[href="#/order/'+id+'"]');
          return !!row&&Math.abs(row.getBoundingClientRect().top-top)>60;
        },{id:targetId,top:reloadTop});
        await target.evaluate(a=>a.closest('main').querySelector('[aria-label="Мои претензии"]').style.paddingBottom='196px');
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
        assert.ok(Math.abs(await target.evaluate(a=>a.getBoundingClientRect().top)-reloadTop)>30,'Late layout stole manual scroll');
        console.log('PASS CAL-01 late layout and deliberate scroll',role,width);
        // End the synthetic layout/scroll experiment before starting the independent
        // claims fixture. Its actual reload while the retry is pending remains immediate.
        await target.evaluate(a=>{
          a.closest('main').querySelector('[aria-label="Мои претензии"]').style.removeProperty('padding-bottom');
          document.documentElement.style.removeProperty('overflow-anchor');
        });
        await target.evaluate(async(a,top)=>{
          // Cancel any remaining wheel motion, then wait for a real scroll delivery
          // and confirm the unchanged anchor for consecutive animation frames.
          const y=window.scrollY+a.getBoundingClientRect().top-top;
          window.scrollTo({top:y,behavior:'instant'});
          for(let i=0;i<3;i++)await new Promise(resolve=>requestAnimationFrame(resolve));
        },reloadTop);
        const preparedTop=await target.evaluate(a=>a.getBoundingClientRect().top);
        assert.ok(Math.abs(preparedTop-reloadTop)<6,
          'claims fixture must start at the settled archive anchor: '+JSON.stringify({role,width,preparedTop,reloadTop}));
        // When only the independent claims panel is retrying, the existing
        // orders are still readable and an immediate reload must save their anchor.
        async function currentArchiveGeometry(){
          return page.evaluate(id=>{
            const row=document.querySelector('a[href="#/order/'+id+'"]');
            const r=row?.getBoundingClientRect();
            const token=history.state?.traksosArchiveEntry20261211;
            let stored;
            try{stored=JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token];}catch{}
            return {y:window.scrollY,top:r?.top??null,viewport:innerHeight,height:document.documentElement.scrollHeight,
              hit:r?row.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)):false,
              visualTop:visualViewport?.offsetTop??null,restoration:history.scrollRestoration,
              saved:stored?{top:stored.top,y:stored.y,target:stored.href===row?.getAttribute('href')}:null};
          },targetId);
        }
        // Installed after the application registered its save handler. It
        // observes only test geometry and never writes to the app's cache.
        const armUnloadProbe=(trace=false)=>target.evaluate((row,armTrace)=>{
          const capture=()=>{
            try{
              const token=history.state?.traksosArchiveEntry20261211;
              const value=JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token];
              sessionStorage.setItem('testArchiveF5Geometry',JSON.stringify({top:row.getBoundingClientRect().top,y:scrollY,
                viewport:innerHeight,height:document.documentElement.scrollHeight,
                saved:value?{top:value.top,y:value.y,anchorIsTarget:value.href===row.getAttribute('href')}:null}));
            }catch{}
          };
          sessionStorage.removeItem('testArchiveF5Geometry');
          if(armTrace)sessionStorage.setItem('testArchiveF5TraceArmed','1');
          window.addEventListener('beforeunload',capture,{once:true});
        },trace);
        const readUnloadProbe=()=>page.evaluate(()=>{
          const value=sessionStorage.getItem('testArchiveF5Geometry');sessionStorage.removeItem('testArchiveF5Geometry');
          return value?JSON.parse(value):null;
        });
        const beforeClaimsReload=await currentArchiveGeometry();
        await armUnloadProbe(true);
        claimsUnavailable=true;
        await page.reload({waitUntil:'domcontentloaded'});
        await active(routes[0]);
        const retryClaims=page.getByRole('button',{name:'Повторить загрузку претензий'});
        await retryClaims.waitFor();
        const claimsAtUnload=await readUnloadProbe();
        const claimsAtFirstVisible=await currentArchiveGeometry();
        // The error button can appear one frame before the existing archive
        // anchor has replayed. Start the new retry from a restored archive.
        try{
          await page.waitForFunction(({id,top})=>{
            const row=document.querySelector('a[href="#/order/'+id+'"]');
            return !!row&&Math.abs(row.getBoundingClientRect().top-top)<6;
          },{id:targetId,top:reloadTop});
        }catch(error){
          console.error('CAL-01 archive before independent claims retry',JSON.stringify({role,width,expectedTop:reloadTop,
            before:beforeClaimsReload,atUnload:claimsAtUnload,firstVisible:claimsAtFirstVisible,
            after:await currentArchiveGeometry().catch(()=>null),
            trace:await page.evaluate(()=>window.testArchiveF5Trace??[]).catch(()=>[]),
            events:await page.evaluate(()=>window.testArchiveF5Events??[]).catch(()=>[])}));
          throw error;
        }
        holdNextClaimsRead=true;
        try{
          await retryClaims.click();
          await retryClaims.waitFor({state:'hidden',timeout:5000});
          await retryRequested;
          const beforeF5=await target.evaluate(a=>{
            window.scrollTo({top:window.scrollY+a.getBoundingClientRect().top-320,behavior:'instant'});
            const token=history.state?.traksosArchiveEntry20261211;
            let cached;
            try{cached=JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token];}catch{}
            return {top:a.getBoundingClientRect().top,y:window.scrollY,
              viewport:innerHeight,viewportOffset:visualViewport?.offsetTop,
              saved:cached?{y:cached.y,top:cached.top,anchorIsTarget:cached.href===a.getAttribute('href')}:null};
          });
          const whileRetryTop=beforeF5.top;
          assert.ok(Math.abs(whileRetryTop-320)<6,'fixture must move before F5');
          const archiveGeometry=()=>page.evaluate(id=>{
            const row=document.querySelector('a[href="#/order/'+id+'"]');
            const token=history.state?.traksosArchiveEntry20261211;
            let cached;
            try{cached=JSON.parse(sessionStorage.getItem('traksosArchiveScroll20261211')??'{}')[token];}catch{}
            return {y:window.scrollY,top:row?.getBoundingClientRect().top,
              viewport:innerHeight,viewportOffset:visualViewport?.offsetTop,
              scrollHeight:document.documentElement.scrollHeight,
              saved:cached?{y:cached.y,top:cached.top,anchorIsTarget:cached.href==='#/order/'+id}:null};
          },targetId);
          await armUnloadProbe(true);
          await page.reload({waitUntil:'domcontentloaded'});
          await active(routes[0]);
          await retryClaims.waitFor();
          const atUnload=await readUnloadProbe();
          try{
            await page.waitForFunction(({id,top})=>{
              const a=document.querySelector('a[href="#/order/'+id+'"]');
              return !!a&&Math.abs(a.getBoundingClientRect().top-top)<6;
            },{id:targetId,top:whileRetryTop});
          }catch(error){
            console.error('CAL-01 F5 geometry',JSON.stringify({role,width,expectedTop:whileRetryTop,beforeF5,atUnload,afterF5:await archiveGeometry(),
              trace:await page.evaluate(()=>window.testArchiveF5Trace??[]),events:await page.evaluate(()=>window.testArchiveF5Events??[])}));
            throw error;
          }
          console.log('PASS CAL-01 reload during claims retry',role,width);
        }finally{finishRetry();}
        await context.unroute(scrollOrders,mockOrders);
        await context.unroute(scrollBookings,mockBookings);
        await context.unroute(scrollClaims,mockClaims);
        await context.unroute(detailPattern,mockDetail);
        await page.getByRole('tab',{name:routes[1][1]}).click();
        await active(routes[1]);
        console.log('PASS client history back and reload position',role,width);
        // The API contract is also exercised through actual cancellation in server tests.
        // Here fixed rows isolate presentation: a cancelled appointment is never active.
        const day='2026-12-15', calendarHash='#/orders/calendar/'+day+'/day';
        const cards=[
          {id:'a6fe6fbc-9ae3-42b0-92a5-827899acd401',number:8401,requested_time:'11:00',confirmed_time:'12:00',cancelled_at:'2026-12-14T21:15:00Z'},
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
          if(card.cancelled_at)await row.getByText(/^Отмена: 15 дек[., ]+00:15 \(МСК\)$/).waitFor();
          else await row.getByText('Время отмены не зафиксировано',{exact:true}).waitFor();
          assert.equal(await row.locator('.pill.good').count(),0);
          if(card.confirmed_time)assert.doesNotMatch(await row.innerText(),/11:00|Желаемое время/);
        }
        await page.goBack();
        await active(routes[1]);
        await page.goForward();
        await page.waitForURL(url=>url.hash===calendarHash);
        await page.getByText('Согласованное до отмены время: 12:00',{exact:true}).waitFor();
        if(role==='owner'){
          // QA24H-15-01: displayed completion must never imply captured money.
          // All ledgers here are GET fixtures. Checkout is not opened.
          const row=(n,details={})=>({id:'79100000-0000-4000-8000-00000000000'+n,number:9190+n,
            service:'electric',description:'Учебный выезд '+n,created_at:'2026-12-08T10:00:00Z',
            status:'completed',payment_method:'online',call_out_amount:70000,work_amount:80000,...details});
          const online=row(1),grouped=row(2),aborted=row(3,{continuation_of:grouped.id,status:'cancelled'}),
            cash=row(4,{payment_method:'cash'});
          const ids=[online,grouped,aborted,cash].map(o=>o.id);
          const counts=new Map();
          let ledgerPhase='error';
          const deniedWrites=[];
          await context.route('**/*',async r=>{
            const q=r.request(),u=new URL(q.url());
            if(u.origin!==base)return r.abort();
            if(q.method()!=='GET'&&u.pathname.includes('/api/orders/')){
              deniedWrites.push(q.method()+' '+u.pathname);return r.abort();
            }
            if(u.pathname==='/api/orders'&&u.searchParams.get('as')==='client')
              return r.fulfill({json:[online,grouped,aborted,cash]});
            const tokens=u.pathname.split('/');
            const id=tokens[3],record=[online,grouped,aborted,cash].find(o=>o.id===id);
            if(tokens[2]!=='orders'||!ids.includes(id))return r.fallback();
            if(tokens[4]==='payments'){
              counts.set(id,(counts.get(id)??0)+1);
              if(ledgerPhase==='error')return r.fulfill({status:503,json:{error:'Учебный 503'}});
              return r.fulfill({json:[{id:'p-fixture',kind:'work',status:'captured',total:150000,
                created_at:'2026-12-08T10:05:00Z',refunded_amount:0,refund_under_review:true}]});
            }
            if(tokens[4])return r.fallback();
            return r.fulfill({json:{id,number:record.number,service:record.service,status:record.status,
              you:'client',actions:[],events:[],description:record.description,createdAt:record.created_at,
              paymentMethod:record.payment_method,completedAt:'2026-12-08T10:04:00Z',
              estimate:{zoneName:'Учебная зона'},money:{callOut:70000,work:80000,total:150000,clientFee:0,discount:0}}});
          });
          await page.goto(base+'/#/orders/history');
          const summary=page.locator(`a[href="#/order/${online.id}"]`);
          const status='Статус оплаты в карточке';
          await summary.getByText(status,{exact:true}).waitFor();
          assert.match(await summary.innerText(),/По заявке: /);
          assert.doesNotMatch(await summary.innerText(),/поступил|списан|оплачено/i);
          const groupedStatus=page.locator(`li:has(a[href="#/order/${grouped.id}"])`);
          await groupedStatus.getByText(status,{exact:true}).waitFor();
          assert.equal(await page.locator(`li:has(a[href="#/order/${aborted.id}"])`).getByText(status,{exact:true}).count(),0);
          assert.equal(await page.locator(`a[href="#/order/${cash.id}"]`).getByText(status,{exact:true}).count(),0);
          assert.equal(counts.size,0,'no payment request for every history card');

          await summary.click();
          const block=page.getByRole('region',{name:'Оплата завершённой заявки'});
          await block.getByText('Не удалось проверить актуальные платежи',{exact:true}).waitFor();
          assert.equal(counts.get(online.id),1);
          ledgerPhase='captured';
          await block.getByRole('button',{name:'Повторить загрузку платежей',exact:true}).click();
          await block.getByText('Работа · списан',{exact:true}).waitFor();
          await block.getByText('Запрос на возврат проверяется; это ещё не подтверждённый возврат.',{exact:true}).waitFor();
          assert.equal(await page.getByText('Работа · списан',{exact:true}).count(),1);
          assert.equal(counts.get(online.id),2,'one initial GET, one explicit retry');
          assert.equal(await block.getByRole('link',{name:/Оплатить/}).count(),0);
          if(process.env.QA_LOG)await page.screenshot({path:process.env.QA_LOG+'/completed-payment-'+width+'.png'});
          await page.goto(base+'/#/order/'+cash.id);
          await page.getByRole('heading',{name:/№9194/}).waitFor();
          assert.equal(await block.count(),0);assert.equal(counts.has(cash.id),false);
          assert.deepEqual(deniedWrites,[]);
          console.log('PASS client history and completed payment separated',width);
        }
        assert.deepEqual(errors,[],role+' '+width+' JS errors');
        console.log('PASS client history navigation',role,width);
      }finally{await context.close();}
    }
  }
}finally{await browser.close();}
