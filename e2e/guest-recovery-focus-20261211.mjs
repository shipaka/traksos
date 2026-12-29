// #432 QA24H-62-01–03 / QA24H-20-16. Synthetic guest GETs, no live writes.
import {chromium,devices} from 'playwright';
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
const base=process.env.SANDBOX_BROWSER_BASE_URL;
assert.match(base??'',/^http:\/\/127\.0\.0\.1:\d+$/);
assert.equal((await fetch(base+'/api/health').then(r=>r.json())).sandbox,true);
const before=process.env.QA_GUEST_RECOVERY_BASELINE==='true';
const out=process.env.QA_LOG??'/tmp/traksos-guest-recovery-proof';
await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const tile='<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>';
const point={id:'test-north',kind:'service',name:'Учебная СТО',lat:60,lng:93};
const broken={id:'bad',kind:'service',name:'Неполная запись',lat:null,lng:50};
const widths=[[320,568],[390,844],[568,320],[1440,900]];
const active=el=>el===document.activeElement;
const body=p=>p.evaluate(()=>document.activeElement===document.body);
const shot=(p,key)=>p.screenshot({path:out+'/'+key+'-'+p.viewportSize().width+'.png'});
const fixtureError={status:503,json:{error:'fixture'}};
const sampleEdition={audience:'privacy',version:'QA62',effective_at:'2026-12-10T10:00:00Z',body:'# Учебная политика QA62'};
async function run(width,height,label,fn){
 const mobile=width<900;
 const c=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile,userAgent:mobile?devices['Pixel 7'].userAgent:undefined,locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
 await c.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
 await c.route('**/*',r=>{
   const q=r.request(),u=new URL(q.url());
   return u.hostname==='tile.openstreetmap.org'?r.fulfill({body:tile,contentType:'image/svg+xml'}):u.origin===base&&q.method()==='GET'?r.continue():r.abort();
 });
 const p=await c.newPage();p.setDefaultTimeout(10000);
 try{await fn(p);console.log('PASS',label,width,height);}
 finally{await c.close();}
}
async function map(p){
  let step=0,requests=0;
  await p.route('**/api/public/partner-map',r=>{
    requests++;
    return step===1?r.fulfill(fixtureError):r.fulfill({json:{source:'verified_stationary_opt_in',points:step===0?[point,broken]:[point]}});
  });
  await p.goto(base+'/#/');
  await p.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
  const d=p.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
  const part=d.getByRole('button',{name:'Повторить загрузку точек',exact:true});
  await part.waitFor();assert.equal(await d.locator('.tr-network-marker').count(),1);
  const n=requests;step=1;await part.press('Enter');
  const retry=d.getByRole('button',{name:'Повторить загрузку',exact:true});
  await retry.waitFor();assert.equal(requests,n+1);
  assert.equal(await d.locator('.tr-network-marker').count(),0);
  if(before)assert.equal(await body(p),true);else assert.equal(await retry.evaluate(active),true);
  await shot(p,'map-error');
  step=2;await retry.press('Enter');
  await d.getByRole('button',{name:'Показать партнёров (1)',exact:true}).waitFor();
  assert.equal(await d.locator('.tr-network-marker').count(),1);
}
async function support(p,move){
  let n=0,armed=false,release;const hold=new Promise(r=>release=r);
  await p.route('**/api/legal',async r=>{
    if(!armed)return r.fulfill({json:{}});
    if(++n===1)return r.fulfill(fixtureError);
    await hold;return r.fulfill({json:{phone:'+70000000000',email:'fixture@example.invalid'}});
  });
  try{
    await p.goto(base+'/#/login');
    const d=p.getByRole('dialog',{name:'Вход по номеру телефона'});
    const open=d.getByText('Не удаётся войти?',{exact:true});
    await open.waitFor();await p.waitForTimeout(400);armed=true;await open.press('Enter');
    await d.getByRole('button',{name:'Повторить загрузку контактов',exact:true}).press('Enter');
    await d.getByText('Загружаем контакты…',{exact:true}).waitFor();
    const phone=d.locator('input[type=tel]').first();
    if(move){await phone.focus();assert.equal(await phone.evaluate(active),true);}
    if(move==='leave'){
      await phone.evaluate(el=>el.blur());
      assert.equal(await body(p),true,'fixture must leave the later focused editor');
    }
    release();
    const result=d.getByText('Контакты поддержки загружены.',{exact:true});
    await result.waitFor();assert.equal(n,2);
    if(move==='leave'&&!before){
      // A late response cannot revive an earlier focus intent just because
      // the newer control has also been deliberately left.
      await p.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
      assert.equal(await body(p),true,'late contact result revived an abandoned retry focus');
    }else{
      const target=move&&!before?phone:result;
      await p.waitForFunction(el=>el===document.activeElement,await target.elementHandle());
    }
    await shot(p,move==='leave'?'support-abandoned-focus':move?'support-keep-phone':'support-result');
  }finally{release();}
}
function checkWholeWord(el){
  const node=el.firstChild,word='персональных',start=node.textContent.toLowerCase().indexOf(word);
  if(start<0)throw Error('Unexpected title');
  const lines=new Set();
  for(let i=start;i<start+word.length;i++){
    const range=new Range();range.setStart(node,i);range.setEnd(node,i+1);
    lines.add(range.getBoundingClientRect().y.toFixed(1));
  }
  return lines.size;
}
async function legal(p,unpublished){
  let n=0,release;
  const hold=new Promise(resolve=>{release=resolve;});
  await p.route('**/api/offers/current/privacy',async r=>{
    const request=++n;if(request===2)await hold;
    return request<(unpublished?2:3)?r.fulfill(fixtureError):r.fulfill({json:unpublished?null:sampleEdition});
  });
  await p.goto(base+'/#/offer/privacy');
  const retry=p.getByRole('button',{name:'Попробовать снова',exact:true});
  await retry.waitFor();
  const heading=p.getByRole('heading',{name:'Обработка персональных данных',exact:true});
  assert.equal(await heading.evaluate(checkWholeWord),before&&p.viewportSize().width===320?2:1);
  await heading.evaluate(el=>el.scrollIntoView({block:'center'}));await shot(p,'document-error');
  await retry.press('Enter');
  try{await p.getByText('Загружаем документ…',{exact:true}).waitFor();}
  finally{release();}
  if(!unpublished){
    await retry.waitFor();assert.equal(n,2);
    if(before)await p.waitForFunction(()=>document.activeElement===document.body);
    else await p.waitForFunction(active,await retry.elementHandle());
    await retry.press('Enter');
    const edition=p.getByText(/Редакция QA62/);
    await edition.waitFor();assert.equal(n,3);
    assert.equal(before?await body(p):await edition.evaluate(active),true);
  }else{
    await p.getByText('Документ пока не опубликован',{exact:true}).waitFor();assert.equal(n,2);
    assert.equal(before?await body(p):await heading.evaluate(active),true);
    assert.equal(await heading.evaluate(checkWholeWord),before&&p.viewportSize().width===320?2:1);
    await shot(p,'document-unpublished');
  }
}
try{
 for(const [label,fn] of [['map',map],['support',p=>support(p,true)],['support-return',p=>support(p,false)],['support-abandoned-focus',p=>support(p,'leave')],['legal',p=>legal(p,false)],['legal-unpublished',p=>legal(p,true)]]){
   await Promise.all(widths.map(([w,h])=>run(w,h,label,fn)));
 }
}finally{await browser.close();}
