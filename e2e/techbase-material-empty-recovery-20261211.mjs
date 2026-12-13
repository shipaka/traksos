import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://techbase-material-recovery.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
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
 const docs=[['Scania','R450','Двигатель','Схема питания двигателя'],['DAF','XF','Освещение','Руководство по освещению']].map(([vehicleMake,model,system,title],i)=>({
   id:'test-'+i,title,kind:'truck',vehicleMake,models:[model],modelYearFrom:2018,modelYearTo:2022,
   componentMake:null,system,access:'open',applicability:'model',type:'wiring',source:'Учебный производитель',language:'RU',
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
  return ok(/legal|offers|vehicles|notifications|incoming/.test(a)?[]:{});
 });
 const load=()=>p.goto(base+'/#/techbase/'+audience);
 await load();
 const filters=p.getByRole('region',{name:'Поиск технических материалов'});
 const make=filters.getByLabel('Марка техники',{exact:true}),system=filters.locator('label').filter({has:p.getByText('Система',{exact:true})}).locator('select');
 const query=filters.getByLabel('Название, модель или система',{exact:true}),status=p.locator('#techbase-material-recovery');
 const pill=p.locator('.techbase-page .between .pill').filter({hasText:/найдено/});
 const empty=p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false});
 const reset=p.getByRole('button',{name:'Сбросить все фильтры',exact:true});
 await pill.filter({hasText:'2 найдено'}).waitFor();
 await make.fill('Отсутствующая марка');await empty.waitFor();await reset.press('Enter');
 await status.filter({hasText:'Найдено материалов: 2.'}).waitFor();
 assert.equal(await make.inputValue(),'');assert.ok(await hitFocus(make));
 await make.fill('Отсутствующая марка');await empty.waitFor();
 await reset.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
 if(width<900)await reset.tap();else await reset.click();
 await status.filter({hasText:'Фильтры сброшены'}).waitFor();assert.ok(await hitFocus(status));
 await system.selectOption('Освещение');await query.fill(docs[0].title);
 await empty.waitFor();
 await p.getByRole('button',{name:'Снять фильтр системы',exact:true}).press('Enter');
 await status.filter({hasText:'Фильтр системы снят.'}).waitFor();
 assert.equal(await system.inputValue(),'');assert.equal(await query.inputValue(),docs[0].title);assert.ok(await hitFocus(system));
 assert.match(await status.textContent(),/Найдено материалов: 1/);
 assert.equal(reads,1);
 console.log('PASS',audience,width,'keyboard all/system, pointer, unchanged query');
 partial=true;await p.reload();
 await pill.filter({hasText:'1 найдено в загруженной части'}).waitFor();
 await make.fill('Отсутствующая марка');
 await p.getByText('В полученной части каталога подходящих материалов нет.',{exact:false}).waitFor();
 await reset.press('Enter');
 await status.filter({hasText:'В загруженной части найдено: 1.'}).waitFor();assert.ok(await hitFocus(make));
 assert.equal(reads,2);assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 if(process.env.QA_MATERIAL_PROOF&&[320,1440].includes(width))
   await p.screenshot({path:process.env.QA_MATERIAL_PROOF+'/'+audience+'-'+width+'.jpg',quality:32});
 console.log('PASS',audience,width,'partial count, keyboard focus, no writes');
 }catch(e){console.error(audience,width,reads,errors,await p.locator('body').innerText());throw e;}finally{await context.close();}
}}finally{await b.close();}
