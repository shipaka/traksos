// Adapted from #1045: check the real web bundle with a route-fulfilled origin.
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://techbase-garage-test.invalid', root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'unknown';
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css',
 '.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.webmanifest':'application/manifest+json'};
const id='6328302d-e7a1-4d85-8fa0-0aaac2c92a04',other='6328302d-e7a1-4d85-8fa0-0aaac2c92a05';
const garage=[{id:other,brand:'DAF',model:'XF',year:2020,plate:'Учебный рядом'},
 {id,brand:'Scania',model:'R450',year:2021,plate:'Учебный выбранный'}];
const docs=garage.map(({brand:vehicleMake,model},i)=>({id:'m'+i,title:vehicleMake+' '+model+' · учебное руководство',
 kind:'truck',vehicleMake,models:[model],modelYearFrom:2018,modelYearTo:2022,componentMake:null,system:'Двигатель',
 access:'open',applicability:'model',type:'wiring',source:'Учебный производитель',language:'RU',
 warning:'Не подтверждена применимость по VIN.',url:'https://example.invalid/reference',reviewedOn:'2026-12-01',audience:'driver'}));
const exe=process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||process.env.QA_CHROMIUM;
const b=await chromium.launch(exe?{executablePath:exe}:{});
const focus=el=>el.evaluate(e=>document.activeElement===e);
const visible=el=>el.evaluate(e=>{
 const r=e.getBoundingClientRect();
 return e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
});
try{
 for(const [w,h] of [[320,568],[390,844],[568,320],[1440,900]]){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  let mode='fail',requests=0,catalogue=0,release,gate=new Promise(r=>{release=r;});
  const writes=[],errors=[],codes=[];p.on('pageerror',e=>errors.push(e.message));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-tech');localStorage.setItem('traksos.mode','client');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'qa-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(!a.startsWith('/api/')){
     const path=resolve(root,a==='/'?'index.html':'.'+a);if(!path.startsWith(root+'/'))return r.abort();
     try{return await r.fulfill({path,contentType:mime[extname(path)]});}catch{return r.fulfill({status:404,body:'Not found'});}
    }
    const ok=json=>r.fulfill({json});
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
    if(a==='/api/me')return ok({id:'qa-tech',roles:['client'],name:'Учебный клиент'});
    if(a==='/api/techbase'){catalogue++;return ok({audiences:['driver'],documents:docs});}
    if(a==='/api/techbase/dtc'){codes.push([u.searchParams.get('make'),u.searchParams.get('model'),u.searchParams.get('year')]);return ok({page:1,records:[],groups:[],total:0,unfilteredTotal:0,hasMore:false});}
    if(a==='/api/vehicles'){
     requests++;if(gate)await gate;
     return mode==='fail'?r.fulfill({status:503,json:{error:'Учебный сбой'}}):ok(mode==='found'?garage:[garage[0]]);
    }
    return ok(/(?:legal|offers|notifications|incoming)/.test(a)?[]:{});
   });
   await p.goto(base+'/#/techbase/driver/'+id);
   const screen=p.locator('.techbase-page'),scope=screen.getByRole('region',{name:'Контекст машины из гаража'});
   const select=screen.locator('#techbase-garage-context'),nav=screen.getByRole('navigation',{name:'Разделы ТехБазы'});
   const codesTab=nav.getByRole('button',{name:'Коды',exact:true}),materials=nav.getByRole('button',{name:'Материалы',exact:true});
   const retry=scope.getByRole('button',{name:'Повторить загрузку гаража',exact:true});
   const notice=scope.getByRole('status').filter({hasText:'нет машины по этой ссылке'});
   await scope.getByRole('status').filter({hasText:'Проверяем машину по гаражу'}).waitFor();
   assert.equal(await select.inputValue(),id);
   await codesTab.press('Enter');assert.ok(await scope.isVisible());
   release();gate=null;
   await scope.getByRole('alert').filter({hasText:'Не удалось проверить машину'}).waitFor();
   mode='missing';await retry.press('Enter');await notice.waitFor();
   assert.ok(await focus(notice),'keyboard retry should announce that the linked vehicle is missing');
   assert.equal(await screen.getByText(/Выбрано из гаража:/).count(),0);
   assert.deepEqual(codes,[],'no code search before submission');
   assert.equal(catalogue,1,'garage retry does not reread catalogue');
   await materials.press('Enter');await select.waitFor();assert.equal(await select.inputValue(),id);
   assert.match(await select.evaluate(el=>el.selectedOptions[0].label),/не подтверждена/);
   if(process.env.QA_TECH_SHOTS&&[390,1440].includes(w)){
    await notice.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
    await p.screenshot({path:process.env.QA_TECH_SHOTS+'/unverified-'+w+'.jpg',type:'jpeg',quality:24});
   }
   mode='found';await retry.press('Enter');await scope.waitFor({state:'hidden'});
   const confirmed=/Выбрано из гаража: Scania R450 2021/;
   const materialSection=screen.getByRole('region',{name:'Поиск технических материалов'});
   const materialContext=materialSection.getByText(confirmed);
   await materialContext.waitFor();assert.equal(await materialContext.count(),1);
   assert.equal(await materialSection.getByText(/Выбрано из гаража: DAF/).count(),0);
   assert.equal(await select.inputValue(),id);assert.ok(await focus(select));
   await screen.getByRole('button',{name:'Коды для выбранной техники'}).press('Enter');
   const codeSection=screen.getByRole('region',{name:'Коды неисправностей'});
   const codeContext=codeSection.getByText(confirmed);
   await codeContext.waitFor();assert.equal(await codeContext.count(),1);
   assert.equal(await codeSection.getByText(/Выбрано из гаража: DAF/).count(),0);
   assert.equal(await materialContext.isVisible(),false,'the inactive materials panel cannot duplicate the visible message');
   await codeSection.getByRole('button',{name:'Показать коды модели'}).press('Enter');
   await codeSection.getByText(/Опубликованных расшифровок|Нет точной/i).first().waitFor();
   assert.deepEqual(codes,[['Scania','R450','2021']]);
   assert.equal(requests,3);

   mode='missing';await p.reload();await notice.waitFor();
   const manual=scope.getByRole('button',{name:'Продолжить ручной поиск'});
   await manual.evaluate(e=>e.scrollIntoView({block:'center',behavior:'instant'}));
   assert.ok(await visible(manual),'manual action can be reached on short screens');
   if(w<900)await manual.tap();else await manual.press('Enter');
   await scope.waitFor({state:'hidden'});
   const make=screen.locator('#techbase-model-context');
   assert.equal(await make.inputValue(),'');assert.equal(await select.inputValue(),'');
   assert.ok(await focus(make));
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS TechBase deep link status, local retry, exact codes, manual exit',w,h);
  }finally{release();await c.close();}
 }
}finally{await b.close();}
