// Read-only browser regression on disposable loopback sandbox, not production.
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
const base=process.env.BASE_URL;
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
const out=process.env.QA_LOG??'/tmp/partner-queue-history';
await mkdir(out,{recursive:true});
const token={};
for(const role of ['insurer','inspection']){
  const response=await fetch(base+'/api/sandbox/exchange',{method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(response.status,200);token[role]=(await response.json()).token;
  const headers={authorization:'Bearer '+token[role],'content-type':'application/json'};
  const privacy=await fetch(base+'/api/offers/current/privacy',{headers}).then(r=>r.json());
  if(privacy?.id)assert.ok((await fetch(base+'/api/offers/'+privacy.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const baseline=process.env.QA_VISUAL_BASELINE==='1';
try{await Promise.all([[320,568],[390,844],[1440,900]].flatMap(([width,height])=>['insurer','inspection'].map(async role=>{
  const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
    const p=await context.newPage();p.setDefaultTimeout(9000);
    const errors=[],reads=[];p.on('pageerror',e=>errors.push(e.message));
    await context.addInitScript(t=>localStorage.setItem('traksos.token',t),token[role]);
    const insurance=role==='insurer', kind=insurance?'insurance':'inspection';
    const id=i=>'e2000000-0000-4000-8000-'+String(i).padStart(12,'0');
    const item=i=>({id:id(i),kind,number:2000+i,status:'completed',insurance_stage:'issued',
      brand:'Scania',model:'R450',plate:'А111АА78',created_at:'2026-12-10T11:00:00Z'});
    let failure=2;
    await context.route('**/*',r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base||r.request().method()!=='GET')return r.abort();
      if(u.pathname!==`/api/insurer/${insurance?'requests':'inspections'}/page`)return r.continue();
      const view=u.searchParams.get('view'), page=Number(u.searchParams.get('page')), q=u.searchParams.get('q');
      if(page===2&&failure>0){failure--;reads.push([view,page,q,503]);return r.fulfill({status:503,json:{error:'fixture'}});}
      reads.push([view,page,q,200]);
      return r.fulfill({json:{page,pageSize:30,active:0,history:31,action:0,working:0,completed:31,stages:{completed:31},
        items:view==='active'?[]:page===2?[item(31)]:Array.from({length:30},(_,i)=>item(i+1))}});
    });
    await p.goto(base+(insurance?'/#/insurance/chats':'/#/inspections/processing'));
    await p.getByRole('button',{name:insurance?'История':'История техосмотров',exact:true}).click();
    const ok=p.getByRole('button',{name:'Понятно',exact:true}).first();if(await ok.isVisible())await ok.click();
    const first=p.getByText(/Страница 1 из 2/), second=p.getByText(/Страница 2 из 2/);
    await first.waitFor();
    const next=p.getByRole('button',{name:'Далее',exact:true});
    const prev=p.getByRole('button',{name:'Назад',exact:true});
    const retry=p.getByRole('button',{name:insurance?'Повторить загрузку чатов':'Повторить загрузку техосмотров'});
    await next.press('Enter');await retry.waitFor();
    await p.screenshot({path:`${out}/${role}-${width}-failure.png`});
    if(!baseline){
      assert.ok(await prev.isEnabled());
      assert.equal(await next.isEnabled(),false);
      await prev.press('Enter');await first.waitFor();
      await next.press('Enter');await retry.waitFor();
    }else{
      assert.equal(await prev.count(),0); // Old baseline cannot return; only retry.
      await retry.press('Enter');await retry.waitFor();
    }
    await retry.press('Enter');
    await second.waitFor();
    const active=await second.evaluate(e=>new Promise(resolve=>requestAnimationFrame(()=>resolve(document.activeElement===e))));
    if(!baseline)assert.ok(active);
    assert.deepEqual(reads.filter(x=>x[1]===2).map(x=>x[3]),[503,503,200]);
    assert.equal(await p.getByText(/Дело №2031/).count(),insurance?1:0);
    if(insurance){
      const search=p.getByRole('searchbox',{name:'Найти страховое дело'});
      if(!baseline){
        const described=await search.getAttribute('aria-describedby');assert.ok(described);
        const hint=p.getByText(/марке, модели или госномеру/);assert.ok(await hint.isVisible());
        await search.fill('А111АА78');assert.ok(await hint.isVisible());
        await search.press('Enter');
        await first.waitFor();
        assert.deepEqual(reads.at(-1),['history',1,'А111АА78',200]);
      }
      await search.scrollIntoViewIfNeeded();
    }
    await p.screenshot({path:`${out}/${role}-${width}-success.png`});
    assert.deepEqual(errors,[]);
    console.log('PASS',role,width,height,baseline?'baseline':'recovery');
  }finally{await context.close();}
})));}finally{await browser.close();}
