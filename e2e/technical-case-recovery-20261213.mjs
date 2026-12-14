import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {mkdir} from 'node:fs/promises';
import {chromium,devices} from 'playwright';
const base='http://repair-case-audit.invalid', root=resolve(process.env.QA_WEB_DIST??'web/dist');
const rev=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const shots=process.env.QA_LOG;
if(shots)await mkdir(shots,{recursive:true});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml'};
const fn=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined;
const b=await chromium.launch({executablePath:fn});
const result=[];
const sizes=[[320,568],[390,844],[568,320],[1440,900]];
const long='REF2026'.repeat(37);
const endpoint='/api/tech/repair-cases';
const fixture=Array.from({length:30},(_,i)=>({id:String(i+200),make:'Scania',model:'R',production_year:2019,
 ecu:'EMS',code:'QA-2026',symptoms:'Учебный случай '+(i+1)+' · '+long+'\nВторая строка заметки остаётся отдельной.',
 checks_performed:'Первая строка проверки учебного случая.\nВторая строка проверки.',
 verified_fix:'Учебная запись без действий на автомобиле.',provenance_note:'Синтетическая заметка, не техническая рекомендация.',
 reviewed_at:'2026-12-12T10:27:00Z',created_at:'2026-12-12T07:27:00Z',author_id:'another-fixture'}));
async function exercise(role,width,height){
 const c=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
  reducedMotion:width===568?'reduce':'no-preference',timezoneId:width===320||width===1440?'Europe/Stockholm':'Europe/Moscow',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const p=await c.newPage(), writes=[], errors=[], reads=[];
 p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(String(e)));
 let fail=true, queryMode='normal';
 const name=role==='admin'?'Модерация технических кейсов':'Реальная практика ремонтов';
 try{
  await c.addInitScript(({role})=>{localStorage.setItem('traksos.token','qa-repair-cases');localStorage.setItem('traksos.mode',role==='admin'?'admin':'performer');localStorage.setItem('traksos.cookie','1');},{role});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный '+role,roles:[role],...(role==='master'?{performer:{id:'qa-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved'}}:{})}});
    if(a===endpoint||a==='/api/admin/tech/repair-cases'){
      const q0=u.searchParams.get('q')??'';reads.push([a,q0]);
      if(fail)return r.fulfill({status:503,json:{error:'fixture_unavailable',message:'Временный учебный сбой'}});
      if(queryMode==='denied')return r.fulfill({status:403,json:{error:'forbidden',message:'Учебный отказ доступа'}});
      if(queryMode==='malformed')return r.fulfill({json:{items:null}});
      return r.fulfill({json:{items:a.startsWith('/api/admin')?fixture.slice(0,2):q0==='нет совпадений'?[]:q0==='Scania R'?fixture.slice(0,1):fixture,requestIdentity:true,...(q0==='старый сервер'?{}:{hasMore:q0==='есть остаток'})}});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{
      try{return await r.fulfill({path:resolve('web/public','.'+a),contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:''});}
    }
  });
  const criteria=[];
  await p.goto(base+'/#/tech/'+(role==='master'?'cases':'review'));
  const heading=p.getByRole('heading',{name,exact:true});
  await heading.waitFor();
  const bn=role==='admin'?'Повторить загрузку очереди':'Повторить загрузку кейсов';
  const retry=p.getByRole('button',{name:bn,exact:true});
  await retry.waitFor();assert.equal(reads.length,1);criteria.push('503 не выглядит пустым списком');
  await retry.press('Enter');
  await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Повторить загрузку'));
  assert.ok(await retry.evaluate(e=>document.activeElement===e),'second failure must restore the retry');
  fail=false;
  await retry.press('Enter');
  const firstNote=p.getByText('Учебная запись без действий на автомобиле.',{exact:true}).first();
  let firstAction;
  if(role==='master'){
    const first=p.locator('details.card summary').filter({hasText:'Scania R'}).first();
    await first.waitFor();
    assert.equal(await p.locator('details.card').count(),30);
    firstAction=first;
  }else{
    await p.getByRole('heading',{name:/Scania R/}).first().waitFor();
    firstAction=p.getByRole('textbox',{name:'Основание проверки 200'});
    assert.equal(await p.getByRole('heading',{name:/Scania R/}).count(),2);
    assert.ok(await p.getByRole('button',{name:'Одобрить',exact:true}).first().isDisabled());criteria.push('одобрение без основания выключено');
  }
  const atRecovery=await p.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.textContent?.trim().slice(0,100),label:document.activeElement?.getAttribute('aria-label')}));
  assert.equal(atRecovery.tag,role==='admin'?'H3':'P','focus must land on the recovered content');
  await p.keyboard.press('Tab');
  const nextAfterRetry=await p.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.textContent?.trim().slice(0,75),label:document.activeElement?.getAttribute('aria-label')}));
  criteria.push('повтор загрузки возвращает список');
  if(role==='master'){
    await firstAction.press('Enter');
    await firstNote.waitFor();
    assert.ok(await firstAction.locator('..').evaluate(e=>e.open));
  }
  const fixtureText=p.getByText(/Учебный случай 1 · REF2026/).first();
  await fixtureText.waitFor();
  const dims=await fixtureText.evaluate(el=>{
    const r=el.getBoundingClientRect();const card=el.closest('.card').getBoundingClientRect();
    const range=document.createRange();range.selectNodeContents(el);
    const text=Array.from(range.getClientRects());return {
      viewport:innerWidth,screen:document.documentElement.clientWidth,bodyScroll:document.documentElement.scrollWidth,
      textWidth:r.width,cardWidth:card.width,cardRight:card.right,
      textRight:Math.max(...text.map(a=>a.right)),clipped:text.some(a=>a.right>card.right+1),font:parseFloat(getComputedStyle(el).fontSize),
      whitespace:getComputedStyle(el).whiteSpace,wrapping:getComputedStyle(el).overflowWrap};
  });
  const dateText=await p.getByText(role==='master'?/^Проверено:/ : /^Кейс №200 · поступил/).first().textContent();
  assert.equal(dims.clipped,false,'case text must stay inside its card');
  assert.equal(dims.whitespace,'pre-wrap');
  assert.ok(dims.bodyScroll<=dims.viewport+1,'text must not expand the document');
  assert.ok(dateText?.includes(role==='master'?'13:27:00 МСК':'10:27:00 МСК'),dateText);
  if(shots&&[390,1440].includes(width)){await fixtureText.scrollIntoViewIfNeeded();await p.screenshot({path:shots+'/'+role+'-'+width+'.png'});}
  if(role==='master'){
    const search=p.getByRole('textbox',{name:'Поиск кейса'}), submit=p.getByRole('button',{name:'Поиск',exact:true});
    const cap=p.getByText(/Есть ещё случаи|другие случаи могут не отображаться/);
    assert.equal(await cap.count(),0,'exactly 30 is not proof of truncation');
    await search.fill('есть остаток');await submit.click();await cap.waitFor();
    assert.match(await cap.textContent(),/Есть ещё случаи/);
    await search.fill('старый сервер');await submit.click();
    await p.getByText(/другие случаи могут не отображаться/).waitFor();
    criteria.push('точный предел и совместимость со старым сервером');
    await search.fill('Scania R');assert.ok(await p.getByText(/применить новый запрос/).isVisible());
    await submit.click();await p.getByText(/текущей выборке: 1/).waitFor();
    assert.equal(reads.at(-1)[1],'Scania R');criteria.push('применение составного запроса и один результат');
    const retained=p.getByText('Последняя подтверждённая выборка по этому запросу. Не удалось обновить.',{exact:true});
    const resultCards=p.locator('details.card');
    fail=true;
    await submit.click();await retained.waitFor();
    assert.equal(reads.at(-1)[1],'Scania R');
    assert.equal(await resultCards.count(),1,'only previous successful same-query result is retained');
    fail=false;queryMode='denied';
    await retry.click();await p.getByRole('alert').filter({hasText:'Учебный отказ доступа'}).waitFor();
    assert.equal(await resultCards.count(),0,'403 must clear the former result');
    assert.equal(await retained.count(),0);
    queryMode='normal';await retry.click();await p.getByText(/текущей выборке: 1/).waitFor();
    fail=true;
    await search.fill('другая машина');await submit.click();
    await p.getByRole('alert').filter({hasText:'Временный учебный сбой'}).waitFor();
    assert.equal(reads.at(-1)[1],'другая машина');
    assert.equal(await resultCards.count(),0,'5xx for a different query must not display the old result');
    assert.equal(await retained.count(),0);
    fail=false;
    criteria.push('QA24H-12-28: та же выборка только при 5xx, не при 403 и не для другого запроса');
    await search.fill('нет совпадений');await submit.click();await p.getByText(/Проверенных случаев по запросу пока нет/).waitFor();criteria.push('реально пустая выборка');
    queryMode='malformed';await search.fill('Scania');await submit.click();await p.getByRole('alert').filter({hasText:'Некорректный ответ каталога ремонтов'}).waitFor();criteria.push('ошибка формата не показана пустой выборкой');
    queryMode='normal';
    const trigger=p.getByRole('button',{name:'Добавить случай ремонта',exact:true});await trigger.press('Enter');
    const editor=p.getByText('Какой ремонт действительно помог?',{exact:true});await editor.waitFor();
    assert.ok(await editor.evaluate(e=>document.activeElement===e));
    await p.getByRole('button',{name:'Скрыть форму',exact:true}).press('Enter');
    assert.ok(await trigger.evaluate(e=>document.activeElement===e));criteria.push('фокус открытия и закрытия редактора');
    result.push({role,width,height,criteria,atRecovery,nextAfterRetry,dims,dateText});
  }else result.push({role,width,height,criteria,atRecovery,nextAfterRetry,dims,dateText});
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
 }catch(e){result.push({role,width,height,error:e.stack??String(e),reads,writes,errors});}
 finally{await c.close();}
}
try{for(const role of ['master','admin'])await Promise.all(sizes.map(x=>exercise(role,...x)));}
finally{await b.close();}
console.log(JSON.stringify(result,null,2));
assert.equal(result.filter(x=>!x.error).length,8);
