import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://profile-qa.invalid',rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-profile-save',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg'};
const hold=()=>{let go;return {p:new Promise(r=>go=r),go:()=>go()}};
const waitForHeldPatch=async gate=>{
 let timer;
 try{await Promise.race([gate.p,new Promise((_,reject)=>{timer=setTimeout(()=>reject(new Error('Profile PATCH did not reach the fixture')),7000);})]);}
 finally{clearTimeout(timer);}
};

try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['owner','driver'].map(async who=>{
 const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage();p.setDefaultTimeout(7500);
 let user,readMode,patchMode,gate,arrive;const writes=[],reads=[],unknown=[],errors=[];
 const initial=()=>({id:'qa-'+who,name:'Учебный профиль',company_name:'Учебная компания',company_inn:'1234567890',phone:'+79000000011',roles:who==='owner'?['client']:['client','driver'],owner_id:who==='driver'?'qa-fleet':null});
 p.on('pageerror',e=>errors.push(String(e)));
 try{
  await c.addInitScript(()=>{localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.token','fixture-profile-only');});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort(); const ok=json=>r.fulfill({json});
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return ok({ticket:'fixture-only'});
    if(q.method()==='PATCH'&&a==='/api/me'){
      const patch=q.postDataJSON();writes.push({patch,before:{...user}});
      if(patch.name!=null)user.name=patch.name;
      if(patch.companyName!=null)user.company_name=patch.companyName;
      if(patch.companyInn!=null)user.company_inn=patch.companyInn;
      if(patchMode==='hold'){arrive.go();await gate.p;}
      if(patchMode==='lost')return r.fulfill({status:503,json:{error:'Учебное подтверждение потеряно'}});
      return ok(user);
    }
    if(q.method()!=='GET'){unknown.push(a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:rev});
    if(a==='/api/me'){
      const was=readMode; reads.push(was);
      if(was==='fail'){readMode='ok';return r.fulfill({status:503,json:{error:'Учебный сбой чтения'}});}
      if(was==='incomplete'){readMode='ok';return ok({name:user.name});}
      return ok(user);
    }
    if(a.startsWith('/api/'))return ok([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{return r.fulfill({status:404});}
  });
  const title=p.locator('main.account-profile-page >h1');
  const name=p.getByRole('textbox',{name:'Имя',exact:true});
  const save=p.getByRole('button',{name:'Сохранить',exact:true});
  const verify=p.getByRole('button',{name:'Проверить данные на сервере',exact:true});
  const status=p.locator('main.account-profile-page form').first().getByRole('status');
  const focus=()=>p.evaluate(()=>{const e=document.activeElement;return {tag:e?.tagName,text:e===document.body?'BODY':e?.textContent?.trim().slice(0,100),label:e?.getAttribute('aria-label')};});
  const shot=label=>process.env.QA_SHOTS&&([320,1440].includes(width)&&who==='owner')?p.screenshot({path:process.env.QA_SHOTS+'/'+who+'-'+width+'-'+label+'.png'}):Promise.resolve();
  const open=async()=>{user=initial();readMode='ok';patchMode='ok';if(p.url()===base+'/#/profile')await p.reload();else await p.goto(base+'/#/profile');await title.waitFor({state:'attached'});await p.waitForFunction(()=>document.querySelector('main.account-profile-page input')?.value==='Учебный профиль');};
  await open();
  if(who==='driver')assert.equal(await p.getByRole('textbox',{name:'ИНН компании'}).count(),0);
  await name.fill('Имя уже обновлено');user.name='Имя уже обновлено';const prev=writes.length;
  await save.press('Enter');await p.getByText('Данные уже сохранены на сервере.',{exact:true}).waitFor();
  assert.equal(writes.length,prev);
  assert.equal((await focus()).text,'Данные уже сохранены на сервере.');
  await shot('already-saved');

  await open();
  await name.fill('Черновик без записи');readMode='fail';const before=writes.length;
  await save.press('Enter');await verify.waitFor();
  assert.equal(writes.length,before);
  assert.match(await status.innerText(),/Изменения не отправлены/);
  assert.equal((await focus()).text,'Проверить данные на сервере');
  await verify.press('Enter');await p.getByText('Статус проверен. Проверьте черновик перед сохранением.').waitFor();
  assert.equal(writes.length,before);
  assert.equal((await focus()).text,'Статус проверен. Проверьте черновик перед сохранением.');
  assert.equal(await name.inputValue(),'Черновик без записи');
  assert.equal(await save.isEnabled(),true);

  await open();
  await name.fill('Я жду подтверждения');patchMode='hold';gate=hold();arrive=hold();
  const click=save.press('Enter');await waitForHeldPatch(arrive);await click;
  if(who==='owner'){
    const inn=p.getByRole('textbox',{name:'ИНН компании'});
    assert.equal(await inn.isDisabled(),true);
    assert.equal(await name.isDisabled(),true);
    assert.equal(await inn.inputValue(),'1234567890');
    assert.equal(await save.isDisabled(),true);
    await shot('in-flight');
  }
  gate.go();await p.getByText('Сохранено',{exact:true}).waitFor();
  assert.equal((await focus()).text,'Сохранено');
  if(who==='owner')assert.equal(await p.getByRole('textbox',{name:'ИНН компании'}).isEnabled(),true);

  await open();const from=writes.length;
  await name.fill('Сохранено в учебной базе');patchMode='lost';
  await save.press('Enter');await verify.waitFor();
  assert.equal(writes.length-from,1);
  assert.equal((await focus()).text,'Проверить данные на сервере');
  assert.equal(await save.isDisabled(),true);
  await verify.press('Enter');await p.getByText('Данные уже сохранены на сервере.').waitFor();
  assert.equal(writes.length-from,1);
  assert.equal((await focus()).text,'Данные уже сохранены на сервере.');
  assert.equal(await save.isDisabled(),true);
  assert.equal(await name.inputValue(),'Сохранено в учебной базе');
  await shot('verified');

  await open();await name.fill('Имя не потерять');readMode='incomplete';const startReads=reads.length,old=writes.length;
  await save.press('Enter');
  await verify.waitFor();
  assert.equal(reads.length-startReads,1);
  assert.equal(writes.length,old);
  assert.match(await status.innerText(),/Изменения не отправлены/);
  assert.equal(await name.inputValue(),'Имя не потерять');
  assert.equal(await save.isDisabled(),true);

  await open();await name.fill('Мой черновик');user.name='Правка другой сессии';
  const w0=writes.length;await save.press('Enter');
  await p.getByText(/Данные изменились в другом сеансе/).waitFor();
  assert.equal(writes.length,w0);
  assert.equal(await name.inputValue(),'Мой черновик');
  assert.match(await status.innerText(),/Правка другой сессии/);
  // An unrelated fresh server field must be shown, but never sent.
  await open();await name.fill('Только новое имя');user.company_name='Другая компания';
  const w1=writes.length;await save.press('Enter');await p.getByText('Сохранено',{exact:true}).waitFor();
  assert.equal(writes.length-w1,1);
  assert.deepEqual(writes.at(-1).patch,{name:'Только новое имя'});
  if(who==='owner')assert.equal(await p.getByRole('textbox',{name:/Компания ·/}).inputValue(),'Другая компания');
  // If the user moved focus during a slow save, do not steal it on completion.
  await open();await name.fill('Сохранение в фоне');patchMode='hold';gate=hold();arrive=hold();
  const slow=save.press('Enter');await waitForHeldPatch(arrive);await slow;
  const keep=p.getByRole('button',{name:'Сменить пароль',exact:true});await keep.focus();
  gate.go();await p.getByText('Сохранено',{exact:true}).waitFor();
  assert.equal(await keep.evaluate(e=>document.activeElement===e),true);
  assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  assert.deepEqual(unknown,[]);assert.deepEqual(errors,[]);
  console.log('PASS profile receipt, no-op, focus, paused INN and conflict',who,width,height);
 }catch(e){console.error(who,width,await p.evaluate(()=>({hash:location.hash,text:document.body.innerText.slice(0,1200)})),errors,reads);throw e;}finally{gate?.go();await c.close();}
}));}finally{await browser.close();}
