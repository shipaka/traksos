import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://techbase-material-recovery.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa1025-techbase';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const b=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const hitFocus=el=>el.evaluate(e=>{
 const r=e.getBoundingClientRect(),at=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
 return document.activeElement===e&&!!at&&e.contains(at)&&r.top>=0&&r.bottom<=innerHeight+1;
});
try{for(const audience of ['driver','master'])for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
 const role=audience==='master'?'master':'owner';
 const p=await b.newPage({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:width===568?'reduce':'no-preference',
  ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const context=p.context(),errors=[],writes=[];
 p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 const docs=[['Mitsubishi Fuso','Canter TF','Двигатель','Руководство по двигателю',null],['DAF','XF','Освещение','Руководство по освещению','Denso']].map(([vehicleMake,model,system,title,componentMake],i)=>({
   id:'test-'+i,title,kind:'truck',vehicleMake,models:[model],modelYearFrom:2018,modelYearTo:2022,
   componentMake,system,access:'open',applicability:'model',type:'wiring',source:'Учебный производитель',language:'RU',
   warning:'Не подтверждена применимость по VIN.',url:'https://example.invalid/reference',reviewedOn:'2026-12-01',audience}));
 let partial=false,reads=0;
 try{
 await context.addInitScript(({origin,role})=>{if(location.origin!==origin)return;
   localStorage.setItem('traksos.token','qa-material');localStorage.setItem('traksos.mode',role==='master'?'performer':'client');localStorage.setItem('traksos.cookie','1');
 },{origin:base,role});
 await context.routeWebSocket('**/ws?*',()=>{});
 await context.route('**/*',async r=>{
  const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
  if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
  if(q.method()!=='GET'){writes.push(a);return r.abort();}
  if(!a.startsWith('/api/')){
    const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
  }
  const ok=json=>r.fulfill({json});
  if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
  if(a==='/api/me')return ok({id:'qa-'+role,roles:role==='owner'?['client','owner']:[role],name:'Учебный пользователь',
   ...(role==='master'?{performer:{id:'qa-master',kind:'master',line_status:'online',online:true,approved:true,status:'active',verification:'approved',specialties:['electric']}}:{})});
  if(a==='/api/techbase'){reads++;return ok({audiences:[audience],documents:partial?[docs[0],{...docs[1],models:null}]:docs});}
  if(a==='/api/techbase/dtc'){
    const page=Number(u.searchParams.get('page')),group=u.searchParams.get('group');
    const groups=[{id:'engine-fixture',make:'Mitsubishi Fuso',ecu:'QA',system:'Двигатель',protocol:'OEM',count:2}];
    const hit=(id,system,vehicle_model)=>({id,vehicle_kind:'truck',vehicle_make:'Mitsubishi Fuso',vehicle_model,system_name:system,year_from:2018,year_to:2022,generation:'',component_variant:''});
    return ok({records:page===2?[]:[{id:'code-1',revision:'QA',title_ru:'Синтетическая расшифровка',make:'Mitsubishi Fuso',code:'QA-101',ecu:'QA',protocol:'OEM',source_url:'https://example.invalid/reference',
      applicability:[hit('match','Двигатель','Canter TF'),hit('other-system','Освещение','Canter TF'),hit('different','Двигатель','Другой кузов')]}],
      page,total:page===2?1:51,unfilteredTotal:51,groups,hasMore:page===1&&!group});
  }
  return ok(/legal|offers|vehicles|notifications|incoming/.test(a)?[]:{});
 });
 const load=()=>p.goto(base+'/#/techbase/'+audience);
 await load();
 const filters=p.getByRole('region',{name:'Поиск технических материалов'});
 const make=filters.getByLabel('Марка техники',{exact:true}), query=filters.getByLabel('Название, модель или система',{exact:true});
 const card=p.getByRole('heading',{name:docs[0].title,exact:true});
 await p.locator('summary.techbase-system-title').filter({hasText:'Двигатель'}).click();
 await card.waitFor();
 const brandOnCard=await p.getByText('Mitsubishi Fuso / Canter TF · Двигатель',{exact:true}).isVisible();
 await query.fill('Mitsubishi Fuso');
 await card.waitFor();
 const brandReturns=await card.isVisible();
 assert.equal(await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).count(),0);
 await query.fill('Canter TF');await card.waitFor();
 await query.fill('Denso');await p.getByRole('heading',{name:docs[1].title,exact:true}).waitFor();
 await query.fill('');await make.fill('Mitsubishi Fuso');await card.waitFor();
 await p.getByRole('button',{name:'Коды',exact:true}).click();
 const codes=p.getByRole('region',{name:'Коды неисправностей'});
 const box=codes.getByRole('checkbox',{name:'Поиск по модели техники'});
 if(!await box.isChecked())await box.check();
 await codes.getByLabel('Марка',{exact:true}).fill('Mitsubishi Fuso');
 await codes.getByLabel('Модель',{exact:true}).fill('Canter TF');
 await codes.getByRole('button',{name:'Показать коды модели',exact:true}).click();
 await codes.getByText('Страница 1',{exact:true}).waitFor();
 await codes.getByRole('button',{name:'Далее',exact:true}).press('Enter');
 await codes.getByText('Страница 2',{exact:true}).waitFor();
 await codes.getByText(/Эта страница больше недоступна/).waitFor();
 assert.equal(await codes.getByText(/Опубликованных расшифровок/).count(),0);
 await codes.getByRole('button',{name:'Вернуться на первую страницу'}).press('Enter');
 await codes.getByText('Страница 1',{exact:true}).waitFor();
 const heading=codes.getByRole('heading',{name:'Найдено: 51'});
 assert.ok(await heading.evaluate(x=>x===document.activeElement));
 const scope=codes.getByLabel('Система / электронный блок');await scope.selectOption('engine-fixture');
 await codes.getByRole('heading',{name:/Синтетическая расшифровка/}).waitFor();
 await codes.getByText('Применимость по источнику (3)',{exact:true}).click();
 const match=await codes.getByText(/Mitsubishi Fuso Canter TF · Двигатель/).innerText();
 const other=await codes.getByText(/Mitsubishi Fuso Canter TF · Освещение/).innerText();
 const different=await codes.getByText(/Другой кузов/).innerText();
 assert.match(match,/Совпадает с моделью и выбранной системой/);
 assert.match(other,/другая система/);
 assert.match(different,/Другая применимость/);
 assert.equal(brandOnCard,true);
 if(process.env.QA_REVIEW_CAPTURE==='1'&&[390,1440].includes(width)&&audience==='driver')await p.screenshot({path:'shots/codes-'+width+'.png',fullPage:true});
 const overflow=await p.evaluate(()=>document.documentElement.scrollWidth-innerWidth);
 assert.equal(overflow,0);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log(JSON.stringify({audience,width,height,brandOnCard,brandReturns,latePageRecovered:true,match,other,different,overflow}));
 }catch(e){console.error(audience,width,reads,errors,await p.locator('body').innerText());throw e;}finally{await context.close();}
}}finally{await b.close();}

await import('./techbase-dtc-keyboard-first-20261213.mjs');

await import('./techbase-dtc-page-keyboard-20261213.mjs');
