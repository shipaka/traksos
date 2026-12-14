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
 const requested=[],writes=[],errors=[],scopedReads=[];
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
      const code=u.searchParams.get('code'),pageNum=Number(u.searchParams.get('page'));
      const group=u.searchParams.get('group')||'',outcome=mode;
      requested.push([code,pageNum,group]);
      if(outcome.startsWith('scoped')){
        scopedReads.push([code,pageNum,group,u.searchParams.get('make'),u.searchParams.get('model'),u.searchParams.get('year')]);
        const rel=(id,vehicle_make,vehicle_model,system_name)=>({id,vehicle_kind:'truck',vehicle_make,vehicle_model,system_name,generation:'',component_variant:'',year_from:2020,year_to:2023});
        const applicability=[rel('same','Scania','R450','Двигатель'),rel('other-system','Scania','R450','Трансмиссия'),rel('other-vehicle','Volvo','FH','Двигатель')];
        const rec={id:'exact-qa',revision:'QA',code,title_ru:'Проверка применимости',make:'Scania',ecu:'EMS',protocol:'OEM',source_url:'https://example.invalid/manual',applicability};
        const total=outcome==='scoped-shrunk'?1:51;
        const records=pageNum===2&&total===1?[]:[rec];
        return ok({records,groups:[{id:'engine',system:'Двигатель',make:'Scania',ecu:'EMS',protocol:'OEM',variant:null,count:total}],page:pageNum,total,unfilteredTotal:total,hasMore:pageNum===1&&total===51});
      }
      if(release)await release.promise;
      if(outcome==='offline')return r.fulfill({status:503,json:{error:'Учебный сбой'}});
      const total=outcome==='zero-late'&&pageNum===2?0:outcome==='shrunk'?50:54;
      const n=Math.max(0,Math.min(50,total-(pageNum-1)*50));
      const records=Array.from({length:n},(_,i)=>({id:pageNum+'-'+i,revision:'QA',code,title_ru:'Учебная ошибка после проверки — '+(pageNum*100+i),make:'Scania',ecu:'EMS',protocol:'OEM',source_url:'https://example.invalid/manual',applicability:[]}));
      return ok({records,groups:[{id:'one',system:'Топливная аппаратура, подача и нормы контроля',make:'Scania',ecu:'EMS',protocol:'OEM',variant:null,count:total}],page:pageNum,total,unfilteredTotal:total,hasMore:pageNum*50<total});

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

  const nav=region.getByRole('navigation',{name:'Страницы кодов неисправностей'});
  const next=nav.getByRole('button',{name:'Далее',exact:true});
  const back=nav.getByRole('button',{name:'Назад',exact:true});
  const toQuery=nav.getByRole('button',{name:'К условиям поиска',exact:true});
  const shots=process.env.QA_SHOTS;
  const capture=tag=>shots?page.screenshot({path:shots+'/'+audience+'-'+width+'-'+tag+'.png'}):Promise.resolve();
  await code.fill('P0087');
  await search.press('Enter');await checkVisibleFocus(heading(54));

  const release2=hold();
  const req=page.waitForRequest(r=>new URL(r.url()).searchParams.get('page')==='2');
  await next.press('Enter');await req;
  await nav.getByText('Загружаем страницу 2…',{exact:true}).waitFor();
  await checkVisibleFocus(next);
  assert.equal(await next.getAttribute('aria-disabled'),'true');
  assert.equal(await region.getByRole('article').count(),0,'Old data must not look current');
  await page.keyboard.press('Enter');
  assert.deepEqual(requested,[['P0087',1,''],['P0087',2,'']]);
  await page.keyboard.press('Tab');await checkVisibleFocus(toQuery);
  await capture('loading-no-footer');
  await page.keyboard.press('Enter');await checkVisibleFocus(code);
  release2();await region.getByText('Страница 2',{exact:true}).waitFor();
  assert.ok(await focusIs(code),'Late results stole deliberately moved focus');
  console.log('PASS stable paging, no duplicate read, in-section Tab and Back to criteria',audience,width,height);

  mode='offline';
  const fail=hold();
  await back.press('Enter');await nav.getByText('Загружаем страницу 1…',{exact:true}).waitFor();
  await checkVisibleFocus(back);fail();
  const retry=button('Повторить поиск');await checkVisibleFocus(retry);
  assert.deepEqual(requested.at(-1),['P0087',1,'']);
  mode='hit';
  await retry.press('Enter');await checkVisibleFocus(heading(54));
  assert.deepEqual(requested.slice(-2),[['P0087',1,''],['P0087',1,'']]);
  console.log('PASS failure handoff and same-page retry',audience,width,height);

  await next.press('Enter');await region.getByText('Страница 2',{exact:true}).waitFor();
  await checkVisibleFocus(heading(54));
  await back.press('Enter');await region.getByText('Страница 1',{exact:true}).waitFor();
  await checkVisibleFocus(heading(54));
  mode='shrunk';
  await next.press('Enter');await checkVisibleFocus(heading(50));
  await region.getByText(/Эта страница больше недоступна/).waitFor();
  await button('Вернуться на первую страницу').press('Enter');
  await region.getByText('Страница 1',{exact:true}).waitFor();
  assert.deepEqual(requested.slice(-2),[['P0087',2,''],['P0087',1,'']]);
  mode='hit';
  await search.press('Enter');await checkVisibleFocus(heading(54));
  mode='zero-late';
  await next.press('Enter');await checkVisibleFocus(heading(0));
   await region.getByText(/Опубликованных расшифровок для этого запроса пока нет/).waitFor();
   assert.equal(await button('Вернуться на первую страницу').count(),0);
   assert.match(await status.textContent(),/результатов: 0/);
  assert.deepEqual(requested.at(-1),['P0087',2,'']);
  console.log('PASS late zero accurately distinguished',audience,width,height);

  mode='scoped';
  await scopeFilter.check();
  await region.locator('input[list="techbase-code-makes"]').fill('Scania');
  await region.locator('input[list="techbase-code-models"]').fill('R450');
  await region.getByLabel('Год выпуска',{exact:true}).fill('2022');
  await search.press('Enter');await heading(51).waitFor();
  const groupSelect=region.getByLabel('Система / электронный блок');
  await groupSelect.selectOption('engine');
  const source=region.locator('article summary').filter({hasText:'Применимость по источнику'});
  await source.press('Enter');
  for(const label of [
    'Совпадает с моделью и выбранной системой: Scania R450 · Двигатель',
    'Совпадает с моделью; другая система: Scania R450 · Трансмиссия',
    'Другая применимость: Volvo FH · Двигатель',
  ])await region.getByText(label,{exact:false}).waitFor();
  assert.equal(await region.getByText(/Совпадает с моделью и выбранной системой: (Volvo|Scania R450 · Трансмиссия)/).count(),0);
  assert.deepEqual(scopedReads.at(-1),['P0087',1,'engine','Scania','R450','2022']);
  mode='scoped-shrunk';
  await next.press('Enter');await region.getByText(/Эта страница больше недоступна/).waitFor();
  assert.equal(await region.getByText(/Опубликованных расшифровок.*пока нет/).count(),0);
  await button('Вернуться на первую страницу').press('Enter');
  await region.getByRole('heading',{name:/P0087 — Проверка применимости/}).waitFor();
  assert.deepEqual(scopedReads.slice(-2),[[2],[1]].map(([n])=>['P0087',n,'engine','Scania','R450','2022']));
  assert.equal(await groupSelect.inputValue(),'engine');
  assert.equal(await code.inputValue(),'P0087');
  console.log('PASS #1065 exact model/system applicability and first-page recovery with scope',audience,width,height);
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS successful paging and existing unavailable-page recovery',audience,width,height);

 }finally{if(release)release.end();await context.close();}
}
try{for(const dims of [[320,568],[390,844],[568,320],[1440,900]])await Promise.all(['driver','master'].map(a=>run(dims,a)));}
finally{await browser.close();}
