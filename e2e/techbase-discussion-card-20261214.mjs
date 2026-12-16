import assert from 'node:assert/strict';
import {chromium,devices} from 'playwright';
import {resolve,extname} from 'node:path';
// Real React bundle, synthetic catalog and comments. localhost enables Web Crypto;
// every request on this origin is intercepted, and external traffic is blocked.
const base='http://localhost:4179',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const route='/api/techbase/dtc-discussion',code='641:2',rev='a'.repeat(64);
const approved='Учебный одобренный комментарий специалиста.';
const msg='В учебном примере помогло повторное чтение отчёта после проверки подключения.';
const vehicle={kind:'truck',make:'Учебный КамАЗ',model:'Серия А',year:2022,variant:'Учебный ЭБУ А',generation:'Пилот',system:'Двигатель'};
const application={id:'link-a',vehicle_kind:'truck',vehicle_make:vehicle.make,vehicle_model:vehicle.model,
 generation:vehicle.generation,year_from:2020,year_to:2025,component_variant:vehicle.variant,system_name:vehicle.system};
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const records=(audience,scope)=>[
 ['ok','Точная карточка',{scope,canSubmit:audience==='master',canReport:audience==='driver'}],
 ['missing','Нет разрешения',undefined],
 ['stale','Другая редакция',{scope:{...scope,recordId:'stale',revision:'b'.repeat(64)},canSubmit:true}],
 ['foreign','Другая привязка',{scope:{...scope,recordId:'foreign',associationId:'link-b'},canSubmit:true}],
].map(([id,title,discussion])=>({id,revision:rev,code,protocol:'J1939',make:'Учебный КамАЗ',ecu:'Учебный блок',
 title_ru:title,title_en:'QA',detail_ru:'Учебное описание, не инструкция.',detail_en:null,source_url:'fixture-only',
 applicability:[application],discussion}));
try{for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]])for(const audience of ['driver','master']){
 const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const reads=[],submits=[],reports=[],unhandled=[],errors=[];
 const scope={audience,recordId:'ok',revision:rev,code,associationId:application.id,vehicle};
 try{
  await ctx.addInitScript(a=>{localStorage.setItem('traksos.token','fixture-'+a);localStorage.setItem('traksos.mode',a==='master'?'performer':'client');localStorage.setItem('traksos.cookie','1');},audience);
  await ctx.routeWebSocket('**/ws?*',()=>{});
  await ctx.route('**/*',async r=>{
   const q=r.request(),u=new URL(q.url()),a=u.pathname,j=json=>r.fulfill({json});
   if(u.origin!==base)return r.abort();
   if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return j({ticket:'fixture-only'});
   if(q.method()==='POST'&&a===route+'/read'){
    reads.push(q.postDataJSON());
    if(reads.length===1)return r.fulfill({status:503,json:{error:'fixture_only'}});
    return j({items:[{id:'123',body:approved}]});
   }
   if(q.method()==='POST'&&a===route+'/123/report'){
    reports.push(q.postDataJSON());
    if(reports.length===1)return r.fulfill({status:503,json:{error:'fixture_only'}});
    return j({receipt:'received'});
   }
   if(q.method()==='POST'&&a===route+'/submit'){
    submits.push(q.postDataJSON());
    if(submits.length===1)return r.fulfill({status:503,json:{error:'fixture_only'}});
    return j({receipt:'received'});
   }
   if(q.method()!=='GET'){unhandled.push(q.method()+' '+a);return r.abort();}
   if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:revision});
   if(a==='/api/me')return j(audience==='master'?
    {id:'qa-master',name:'Учебный мастер',roles:['master'],performer:{id:'qa-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved',specialties:['electric']}}:
    {id:'qa-owner',name:'Учебный водитель',roles:['client','owner']});
   if(a==='/api/techbase')return j({audiences:audience==='master'?['driver','master']:['driver'],documents:[]});
   if(a==='/api/techbase/dtc'){
    const rows=u.searchParams.get('code')===code?records(audience,scope):[];
    return j({page:1,pageSize:50,total:rows.length,unfilteredTotal:rows.length,groups:[],hasMore:false,records:rows});
   }
   if(a.startsWith('/api/'))return j([]);
   const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
   return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
  });
  const p=await ctx.newPage();p.on('pageerror',e=>errors.push(String(e)));p.setDefaultTimeout(7500);
  await p.goto(base+'/#/techbase/'+audience);
  await p.getByRole('button',{name:'Коды',exact:true}).click();
  const pane=p.getByRole('region',{name:'Коды неисправностей'});
  await pane.getByLabel('Формат поиска кода').selectOption('spn');
  await pane.getByLabel('SPN',{exact:true}).fill('641');await pane.getByLabel('FMI',{exact:true}).fill('2');
  const search=pane.getByRole('button',{name:'Найти расшифровку',exact:true});await search.click();
  const card=pane.getByRole('article').filter({hasText:'Точная карточка'});
  const section=card.locator('details').filter({has:p.locator('summary').filter({hasText:'Опыт мастеров'})}),summary=section.locator(':scope > summary');
  await summary.waitFor();assert.equal(await pane.locator('summary').filter({hasText:'Опыт мастеров'}).count(),1);
  assert.equal(await section.evaluate(e=>e.open),false);assert.deepEqual(reads,[]);
  await summary.press('Enter');
  const retry=section.getByRole('button',{name:'Повторить загрузку',exact:true});await retry.waitFor();await retry.press('Enter');
  await section.getByText(approved,{exact:true}).waitFor();assert.deepEqual(reads,[{scope},{scope}]);
  const input=section.getByRole('textbox',{name:'Что помогло в этом случае?'}),submit=section.getByRole('button',{name:'Отправить на проверку',exact:true});
  if(audience==='master'){
   assert.ok(await submit.isDisabled());await input.fill(msg);await submit.press('Enter');
   await section.getByText(/Не удалось подтвердить отправку/).waitFor();
   assert.equal(await input.inputValue(),msg);assert.equal(submits.length,1);
   await submit.press('Enter');await section.getByText(/Комментарий принят на проверку/).waitFor();
   assert.equal(await input.inputValue(),'');assert.equal(submits.length,2);
   assert.match(submits[0].requestId,/^[0-9a-f-]{36}$/);
   assert.deepEqual(submits,[{scope,body:msg,requestId:submits[0].requestId},{scope,body:msg,requestId:submits[0].requestId}]);
   assert.equal(await section.getByRole('listitem').count(),1);
   assert.equal(await section.getByText(msg,{exact:true}).count(),0);
  }else{assert.equal(await input.count(),0);assert.equal(await submit.count(),0);assert.deepEqual(submits,[]);}
  const report=section.getByText('Пожаловаться',{exact:true});
  if(audience==='driver'){
   await report.press('Enter');assert.deepEqual(reports,[]);
   const reason=section.getByRole('combobox',{name:'Причина жалобы',exact:true});
   const sendReport=section.getByRole('button',{name:'Отправить жалобу',exact:true});
   assert.ok(await sendReport.isDisabled());await reason.selectOption('unsafe');
   assert.deepEqual(reports,[]);await sendReport.press('Enter');
   await section.getByText(/Не удалось подтвердить жалобу/).waitFor();
   assert.equal(await reason.inputValue(),'unsafe');
   await sendReport.press('Enter');
   await section.getByText('Жалоба передана модератору.',{exact:true}).waitFor();
   assert.deepEqual(reports,[{scope,reason:'unsafe'},{scope,reason:'unsafe'}]);
   assert.equal(await sendReport.count(),0);
   assert.ok(await section.getByText(approved,{exact:true}).isVisible());
  }else{assert.equal(await report.count(),0);assert.deepEqual(reports,[]);}
  await pane.getByLabel('FMI',{exact:true}).fill('9');await search.click();
  await section.waitFor({state:'detached'});
  assert.equal(await pane.getByText(approved,{exact:true}).count(),0);
  assert.deepEqual(unhandled,[]);assert.deepEqual(errors,[]);
  console.log('PASS exact TechBase discussion, lazy read, scoped role and idempotent retry',audience,width,height);
 }finally{await ctx.close();}
}}finally{await browser.close();}
