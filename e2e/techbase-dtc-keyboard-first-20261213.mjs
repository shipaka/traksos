import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';

const base='http://techbase-dtc-first-qa.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-tech-dtc-first';
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
async function run([width,height],audience){
 const role=audience==='master'?'master':'driver';
 const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await context.newPage();page.setDefaultTimeout(7500);
 const requested=[],writes=[],errors=[];
 let mode='hit';
 let release=null;
 try{
  page.on('pageerror',e=>errors.push(String(e)));
  await context.addInitScript(role=>{localStorage.setItem('traksos.token','qa-dtc-submit');localStorage.setItem('traksos.mode',role);localStorage.setItem('traksos.cookie','1');},role);
  await context.routeWebSocket('**/ws?*',()=>{});
  await context.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(!a.startsWith('/api/')){
      const file=resolve(root,a==='/'?'index.html':'.'+a);if(!file.startsWith(root+'/'))return r.abort();
      try{return await r.fulfill({path:file,contentType:mime[extname(file)]});}catch{return r.fulfill({status:404,body:''});}
    }
    const ok=json=>r.fulfill({json});
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
    if(a==='/api/me')return ok({id:'qa-'+role,roles:[role],name:'Учебный участник'});
    if(a==='/api/techbase')return ok({audiences:[audience],documents:[]});
    if(a==='/api/vehicles')return ok([{id:'qa-r450',brand:'Scania',model:'R450',year:2022}]);
    if(a==='/api/techbase/dtc'){
      const code=u.searchParams.get('code');requested.push(code);
      const outcome=mode;
      if(release)await release.promise;
      if(outcome==='offline')return r.fulfill({status:503,json:{error:'Учебный сбой'}});
      const records=outcome==='empty'?[]:[{id:'one',revision:'QA',code,title_ru:'Учебная ошибка',make:'Scania',ecu:'EMS',protocol:'OEM',source_url:'https://example.invalid/manual',applicability:[]}];
      return ok({records,groups:[],page:1,total:records.length,unfilteredTotal:records.length,hasMore:false});
    }
    return ok([]);
  });
  const button=n=>page.getByRole('button',{name:n,exact:true});
  const focusIs=loc=>loc.evaluate(el=>document.activeElement===el);
  const checkVisibleFocus=async loc=>{
    await loc.waitFor();
    const el=await loc.elementHandle();
    try{await page.waitForFunction(e=>{
      const r=e.getBoundingClientRect();
      return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
    },el,{timeout:3500});}finally{await el.dispose();}
  };
  const hold=()=>{
    let resolve;
    const promise=new Promise(r=>{resolve=r;});
    release={promise,end:()=>{release=null;resolve();}};
    return release.end;
  };
  await page.goto(base+'/#/techbase/'+audience);
  const materials=page.getByRole('region',{name:'Поиск технических материалов'});
  const matYear=materials.getByRole('textbox',{name:'Год выпуска'});
  await materials.getByRole('combobox',{name:'Марка техники',exact:true}).fill('Scania');
  const matModel=materials.getByRole('combobox',{name:'Модель',exact:true});
  await matModel.fill('R450');await matYear.fill('202');
  assert.equal(await matYear.getAttribute('aria-describedby'),'techbase-material-year-error');
  await matYear.fill('2022');await matModel.fill('XT');
  assert.equal(await matYear.inputValue(),'');
  await materials.getByRole('combobox',{name:'Марка техники',exact:true}).fill('');
  await button('Коды').click();
  const scopeFilter=page.getByRole('checkbox',{name:'Поиск по модели техники'});
  if(await scopeFilter.isChecked())await scopeFilter.uncheck();
  const region=page.getByRole('region',{name:'Коды неисправностей'});
  const code=region.getByRole('textbox',{name:'Код ошибки',exact:true});
  const search=button('Найти расшифровку');
  const status=region.locator('.techbase-code-announcement, [role=status][aria-atomic=true]').first();
  const heading=n=>region.getByRole('heading',{name:'Найдено: '+n,exact:true});

  await code.fill('P0087');
  const complete=hold();
  const requestedFirst=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/techbase/dtc');
  await search.press('Enter');await requestedFirst;
  await region.getByText('Ищем в ТехБазе…',{exact:true}).waitFor();
  assert.ok(await focusIs(search),'The pending keyboard search lost focus');
  assert.equal(await search.getAttribute('aria-disabled'),'true');
  await page.keyboard.press('Enter');
  complete();await checkVisibleFocus(heading(1));
  assert.deepEqual(requested,['P0087']);
  assert.match(await status.textContent(),/результатов: 1/);
  console.log('PASS first keyboard search and duplicate Enter',audience,width,height);

  mode='empty';await code.fill('P0099');await code.press('Enter');
  await checkVisibleFocus(heading(0));
  assert.match(await status.textContent(),/результатов: 0/);
  assert.ok(await region.getByText(/Опубликованных расшифровок для этого запроса пока нет/).isVisible());
  console.log('PASS text-field Enter and zero result',audience,width,height);

  mode='offline';await code.fill('P0111');await search.press('Enter');
  const retry=button('Повторить поиск');await checkVisibleFocus(retry);
  assert.deepEqual(requested.slice(-1),['P0111']);
  mode='hit';await retry.press('Enter');await checkVisibleFocus(heading(1));
  assert.deepEqual(requested.slice(-2),['P0111','P0111']);
  console.log('PASS first failure and same-criteria retry',audience,width,height);

  await code.fill('P0122');const letFinish=hold();
  await search.press('Enter');await region.getByText('Ищем в ТехБазе…',{exact:true}).waitFor();
  await code.focus();letFinish();await heading(1).waitFor();
  assert.ok(await focusIs(code),'Late results stole deliberately moved focus');
  await code.fill('P0133');await search.click();await heading(1).waitFor();
  assert.ok(!(await focusIs(heading(1))),'Pointer search stole focus');
  assert.match(await status.textContent(),/результатов: 1/);
  assert.deepEqual(requested,['P0087','P0099','P0111','P0111','P0122','P0133']);
  console.log('PASS no forced focus for pointer or user who moved away',audience,width,height);

  if(audience==='driver'){
    await button('Материалы').click();
    await materials.getByRole('combobox',{name:'Машина из моего гаража'}).selectOption('qa-r450');
    await button('Коды для выбранной техники').press('Enter');
    await region.getByText(/Выбрано из гаража: Scania R450 2022/).waitFor();
  }else{
    await scopeFilter.check();
    await region.getByRole('combobox',{name:'Марка',exact:true}).fill('Scania');
    await region.getByRole('combobox',{name:'Модель',exact:true}).fill('R450');
    await region.getByRole('textbox',{name:'Год выпуска'}).fill('2022');
  }
  const codeYear=region.getByRole('textbox',{name:'Год выпуска'});
  assert.equal(await codeYear.inputValue(),'2022');
  await region.getByRole('textbox',{name:/Поколение/}).fill('QA Generation');
  await region.getByRole('textbox',{name:/Вариант ЭБУ/}).fill('QA ECU');
  const reqBefore=requested.length;
  await region.getByRole('combobox',{name:'Модель',exact:true}).fill('XT');
  assert.equal(await codeYear.inputValue(),'');
  assert.equal(await region.getByRole('textbox',{name:/Поколение/}).inputValue(),'');
  assert.equal(await region.getByRole('textbox',{name:/Вариант ЭБУ/}).inputValue(),'');
  if(audience==='driver')await region.getByText(/Ручной поиск: выбранная машина из гаража больше не используется/).waitFor();
  else await region.getByText(/Год прежней модели снят/).waitFor();
  assert.equal(requested.length,reqBefore);
  const readsNewModel=page.waitForRequest(r=>new URL(r.url()).pathname==='/api/techbase/dtc');
  await search.press('Enter');
  const q=new URL((await readsNewModel).url()).searchParams;
  assert.equal(q.get('model'),'XT');assert.equal(q.get('year'),null);
  assert.equal(q.get('generation'),null);assert.equal(q.get('variant'),null);
  await checkVisibleFocus(heading(1));
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS model changes clear year and inherited vehicle context',audience,width,height);
 }finally{if(release)release.end();await context.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['driver','master'].map(a=>run(dims,a)));}
finally{await browser.close();}
