import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://case-moderator.invalid', rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const path='/api/mod/cases/qa-301',fixture={id:'qa-301',kind:'dispute',kindName:'Спор',number:73101,status:'open',priority:2,title:'Учебный спор по ремонту',text:'Контрольный текст только для тестирования.',createdAt:'2026-12-13T08:30:00Z',decisions:{explain:'Запросить пояснение',close:'Закрыть дело'},log:[],chat:[]};
const hold=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const done=[],shots=process.env.QA_SHOTS;if(shots)await fs.mkdir(shots,{recursive:true});
for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
await Promise.all(['moderator','admin'].map(async role=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);const sockets=[],reads=[],writes=[],errors=[];
 const metrics={role,width,height,reads,writes,errors};let mode='ok',held=null,entered=null;
 p.on('pageerror',e=>errors.push(String(e)));
 p.on('dialog',d=>d.accept());
 try{
  await c.addInitScript(role=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.token','case-fixture');},role);
  await c.routeWebSocket('**/ws?*',s=>sockets.push(s));
  await c.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
   const fail=()=>r.fulfill({status:503,json:{error:'Временная учебная ошибка'}});
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
   if(q.method()!=='GET'){writes.push(a);return r.abort();}
   if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
   if(a==='/api/me')return ok({id:'qa-'+role,name:'Учебный участник',roles:[role]});
   if(a===path){
    const current=mode;reads.push(current);
    if(current==='hold'){const gate=held;entered.go();await gate.p;}
    if(current==='failure')return fail();
    if(current==='badlog')return ok({...fixture,log:null});
    if(current==='baddecisions')return ok({...fixture,decisions:null});
    return ok(fixture);
   }
   if(a.startsWith('/api/'))return ok([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const title=p.getByRole('heading',{name:'Спор №73101',exact:true});
  const field=p.getByRole('textbox',{name:'Пояснение к решению',exact:true});
  const choice=p.getByRole('button',{name:'Закрыть дело',exact:true});
  const submit=p.getByRole('button',{name:'Подтвердить и сохранить решение',exact:true});
  const draft='Учебное пояснение к текущему делу';
  const shot=async label=>{if(shots&&[320,568,1440].includes(width))await p.screenshot({path:shots+'/'+role+'-'+width+'-'+label+'.png'});};
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,120),href:e?.getAttribute('href')};});
  const tick=async fn=>{for(let i=0;i<120&&!fn();i++)await p.waitForTimeout(20);};
  await p.goto(base+'/#/admin/case/qa-301');await title.waitFor();await tick(()=>sockets.length>0);await field.waitFor();
  assert.equal(sockets.length,1);assert.deepEqual(reads,['ok']);
  await field.fill(draft); await field.evaluate(e=>{e.focus();e.setSelectionRange(3,10);});
  const before=reads.length;
  mode='hold';held=hold();entered=hold();
  sockets.at(-1).send(JSON.stringify({type:'mod_case',caseId:'qa-other'}));await p.waitForTimeout(140);
  assert.equal(reads.length,before);
  assert.equal(await field.evaluate(e=>document.activeElement===e),true);
  sockets.at(-1).send(JSON.stringify({type:'mod_case',caseId:'qa-301'}));
  await Promise.race([entered.p,p.waitForTimeout(5500).then(()=>{throw Error('matching notification was not consumed');})]);
  assert.equal(reads.length,before+1);
  await p.getByText(/Сверяем дело/).waitFor();
  assert.equal(await field.evaluate(e=>document.activeElement===e&&!e.disabled),true);
  assert.deepEqual(await field.evaluate(e=>[e.selectionStart,e.selectionEnd]),[3,10]);
  assert.equal(await choice.isDisabled(),true);
  await p.keyboard.type('видимое');
  const updated=await field.inputValue();
  assert.notEqual(updated,draft);
  held.go();held=null;await p.getByText(/Сверяем дело/).waitFor({state:'hidden'});
  assert.equal(await field.inputValue(),updated);
  assert.equal(await field.evaluate(e=>document.activeElement===e),true);
  assert.ok(await p.getByText('Стороны увидят это пояснение после сохранения решения.',{exact:true}).isVisible());
  assert.equal(await field.evaluate(e=>e.labels.length),1);

  await choice.press('Enter');await submit.waitFor();
  const preview=p.getByRole('heading',{name:'Проверьте решение: Закрыть дело',exact:true});
  assert.equal(await preview.evaluate(e=>document.activeElement===e),true);
  await p.keyboard.press('Tab');
  await p.waitForFunction(()=>{const e=document.activeElement,r=e?.getBoundingClientRect();return e?.classList.contains('moderator-case-confirm')&&r&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));});

  const contrast=async()=>submit.evaluate(e=>{
    const css=getComputedStyle(e),rgb=(s)=>[...s.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    const l=(x)=>x.map(v=>v/255).map(v=>v<=.04045?v/12.92:((v+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
    const fg=l(rgb(css.color)[0]),bg=rgb(css.backgroundImage).map(l);
    return Math.min(...bg.map(n=>(Math.max(n,fg)+.05)/(Math.min(n,fg)+.05)));
  });
  assert.ok(await contrast()>=4.5);if(width>=900){await submit.hover();assert.ok(await contrast()>=4.5);}
  await shot('confirm');
  await p.getByRole('button',{name:'Вернуться к редактированию',exact:true}).press('Enter');await field.waitFor();
  assert.equal(await field.evaluate(e=>document.activeElement===e),true);
  assert.equal(await field.inputValue(),updated);
  const retry=p.getByRole('button',{name:'Повторить загрузку случая',exact:true});
  for(const broken of ['badlog','baddecisions']){
    mode=broken;await p.reload();await retry.waitFor();
    assert.equal(await submit.count(),0);
    assert.equal(await p.getByText('Не удалось открыть раздел',{exact:true}).count(),0);
    assert.ok(await p.getByText('Получены неполные данные дела. Повторите загрузку.',{exact:true}).isVisible());
    await shot(broken);
    mode='ok';await retry.press('Enter');await title.waitFor();
    assert.ok(await title.evaluate(e=>document.activeElement===e));
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS moderation detail',role,width,height);
  metrics.finished=true;
 }catch(e){metrics.error=String(e);metrics.body=(await p.locator('body').innerText()).slice(0,1800);}
 finally{held?.go();await c.close();}
 if(metrics.error)console.error(JSON.stringify(metrics));done.push(metrics);
}));
}
await browser.close();
assert.equal(done.filter(x=>x.finished).length,8);

