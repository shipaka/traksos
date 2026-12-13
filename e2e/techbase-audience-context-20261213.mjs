import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://techbase-material-recovery.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const b=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const dims=[[320,568],[390,844],[568,320],[620,820],[1440,900]];
try{for(const role of ['master','owner'])for(const [width,height] of dims){
 const p=await b.newPage({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
  ...(width<600?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const context=p.context(),errors=[],writes=[],reads=[];
 p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
 const garageId='11111111-2222-4333-8444-111111111111',plate='УЧЕБНЫЙ-0900';
 const doc=(audience,make,model,kind)=>({
  id:[audience,make,kind].join('-'),title:audience+' · '+make+' '+model,kind,
  vehicleMake:kind==='component'?null:make,componentMake:kind==='component'?make:null,models:[model],
  modelYearFrom:2018,modelYearTo:2022,system:'Двигатель',access:'open',applicability:kind==='component'?'component':'model',
  type:'wiring',source:'Учебный производитель',language:'RU',warning:'Учебный материал.',
  url:'https://example.invalid/reference',reviewedOn:'2026-12-01',audience
 });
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
  if(a==='/api/techbase'){
    const audience=u.searchParams.get('audience');reads.push(audience);
    return ok({audiences:role==='master'?['driver','master']:['driver'],documents:[
      doc(audience,'Scania','R450','truck'),doc(audience,'DAF','XF','truck'),doc(audience,'WABCO','D','component'),
      doc(audience==='driver'?'master':'driver','Private other','X','truck'),
    ]});
  }
  if(a==='/api/vehicles')return ok([{id:garageId,brand:'Scania',model:'R450',year:2020,plate}]);
  return ok(/legal|offers|notifications|incoming/.test(a)?[]:{});
 });
 const heading=audience=>p.getByRole('heading',{name:audience==='master'?'ТехБаза мастера':'ТехБаза водителя',exact:true});
 const title=(audience,make,model)=>p.getByText(audience+' · '+make+' '+model,{exact:true});
 const filters=p.getByRole('region',{name:'Поиск технических материалов'});
 const select=n=>filters.locator('label').filter({has:p.getByText(n,{exact:true})}).locator('select');
 const kind=select('Раздел техники'),make=filters.locator('#techbase-model-context'),model=filters.getByLabel('Модель',{exact:true}),year=filters.getByLabel('Год выпуска',{exact:true});
 const system=select('Система'),material=select('Тип материала');
 const query=filters.getByLabel('Название, модель или система',{exact:true});
 const garage=filters.locator('#techbase-garage-context');
 const toMaster=p.getByRole('link',{name:'Для мастера',exact:true}),toDriver=p.getByRole('link',{name:'Для водителя',exact:true});
 const active=loc=>loc.evaluate(e=>document.activeElement===e);
 const expectScope=async (k,m,n,y)=>{assert.equal(await kind.inputValue(),k);assert.equal(await make.inputValue(),m);assert.equal(await model.inputValue(),n);assert.equal(await year.inputValue(),y);};
 await p.goto(base+'/#/techbase/driver');
 await title('driver','Scania','R450').waitFor();
 if(role==='owner'){
   assert.equal(await toMaster.count(),0);assert.equal(await p.getByText(/Private other/).count(),0);
   await p.goto(base+'/#/techbase/master');
   await p.getByText('Нет доступа к этому разделу ТехБазы',{exact:true}).waitFor();assert.deepEqual(reads,['driver']);
 }else{
   await garage.selectOption(garageId);
   await title('driver','Scania','R450').waitFor();await expectScope('truck','Scania','R450','2020');
   await system.selectOption('Двигатель');await material.selectOption('wiring');await query.fill('Ввод-только-на-этой-странице');
   await toMaster.press('Enter');await title('master','Scania','R450').waitFor();
   await expectScope('truck','Scania','R450','2020');
   assert.equal(await toMaster.getAttribute('aria-current'),'page');assert.ok(await active(toMaster));
   assert.equal(await query.inputValue(),'');assert.equal(await system.inputValue(),'');assert.equal(await material.inputValue(),'');assert.equal(await garage.count(),0);
   assert.equal(await title('driver','Scania','R450').count(),0);
   assert.equal(await p.getByText(/Private other/).count(),0);
   assert.equal(new URL(p.url()).hash,'#/techbase/master');
   assert.ok(!(await p.evaluate(()=>JSON.stringify([localStorage,sessionStorage]))).includes(garageId));
   await kind.selectOption('component');await make.fill('WABCO');await model.fill('D');await year.fill('2021');
   await toDriver.press('Enter');await title('driver','WABCO','D').waitFor();
   await expectScope('component','WABCO','D','2021');assert.equal(await garage.inputValue(),'');assert.ok(await active(toDriver));
   assert.equal(await title('master','WABCO','D').count(),0);
   await p.evaluate(()=>{location.hash='#/profile';});await heading('driver').waitFor({state:'hidden'});
   await p.evaluate(()=>{location.hash='#/techbase/driver';});await title('driver','Scania','R450').waitFor();await expectScope('all','','','');
   assert.deepEqual(reads.slice(0,4),['driver','master','driver','driver']);
 }
 assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
 console.log('PASS techbase audience transfer',role,width,height);
 }catch(e){console.error(role,width,reads,errors,(await p.locator('body').innerText()).slice(0,3600));throw e;}
 finally{await context.close();}
}}finally{await b.close();}
