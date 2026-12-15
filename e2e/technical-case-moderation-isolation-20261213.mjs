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
 let fail=true, queryMode='normal', committed=new Set(), restore=new Set(), reviewActions=[];
 const name=role==='admin'?'Модерация технических кейсов':'Реальная практика ремонтов';
 try{
  await c.addInitScript(({role})=>{localStorage.setItem('traksos.token','qa-repair-cases');localStorage.setItem('traksos.mode',role==='admin'?'admin':'performer');localStorage.setItem('traksos.cookie','1');},{role});
  await c.routeWebSocket('**/ws?*',()=>{});
  await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    const action=a.match(/^\/api\/admin\/tech\/repair-cases\/(20[012])\/review$/);
    if(q.method()==='POST'&&action){
      const id=action[1];writes.push(a);reviewActions.push(id);committed.add(id);
      if(id==='202')return r.fulfill({json:{id,review_state:'approved'}});
      return r.fulfill({status:503,json:{error:'Учебный потерянный ответ'}});
    }
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
    if(a==='/api/me')return r.fulfill({json:{id:'qa-'+role,name:'Учебный '+role,roles:[role],...(role==='master'?{performer:{id:'qa-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved'}}:{})}});
    if(a===endpoint||a==='/api/admin/tech/repair-cases'){
      const q0=u.searchParams.get('q')??'';reads.push([a,q0]);
      if(fail)return r.fulfill({status:503,json:{error:'Временный учебный сбой'}});
      if(queryMode==='malformed')return r.fulfill({json:{items:null}});
      return r.fulfill({json:{items:a.startsWith('/api/admin')?fixture.slice(0,3).filter(x=>!committed.has(x.id)||restore.has(x.id)):q0==='нет совпадений'?[]:q0==='Scania R'?fixture.slice(0,1):fixture,requestIdentity:true,...(q0==='старый сервер'?{}:{hasMore:q0==='есть остаток'})}});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{
      try{return await r.fulfill({path:resolve('web/public','.'+a),contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:''});}
    }
  });

  await p.goto(base+'/#/tech/'+(role==='master'?'cases':'review'));
  await p.getByRole('heading',{name,exact:true}).waitFor(); await p.getByRole('button',{name:role==='master'?'Повторить загрузку кейсов':'Повторить загрузку очереди',exact:true}).waitFor();
  fail=false;
  await p.getByRole('button',{name:/Повторить загрузку/}).press('Enter');
  const out={role,width,height,writes,reads,errors};
  const act=()=>p.evaluate(()=>({tag:document.activeElement?.tagName,text:document.activeElement?.innerText?.slice(0,125)}));
  const shot=async label=>{if([320,568,1440].includes(width))await p.screenshot({path:shots+'/'+role+'-'+width+'-'+label+'.png'});};
  const colors=btn=>btn.evaluate(e=>{let s=getComputedStyle(e),q=e.getBoundingClientRect();return {background:s.backgroundImage,color:s.color,font:s.fontSize,weight:s.fontWeight,rect:{w:q.width,h:q.height},width:document.documentElement.scrollWidth};});
  function luma(rgb){return rgb.map(x=>x/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);}
  function contrast(style){
    const parse=s=>[...s.matchAll(/rgb\((\d+), (\d+), (\d+)\)/g)].map(m=>m.slice(1).map(Number));
    const fg=luma(parse(style.color)[0]),bg=parse(style.background).map(luma);
    assert.ok(bg.length>=2);
    return Math.min(...bg.map(n=>(Math.max(n,fg)+.05)/(Math.min(n,fg)+.05)));
  }
  const data=role==='master'?p.locator('details.card summary').first():p.getByRole('textbox',{name:'Основание проверки 200'});
  await data.waitFor();
  if(role==='master'){
    const search=p.getByRole('textbox',{name:'Поиск кейса'}), submit=p.getByRole('button',{name:'Поиск',exact:true});
    out.searchStyle=await colors(submit);assert.ok(contrast(out.searchStyle)>=4.5);await submit.hover();assert.ok(contrast(await colors(submit))>=4.5); await submit.scrollIntoViewIfNeeded();await shot('catalog');
    await search.fill('Scania R');
    let reply=p.waitForResponse(r=>new URL(r.url()).pathname===endpoint);
    await submit.press('Enter');await reply;
    await p.getByText(/текущей выборке: 1/).waitFor();
    out.searchSuccessFocus=await act();
    await data.press('Enter');
    await p.getByText('Учебная запись без действий на автомобиле.',{exact:true}).first().waitFor();
    await shot('case');
    const trigger=p.getByRole('button',{name:'Добавить случай ремонта',exact:true});await trigger.press('Enter');
    const editor=p.locator('#repair-case-editor');await editor.waitFor();
    await p.getByRole('textbox',{name:'Марка',exact:true}).fill('Scania');
    // Simulate human paste or caret edit in an optional year field.
    const year=p.getByRole('textbox',{name:'Год',exact:true});
    await year.fill('20AB');
    out.mixedYear=await year.inputValue();
    await year.fill('2019');
    const labels=await editor.locator('input,textarea').evaluateAll(els=>els.map(e=>({label:e.labels?.[0]?.innerText.trim(),visibleLabels:e.labels?.length,value:e.value})));
    assert.equal(labels.length,9);assert.ok(labels.every(x=>x.visibleLabels===1&&x.label));
    assert.equal(labels[0].label,'Марка');assert.equal(labels[0].value,'Scania');
    assert.equal(labels[2].label,'Год');assert.equal(labels[2].value,'2019');
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    out.labels=labels;
    await editor.scrollIntoViewIfNeeded();await shot('editor');
    const close=p.getByRole('button',{name:'Скрыть форму',exact:true});await close.press('Enter');await trigger.press('Enter');out.hideRetainsDraft=await p.getByRole('textbox',{name:'Марка',exact:true}).inputValue();assert.equal(out.hideRetainsDraft,'Scania');assert.deepEqual(writes,[]);
  }else{
    const row=id=>p.locator('section.card').filter({has:p.getByText('Кейс №'+id,{exact:false})});
    const note=id=>p.getByRole('textbox',{name:'Основание проверки '+id,exact:true});
    const approve=id=>row(id).getByRole('button',{name:'Одобрить',exact:true});
    const reject=id=>row(id).getByRole('button',{name:'Отклонить',exact:true});
    const verify=id=>p.getByRole('button',{name:'Сверить очередь повторно · кейс №'+id,exact:true});
    const focused=async loc=>assert.ok(await loc.evaluate(e=>document.activeElement===e));
    for(const id of ['200','201','202'])await note(id).fill('Проверено в изолированном тесте '+id);
    out.approveStyle=await colors(approve('200'));assert.ok(contrast(out.approveStyle)>=4.5);
    await approve('200').hover();assert.ok(contrast(await colors(approve('200')))>=4.5);
    await approve('200').scrollIntoViewIfNeeded();await shot('approve');
    await approve('200').press('Enter');
    await verify('200').waitFor();
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Сверить очередь повторно · кейс №200');
    await focused(verify('200'));
    assert.equal(await note('201').inputValue(),'Проверено в изолированном тесте 201');
    assert.equal(await approve('201').isEnabled(),true);
    assert.equal(await reject('201').isEnabled(),true);
    await shot('reconcile');
    await verify('200').press('Enter');
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Сверить очередь повторно · кейс №200'&&!document.activeElement.disabled);
    assert.deepEqual(reviewActions,['200']);
    // Another independent decision can also lose its response; neither pending
    // case displaces the other, and a third case can complete normally.
    await approve('201').press('Enter');
    await p.waitForFunction(()=>document.activeElement?.getAttribute('aria-label')==='Сверить очередь повторно · кейс №201');
    await verify('200').waitFor();
    await approve('202').press('Enter');
    await p.getByText('Кейс одобрен после проверки.',{exact:true}).waitFor();
    assert.deepEqual(reviewActions,['200','201','202']);
    await verify('201').waitFor();await verify('200').waitFor();
    // Successful approval also refreshes the queue. The status toast appears
    // before that request completes; a key press on the disabled button is lost.
    await p.getByText('Кейсов на проверке нет',{exact:true}).waitFor();
    await p.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>
      b.getAttribute('aria-label')==='Сверить очередь повторно · кейс №200'&&!b.disabled));
    restore.add('200');
    await verify('200').press('Enter');
    const confirmed=p.getByText(/Кейс №200 ещё ожидает проверки/);
    await confirmed.waitFor();await focused(confirmed);
    assert.equal(await verify('200').count(),0);
    assert.equal(await verify('201').isEnabled(),true);
    assert.equal(await approve('200').isEnabled(),true);
    assert.deepEqual(reviewActions,['200','201','202']);
    out.reviewActions=reviewActions;
  }
  assert.deepEqual(errors,[]);
  result.push(out);
 }catch(e){result.push({role,width,height,error:e.stack??String(e),reads,writes,errors,body:(await p.locator('body').innerText()).slice(0,1500)});}
 finally{await c.close();}
}
try{for(const dims of sizes)await Promise.all(['master','admin'].map(role=>exercise(role,...dims)));}
finally{await b.close();}
console.log(JSON.stringify(result,null,2));
assert.equal(result.filter(x=>!x.error).length,8);
