// Read-only, synthetic local acceptance for #432 QA24H-61-01.
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {issueSandboxTicket,SANDBOX_LANDING} from '../server/src/services/sandboxTickets.ts';

const base=process.env.SANDBOX_BROWSER_BASE_URL,secret=process.env.SANDBOX_SHARED_SECRET;
if(!/^http:\/\/127\.0\.0\.1:\d+$/.test(base??'')||!secret||process.env.SANDBOX_INSTANCE!=='true')throw Error('Local sandbox only');
const health=await fetch(base+'/api/health').then(r=>r.json());
assert.equal(health.sandbox,true);
const shots=process.env.QA_LOG??'e2e/shots/mini-pagination';
await fs.mkdir(shots,{recursive:true});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:undefined);
const observedAt=Date.UTC(2026,11,1);
const cursor={beforeAt:new Date(observedAt).toISOString(),beforeId:'11111111-1234-4111-8111-111111111111'};
const payload=(blockLabel)=>({
 observedAt,blockLabel,details:[],maker:'Scania',model:'R450',vehicle:'TRUCK',format:'J1939_DM1',
 origin:'TRAKSOS',route:'TRUCK_PORT',outcome:'DECODED',kind:'OFFLINE_IMPORT',apkVersion:2,
});
const longBlock='BCIR450'.repeat(12),longPart='1918498A'.repeat(12);
const subject=(id,block)=>id.endsWith('-1')&&process.env.QA_MINI_PAGINATION_BASELINE!=='true'
 ? {...payload(longBlock),part:longPart} : payload(block);
const privateReport=(id,block)=>({id,observed_at:cursor.beforeAt,received_at:cursor.beforeAt,payload:{...subject(id,block),outcome:'PARTIAL'}});
const sharedReport=(id,block)=>({id,order_id:id,shared_at:cursor.beforeAt,summary:subject(id,block)});
const widths=[[320,568],[390,844],[568,320],[1440,900]];
const baseline=process.env.QA_MINI_PAGINATION_BASELINE==='true';
try {
await Promise.all(widths.map(async([width,height])=>{
  const mobile=width<900;
  const c=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,userAgent:mobile?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  await c.route('**/*',r=>new URL(r.request().url()).origin===base?r.continue():r.abort());
  const p=await c.newPage();p.setDefaultTimeout(12000);
  const requests={own:[],received:[]};
  const ownFailures=[503,408,429,0];
  const pendingDeletes=[];
  const deletedIds=[];
  let deletingRead=null;
  for(const id of ['shared-1','shared-2'])await p.route('**/api/me/mini-shared-reports/'+id,route=>{
    assert.equal(route.request().method(),'DELETE');
    assert.equal(deletedIds.includes(id),false);
    let release;
    const hold=new Promise(done=>{release=done;});
    const gate={id,hold,release,read:false};
    pendingDeletes.push(gate);
    deletedIds.push(id);
    deletingRead=gate;
    return route.fulfill({json:{ok:true}});
  });

  const vehicleId='a5250000-0000-4000-8000-000000000001';
  await p.route('**/api/me/mini-garage',r=>r.fulfill({json:{items:[{id:vehicleId,brand:'Mercedes-Benz Trucks',model:'Actros 1853 LS GigaSpace 4x2 Long Haul Edition',plate:'А111АА78'}]}}));
  let releaseShared=()=>{};
  const sharedHold=new Promise(r=>{releaseShared=r;});
  await p.route('**/api/me/mini-reports?*',async r=>{
    const q=new URL(r.request().url()).searchParams,append=q.has('beforeAt');
    requests.own.push(Object.fromEntries(q));
    if(append&&ownFailures.length){
      const status=ownFailures.shift();
      return status===0?r.abort('failed'):r.fulfill({status,json:{error:'fixture'}});
    }
    return r.fulfill({json:append?{items:[privateReport('own-2','Личное продолжение')],next:null}:{items:[privateReport('own-1','Личный отчёт')],next:cursor}});
  });
  await p.route('**/api/me/mini-shared-reports?*',async r=>{
    const q=new URL(r.request().url()).searchParams,append=q.has('beforeAt');
    requests.received.push(Object.fromEntries(q));
    if(deletingRead){
      const gate=deletingRead;
      gate.read=true;
      await gate.hold;
      const rest=[sharedReport('shared-1','Сводка мастера'),sharedReport('shared-2','Продолжение от мастера')]
        .filter(row=>!deletedIds.includes(row.id));
      return r.fulfill({json:{items:rest,next:null}});
    }
    if(append&&!baseline)await sharedHold;
    return r.fulfill({json:append?{items:[sharedReport('shared-2','Продолжение от мастера')],next:null}:{items:[sharedReport('shared-1','Сводка мастера')],next:cursor}});
  });
  const focused=loc=>loc.evaluate(e=>e===document.activeElement);
  try{
    const ticket=issueSandboxTicket('owner',secret,Date.now());
    await p.goto(base+'/#/sandbox-enter?ticket='+encodeURIComponent(ticket),{waitUntil:'domcontentloaded'});
    await p.waitForFunction(hash=>location.hash===hash,SANDBOX_LANDING.owner);
    await p.locator('header.top .sandbox-test-badge').first().waitFor();
    const consent=p.locator('.tr-offer-consent[role=dialog]:visible');
    await p.waitForTimeout(440);
    for(let i=0;i<5&&await consent.count();i++){
      await consent.first().locator('input[type=checkbox]').check();
      await consent.first().getByRole('button',{name:'Принимаю',exact:true}).click();
      await p.waitForTimeout(220);
    }
    const cookie=p.getByRole('button',{name:'Понятно',exact:true});
    if(await cookie.count())await cookie.first().click({timeout:2000}).catch(()=>{});
    await p.evaluate(()=>location.hash='#/mini-diagnostic');
    const legacy=p.getByRole('button',{name:'Показать ещё',exact:true});
    if(baseline){
      await legacy.nth(1).waitFor();
      assert.equal(await legacy.count(),2);
      await legacy.nth(1).evaluate(el=>el.scrollIntoView({block:'center'}));
      await p.screenshot({path:shots+'/before-'+width+'.png'});
      await legacy.nth(1).press('Enter');
      await p.getByText('Продолжение от мастера',{exact:false}).first().waitFor();
      assert.equal(await p.evaluate(()=>document.activeElement?.tagName),'BODY');
      console.log(JSON.stringify({width,baseline:true,duplicateNames:2,focus:'BODY'}));
      return;
    }
    const own=p.getByRole('region',{name:'История диагностик',exact:true});
    const received=p.getByRole('region',{name:'Диагностики от мастеров',exact:true});
    const ownMore=own.getByRole('button',{name:'Ещё мои диагностики',exact:true});
    const sharedMore=received.getByRole('button',{name:'Ещё сводки мастеров',exact:true});
    await ownMore.waitFor();await sharedMore.waitFor();
    assert.equal(await legacy.count(),0);
    const garage=own.getByLabel('Техника из гаража');
    await garage.locator('option').filter({hasText:'GigaSpace 4x2'}).waitFor({state:'attached'});
    assert.ok(await garage.evaluate(e=>{
      const r=e.getBoundingClientRect(),p=e.closest('section').getBoundingClientRect();
      return r.left>=p.left-1&&r.right<=p.right+1&&r.height>=44;
    }), 'a valid long garage entry must not widen its picker');
    assert.ok(await p.evaluate(w=>document.documentElement.scrollWidth<=w+1,width));

    // Keep both cards expanded: the previous overflow also intercepted taps
    // on the next section, even though its own pagination was healthy.
    for(const region of [own,received]){
      const summary=region.locator('summary').first();
      await summary.press('Enter');
      const ID=region.getByText(longPart,{exact:false}).first();
      await ID.waitFor();
      assert.match(await summary.innerText(),new RegExp(longBlock));
      for(const item of [summary,ID]){
        assert.ok(await item.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'long identifier must wrap inside the card');
      }
    }
    assert.ok(await own.getByText(/Подключение: Диагностический разъём тягача/).isVisible());
    assert.ok(await own.getByText(/Результат офлайн-разбора: Запись разобрана частично/).isVisible());
    assert.ok(await received.getByText(/Результат офлайн-разбора: Запись разобрана ·/).isVisible());
    assert.equal(await own.getByText(/TRUCK_PORT|PARTIAL/).count(),0);
    assert.equal(await received.getByText(/DECODED/).count(),0);
    assert.ok(await p.evaluate(w=>document.documentElement.scrollWidth<=w+1,width),'expanded reports must not widen the page');
    for(const b of [ownMore,sharedMore]){
      await b.evaluate(el=>el.scrollIntoView({block:'center'}));
      assert.ok(await b.evaluate(el=>{const r=el.getBoundingClientRect();return r.height>=44&&el.contains(document.elementFromPoint(r.x+r.width/2,r.y+r.height/2));}));
    }
    await p.screenshot({path:shots+'/after-'+width+'.png'});
    const ownRemove=own.getByRole('button',{name:'Удалить отчёт',exact:true});
    const sharedRemove=received.getByRole('button',{name:'Удалить полученную сводку',exact:true});
    const firstPage=received.getByRole('button',{name:'Обновить с первой страницы',exact:true});
    const orderLink=received.getByRole('link',{name:'Заявка',exact:true});
    for(const action of [ownRemove,sharedRemove,firstPage,orderLink]){
      await action.evaluate(el=>el.scrollIntoView({block:'center'}));
      assert.ok(await action.evaluate(el=>{
        const b=el.getBoundingClientRect();
        return b.height>=44&&b.left>=0&&b.right<=innerWidth&&[.15,.5,.85].every(f=>
          el.contains(document.elementFromPoint(b.left+b.width*f,b.top+b.height/2)));
      }),'history actions must fit and accept touches across their width');
    }
    const relation=await sharedRemove.evaluate(el=>{
      const link=el.closest('details').querySelector('a[href^="#/order/"]');
      const b=el.getBoundingClientRect(),a=link.getBoundingClientRect();
      return b.top>=a.bottom+7||b.left>=a.right+7;
    });
    assert.ok(relation,'leave space between opening an order and deleting its summary');
    await sharedRemove.focus();
    assert.ok(await sharedRemove.evaluate(el=>el===document.activeElement&&getComputedStyle(el).outlineStyle==='solid'));
    assert.notEqual(await sharedRemove.evaluate(el=>getComputedStyle(el).backgroundColor),
      await orderLink.evaluate(el=>getComputedStyle(el).backgroundColor),'destructive and neutral actions must look distinct');
    console.log('PASS Mini history controls fit and are distinct',width,height);
    const retry=own.getByRole('button',{name:'Повторить загрузку моих диагностик',exact:true});
    for(const [index,status] of [503,408,429,0].entries()){
      const action=index?retry:ownMore;
      const failed=p.waitForEvent(status===0?'requestfailed':'response',{predicate:event=>{
        const u=new URL(event.url());
        return u.pathname==='/api/me/mini-reports'&&u.searchParams.get('beforeId')===cursor.beforeId&&
          (status===0||event.status()===status);
      }});
      await action.press('Enter');await failed;
      await retry.waitFor();assert.ok(await focused(retry));
      assert.equal(await own.locator('summary').count(),1,'keeps confirmed report after '+status);
      assert.deepEqual(requests.own,[{},...Array(index+1).fill(cursor)]);
      assert.deepEqual(requests.received,[{}]);
    }
    await retry.press('Enter');
    const ownEnd=own.getByText('Все мои диагностики загружены.',{exact:true});
    await ownEnd.waitFor();assert.ok(await focused(ownEnd));
    assert.equal(await own.locator('summary').count(),2);
    assert.deepEqual(requests.own,[{},...Array(5).fill(cursor)]);
    assert.deepEqual(requests.received,[{}]);
    await sharedMore.evaluate(el=>el.scrollIntoView({block:'center'}));
    await sharedMore.click();
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-disabled')==='true');
    await p.keyboard.press('Enter'); // Signalling busy does not dispatch another request.
    const choose=own.getByLabel('Техника из гаража');
    await choose.focus();releaseShared();
    const sharedEnd=received.getByText('Все сводки мастеров загружены.',{exact:true});
    await sharedEnd.waitFor();assert.ok(await focused(choose));
    assert.equal(await received.locator('summary').count(),2);
    assert.deepEqual(requests.received,[{},cursor]);
    assert.deepEqual(requests.own,[{},...Array(5).fill(cursor)]);
    const refresh=received.getByRole('button',{name:'Обновить с первой страницы',exact:true});
    await refresh.evaluate(el=>el.scrollIntoView({block:'center'}));await refresh.click();
    await sharedMore.waitFor();assert.equal(await received.locator('summary').count(),1);
    assert.deepEqual(requests.received,[{},cursor,{}]);
    assert.equal(await sharedEnd.count(),0);
    await sharedMore.press('Enter');
    await sharedEnd.waitFor();assert.ok(await focused(sharedEnd));
    assert.deepEqual(requests.received,[{},cursor,{},cursor]);
    // QA24H-103-01: real browser focus while a synthetic deletion is reread.
    const heading=received.getByRole('heading',{name:'Диагностики от мастеров',exact:true});
    const notice=received.getByText('Удаление полученной сводки подтверждено сервером.',{exact:true});
    for(const [index,id,move] of [[0,'shared-1',true],[1,'shared-2',false]]){
      const row=received.locator('details').first();
      if(!(await row.evaluate(e=>e.open)))await row.locator('summary').press('Enter');
      p.once('dialog',dialog=>dialog.accept());
      await row.getByRole('button',{name:'Удалить полученную сводку',exact:true}).press('Enter');
      for(let i=0;i<100&&!pendingDeletes[index]?.read;i++)await p.waitForTimeout(30);
      const gate=pendingDeletes[index];
      assert.equal(gate?.id,id);
      assert.equal(gate.read,true);
      if(move){await choose.focus();assert.ok(await focused(choose));}
      const before=move?await p.evaluate(()=>window.scrollY):null;
      gate.release();
      await notice.waitFor();
      await p.waitForFunction(({n})=>document.querySelectorAll('[aria-labelledby="mini-shared-history"] details').length===n,{n:1-index});
      assert.ok(await focused(move?choose:heading),move?'a new live focus must remain':'deleted opener needs a sensible focus target');
      if(move)assert.equal(await p.evaluate(()=>window.scrollY),before);
    }
    assert.deepEqual(deletedIds,['shared-1','shared-2']);
    console.log(JSON.stringify({width,height,namedActions:true,cursorRetry:true,focusAtEnd:true,clickNoSteal:true,reset:true,deleteKeepFocus:true,deleteRestoreFocus:true}));
  }finally{releaseShared();for(const gate of pendingDeletes)gate.release();await c.close();}
}));
}finally{await browser.close();}

// Four independent read retries in the built web cabinet, without real writes.
if(process.env.GITHUB_ACTIONS==='true'||process.env.QA_WEB_DIST)await import('./mini-section-retry-focus-20261212.mjs');
