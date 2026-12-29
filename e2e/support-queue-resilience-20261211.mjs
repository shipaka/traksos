// Loopback-only UI regression: real Chromium and sandbox identity, controlled list reads.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';

const base=process.env.BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal(process.env.SANDBOX_INSTANCE,'true');
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const out=process.env.QA_LOG??'/tmp/support-queue-resilience';
await mkdir(out,{recursive:true});
const baseline=process.env.QA_VISUAL_BASELINE==='1';
const routes={client:'/#/support',moderator:'/#/moderation/support',admin:'/#/admin/section/support'};
const tokens={};
for(const role of Object.keys(routes)){
  const response=await fetch(base+'/api/sandbox/exchange',{method:'POST',
    headers:{'content-type':'application/json'},
    body:JSON.stringify({ticket:issueSandboxTicket(role,process.env.SANDBOX_SHARED_SECRET)})});
  assert.equal(response.status,200);tokens[role]=(await response.json()).token;
  const headers={authorization:'Bearer '+tokens[role],'content-type':'application/json'};
  for(const audience of role==='client'?['client','privacy']:['privacy']){
    const offer=await fetch(base+'/api/offers/current/'+audience,{headers}).then(r=>r.json());
    if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
  }
}
const luminance=(rgb)=>rgb.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4)
  .reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
function contrast(fg,bg){const toL=s=>luminance(s.match(/\d+/g).slice(0,3).map(Number));const ls=[toL(fg),toL(bg)].sort((a,b)=>a-b);return (ls[1]+.05)/(ls[0]+.05);}
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const dims=[[320,568],[390,844],[568,320],[1440,900]];
try{for(const [width,height] of dims)await Promise.all(Object.keys(routes).map(async role=>{
  const c=await browser.newContext({viewport:{width,height},serviceWorkers:'block',locale:'ru-RU',
    timezoneId:width===390?'Asia/Yekaterinburg':'Europe/Moscow',reducedMotion:'reduce',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(11000);
  try{
    const jsErrors=[],seen=[];let narrowed=false,faults=0,pageReadGate=null;
    p.on('pageerror',e=>jsErrors.push(e.message));
    await c.addInitScript(t=>localStorage.setItem('traksos.token',t),tokens[role]);
    await c.route('**/*',async r=>{
      const u=new URL(r.request().url());
      if(u.origin!==base||r.request().method()!=='GET')return r.abort();
      if(!['/api/support/page','/api/admin/support/page'].includes(u.pathname))return r.continue();
      const page=Number(u.searchParams.get('page')),q=u.searchParams.get('q')??'',status=u.searchParams.get('status');
      if(page===2&&faults>0){faults--;seen.push({page,q,code:503});return r.fulfill({status:503,json:{error:'Учебный 503'}});}
      if(page===2&&pageReadGate){const gate=pageReadGate;pageReadGate=null;await gate;}
      const total=narrowed?1:61; // many matches for the fixture search; query is independently recorded
      const items=Array.from({length:Math.min(30,Math.max(0,total-(page-1)*30))},(_,i)=>({
        id:'e1000000-0000-4000-8000-'+String(page*30+i).padStart(12,'0'),number:Number(q||820)+i,
        topic:'Учебное обращение '+(q||'без фильтра')+' / '+page,status,created_at:'2026-12-11T11:00:00Z',
        updated_at:'2026-12-11T11:00:00Z',sla_deadline_at:'2026-12-11T12:00:00Z',first_pending:true,overdue:false,
        last:'Учебная переписка',name:'Тестовый клиент',
      }));
      seen.push({page,q,code:200});
      return r.fulfill({json:{status,page,pageSize:30,total,items,serverNow:'2026-12-11T11:30:00Z'}});
    });
    await p.goto(base+routes[role]);
    const queue=p.getByRole('button',{name:'Открытые',exact:true}).locator('..').locator('..');
    const tab=queue.getByRole('button',{name:'Открытые',exact:true});
    const loaded=page=>queue.getByText(new RegExp('страница '+page+' из','i')).first();
    const input=queue.getByRole('searchbox',{name:'Номер обращения, заявки или доставки',exact:true});
    const next=queue.getByRole('button',{name:'Следующая страница',exact:true});
    const previous=queue.getByRole('button',{name:'Предыдущая страница',exact:true});
    const retry=queue.getByRole('button',{name:/^Повторить загрузку/});
    const focus=loc=>loc.evaluate(e=>document.activeElement===e);
    await loaded(1).waitFor();
    const cookie=p.getByRole('button',{name:'Понятно',exact:true}).first();if(await cookie.isVisible())await cookie.click();
    if(!baseline){const color=await tab.evaluate(e=>{const s=getComputedStyle(e);return [s.color,s.backgroundColor,s.backgroundImage];});
      assert.equal(color[2],'none');assert.ok(contrast(color[0],color[1])>=4.5);
      assert.equal(await tab.getAttribute('aria-pressed'),'true');
      const deadline=queue.locator('time').first();assert.match(await deadline.innerText(),/15:00 МСК/);
      assert.equal(await deadline.getAttribute('datetime'),'2026-12-11T12:00:00Z');
    }
    await input.fill('821');await input.press('Enter');await queue.getByText('Учебное обращение 821 / 1').first().waitFor();
    const requestCount=seen.length;
    if(!baseline){
      for(const invalid of ['821x','12345678901','abc']){
        await input.focus();await input.selectText();await p.keyboard.insertText(invalid);
        assert.equal(await input.inputValue(),invalid);
        await input.press('Enter');
        const validation=queue.getByRole('alert').filter({hasText:/^Введите от 1 до 10 цифр номера \(знак № в начале допускается\)\.$/});
        await validation.waitFor();
        assert.equal(await input.getAttribute('aria-invalid'),'true');
        assert.equal(await input.getAttribute('aria-describedby'),await validation.getAttribute('id'));
        assert.ok(await queue.getByText('Применён номер: 821').isVisible());
        assert.ok(await queue.getByText('Учебное обращение 821 / 1').first().isVisible());
        assert.equal(seen.length,requestCount);
      }
      console.log('PASS support search retains applied number on invalid paste',role,width,height);
    }
    await input.fill('822');
    assert.equal(seen.length,requestCount);
    if(!baseline){assert.ok(await queue.getByText('Применён номер: 821').isVisible());assert.ok(await queue.getByText(/Новый номер ещё не применён/).isVisible());}
    assert.ok(await queue.getByText('Учебное обращение 821 / 1').first().isVisible());
    await p.screenshot({path:out+'/'+role+'-'+width+'-search.png'});
    await input.press('Enter');await queue.getByText('Учебное обращение 822 / 1').first().waitFor();
    const reset=queue.getByRole('button',{name:'Сбросить',exact:true});
    await reset.focus();await reset.press('Enter');await queue.getByText('Учебное обращение без фильтра / 1').first().waitFor();
    assert.equal(await input.inputValue(),'');assert.equal(await focus(input),!baseline);
    faults=2;
    await next.press('Enter');await retry.waitFor();assert.ok(await previous.isEnabled());
    await retry.focus();
    const retried=p.waitForResponse(r=>/\/support\/page\?/.test(r.url())&&r.status()===503);
    await retry.press('Enter');await retried;
    await p.waitForFunction(()=>document.activeElement?.tagName==='BUTTON'&&document.activeElement?.textContent?.startsWith('Повторить загрузку'));
    await retry.press('Enter');await loaded(2).waitFor();
    if(!baseline)await p.waitForFunction(()=>document.activeElement?.textContent?.includes('страница 2 из 3'));
    assert.deepEqual(seen.filter(x=>x.page===2).map(x=>x.code),[503,503,200]);
    await input.fill('822');await input.press('Enter');await queue.getByText('Учебное обращение 822 / 1').first().waitFor();
    if(!baseline){
      let release;pageReadGate=new Promise(resolve=>{release=resolve;});
      try{
        const requested=p.waitForRequest(r=>/\/support\/page\?/.test(r.url())&&new URL(r.url()).searchParams.get('page')==='2');
        await next.press('Enter');await requested;
        await input.focus();await input.fill('823');
        assert.ok(await focus(input));
      }finally{release();}
      await loaded(2).waitFor();
      // Let the result's effect settle before testing the focused element.
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.ok(await focus(input));assert.equal(await input.inputValue(),'823');
      assert.equal(seen.at(-1).q,'822');
      assert.ok(await queue.getByText('Применён номер: 822').isVisible());
      await input.fill('822');
      console.log('PASS delayed support page preserves draft focus',role,width,height);
    }else{await next.press('Enter');await loaded(2).waitFor();}
    await next.press('Enter');await loaded(3).waitFor();
    if(!baseline)await p.waitForFunction(()=>document.activeElement?.textContent?.includes('страница 3 из 3'));
    narrowed=true;
    await p.evaluate(()=>window.dispatchEvent(new Event('online')));
    const unavailable=queue.getByText(/Страница (3 )?больше недоступна/i).first();await unavailable.waitFor();
    if(!baseline){
      assert.equal(await previous.count(),0);
      assert.equal(await queue.getByText(/страница 3 из 1/i).count(),0);
      const recover=queue.getByRole('button',{name:'К первой доступной странице',exact:true});
      await p.screenshot({path:out+'/'+role+'-'+width+'-recovery.png'});
      await recover.press('Enter');await loaded(1).waitFor();
      assert.deepEqual(seen.at(-1),{page:1,q:'822',code:200});
    }else await p.screenshot({path:out+'/'+role+'-'+width+'-recovery.png'});
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+2));
    assert.deepEqual(jsErrors,[]);
    console.log('PASS',role,width,height,baseline?'before':'all five criteria');
  }finally{await c.close();}
}));}finally{await browser.close();}
