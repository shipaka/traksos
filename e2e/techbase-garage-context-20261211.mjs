// Browser acceptance of URL context against a disposable local sandbox.
import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {issueSandboxTicket} from '../server/src/services/sandboxTickets.ts';
import {mkdir} from 'node:fs/promises';

const base=process.env.BASE_URL,out=process.env.QA_LOG??'/tmp/techbase-garage-context';
assert.match(base,/^http:\/\/127\.0\.0\.1:\d+$/);assert.equal(process.env.SANDBOX_INSTANCE,'true');
await mkdir(out,{recursive:true});
const r=await fetch(base+'/api/sandbox/exchange',{method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({ticket:issueSandboxTicket('owner',process.env.SANDBOX_SHARED_SECRET)})});
assert.equal(r.status,200);const {token}=await r.json();
const headers={authorization:'Bearer '+token,'content-type':'application/json'};
for(const audience of ['client','privacy']){
  const offer=await fetch(base+'/api/offers/current/'+audience,{headers}).then(x=>x.json());
  if(offer?.id)assert.ok((await fetch(base+'/api/offers/'+offer.id+'/accept',{method:'POST',headers,body:'{}'})).ok);
}
const target='6328302d-e7a1-4d85-8fa0-0aaac2c92a04', other='6328302d-e7a1-4d85-8fa0-0aaac2c92a05';
const b=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{await Promise.all([[320,568],[390,844],[568,320],[1440,900]].map(async ([width,height])=>{
  const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
    ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
    const p=await c.newPage();p.setDefaultTimeout(9000);const errors=[];p.on('pageerror',e=>errors.push(e.message));
    await c.addInitScript(t=>localStorage.setItem('traksos.token',t),token);
    let n=0;
    await c.route('**/*',async route=>{
      const u=new URL(route.request().url());
      if(u.origin!==base||route.request().method()!=='GET')return route.abort();
      if(u.pathname!=='/api/vehicles')return route.continue();
      n++;
      if(n===1){await new Promise(resolve=>setTimeout(resolve,900));return route.fulfill({status:503,json:{error:'fixture'}});}
      if(n===2)return route.fulfill({json:[{id:other,brand:'DAF',model:'XF',year:2020,plate:'Тест'}]});
      return route.fulfill({json:[{id:target,brand:'Scania',model:'R450',year:2021,plate:'Тест'}]});
    });
    await p.goto(base+'/#/techbase/driver/'+target);
    const scope=p.getByRole('region',{name:'Контекст машины из гаража'});
    const garage=p.locator('#techbase-garage-context');
    await scope.getByRole('status').filter({hasText:'Проверяем машину по гаражу'}).waitFor();
    await scope.getByRole('alert').filter({hasText:'Не удалось проверить машину из гаража'}).waitFor();
    await p.getByRole('button',{name:'Коды',exact:true}).press('Enter');
    assert.ok(await scope.isVisible(),'error must also apply to the codes tab');
    await scope.getByRole('button',{name:'Повторить загрузку гаража'}).press('Enter');
    await scope.getByRole('status').filter({hasText:'нет машины по этой ссылке'}).waitFor();
    assert.equal(await p.getByText(/Выбрано из гаража:/).count(),0,'must not select neighboring DAF');
    await p.screenshot({path:`${out}/unverified-${width}.png`});
    await p.getByRole('button',{name:'Материалы',exact:true}).press('Enter');
    assert.equal(await garage.inputValue(),target);
    await scope.getByRole('button',{name:'Повторить загрузку гаража'}).press('Enter');
    await scope.waitFor({state:'hidden'});
    const confirmed=p.getByText(/Выбрано из гаража: Scania R450 2021/);
    await confirmed.waitFor();
    assert.equal(await garage.inputValue(),target);
    await p.getByRole('button',{name:'Коды для выбранной техники'}).press('Enter');
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Поиск кодов для техники');
    await p.getByRole('button',{name:'Материалы',exact:true}).press('Enter');
    await confirmed.waitFor();
    assert.equal(await p.locator('#techbase-model-context').inputValue(),'Scania');
    await p.screenshot({path:`${out}/verified-${width}.png`});
    // Force a fresh link to another synthetic vehicle, then clear its scope manually.
    await p.goto(base+'/#/techbase/driver/'+other);
    await scope.getByRole('status').filter({hasText:'нет машины по этой ссылке'}).waitFor();
    await scope.getByRole('button',{name:'Продолжить ручной поиск'}).press('Enter');
    await scope.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.id==='techbase-model-context');
    assert.equal(await p.locator('#techbase-model-context').inputValue(),'');
    assert.equal(await garage.inputValue(),'');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
    assert.deepEqual(errors,[]);
    console.log('PASS TechBase garage',width,height,'checking / 503 / missing / verified / manual');
  }finally{await c.close();}
}));}finally{await b.close();}
