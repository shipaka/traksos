import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup,ok} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';
import {dtcRevision} from '../server/src/domain/sharedDtcCatalog.ts';
const db=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(db.hostname,'127.0.0.1');assert.equal(db.pathname,'/traksos_order_tech_stand');assert.equal(process.env.NODE_ENV,'test');
const origin='http://order-tech-reference.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist'),assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.svg':'image/svg+xml','.png':'image/png'};
const t=await setup();
const sample={id:'qa-order-electric-overview',title:'Учебный обзор системы',audience:'master',kind:'truck',vehicleMake:'QA Truck',models:['QA Series'],
 modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'diagnostics',language:'RU',source:'Синтетические данные',
 url:'https://example.invalid/',access:'open',applicability:'model',warning:'Учебный материал, не инструкция.',
 reviewedOn:'2026-12-14',illustratedMaterial:{status:'approved',version:'r1',caption:'Учебный маршрут.',path:['Узел А','Обзор','Узел Б'],orderReferenceServices:['electric']}};
const variants=[
 sample,
 {...sample,id:'qa-variant-wiring',type:'wiring'},
 {...sample,id:'qa-wrong-model',models:['Другая модель']},
 {...sample,id:'qa-other-task',title:'Учебный обзор пневматики',illustratedMaterial:{...sample.illustratedMaterial,orderReferenceServices:['air']}},
 {...sample,id:'qa-unapproved',illustratedMaterial:{...sample.illustratedMaterial,status:'review'}},
 {...sample,id:'qa-with-ecu',illustratedMaterial:{...sample.illustratedMaterial,relatedDtc:[{recordId:'exact only'}]}},
 {...sample,id:'qa-without-optin',illustratedMaterial:{...sample.illustratedMaterial,orderReferenceServices:undefined}},
];
let b;
try{
 TECHBASE_CATALOG.push(...variants);
 for(const [suffix,model,code,title] of [
  ['exact','QA Series','QA321','Учебная ошибка нужной машины'],
  ['other','Other Series','QA321','Чужая учебная ошибка'],
  ['other','QA Series','110:7','Буквальный OEM-код с двоеточием'],
 ]){
   const record={protocol:'OEM',make:'Учебный производитель',ecu:'QA-'+suffix,code,
    title_en:'Fixture',title_ru:title,
    detail_en:null,detail_ru:'Учебный совет: сначала сверить название блока в отчёте.',source_url:'https://example.invalid/',
    source_license:'Synthetic fixture',review_state:'approved',applicability:[{id:'qa-fit-'+suffix+'-'+code,vehicle_kind:'truck',
     vehicle_make:'QA Truck',vehicle_model:model,generation:'',year_from:2011,year_to:2011,component_variant:'QA-'+suffix,
     system_name:'Учебная система',evidence_url:'https://example.invalid/fixture'}]};
   const key=[record.protocol,record.make,record.ecu,record.code],a=record.applicability[0];
   await t.db.query('insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,source_url,source_license,review_state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
    [...key,record.title_en,record.title_ru,record.detail_en,record.detail_ru,record.source_url,record.source_license,record.review_state]);
   await t.db.query('insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
    [a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
   await t.db.query('insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis) values($1,$2,$3,$4,$5,$6,$7)',[...key,dtcRevision(record),'master','Fixture']);
 }
 const admin=await t.login('+79990000001'),m=await t.login('+79995553530','master'),other=await t.login('+79995553532','master'),client=await t.login('+79995553531','client');
 ok(await t.api('PUT','/api/performer/profile',{name:'Учебный мастер',kind:'master',specialties:['electric']},m.token));
 ok(await t.api('POST','/api/admin/performers/'+m.id+'/verify',{decision:'approved'},admin.token));
 ok(await t.api('POST','/api/performer/line',{lineStatus:'online'},m.token));
 ok(await t.api('POST','/api/performer/location',{lat:59.9,lng:30.3},m.token));
 const o=ok(await t.api('POST','/api/orders',{service:'electric',isSos:false,zoneId:'spb',lat:59.9,lng:30.3},client.token)).order;
 const order='/api/orders/'+o.id,ctx='/api/techbase/orders/'+o.id+'/materials',material='/api/techbase/materials/'+sample.id+'/r1';
 await t.db.query('update orders set brand=$2,model=$3,year=$4 where id=$1',[o.id,'QA Truck','QA Series',2011]);
 t.clock.advance(31);await t.app.orders.tick();
 ok(await t.api('POST',order+'/offers',{},m.token));
 const offer=ok(await t.api('GET',order+'/offers',undefined,client.token)).offers.find(x=>x.name==='Учебный мастер');assert.ok(offer);
 ok(await t.api('POST',order+'/offers/'+offer.id+'/choose',{},client.token));
 assert.equal((await t.api('GET',ctx,undefined,m.token)).status,404);
 for(const action of ['depart','arrive'])ok(await t.api('POST',order+'/step',{action},m.token));
 const response=ok(await t.api('GET',ctx,undefined,m.token));
 assert.deepEqual(response,{id:o.id,context:{make:'QA Truck',model:'QA Series',year:2011},
  materials:[{id:sample.id,version:'r1',title:sample.title,system:sample.system}]});
 assert.equal((await t.api('GET',ctx,undefined,other.token)).status,404);
 assert.equal((await t.api('GET',ctx,undefined,client.token)).status,403);
 assert.equal((await t.api('GET',ctx)).status,401);
 await t.db.query("update orders set year=null where id=$1",[o.id]);
 assert.deepEqual(ok(await t.api('GET',ctx,undefined,m.token)),{id:o.id,context:null,materials:[]});
 await t.db.query("update orders set year=2011 where id=$1",[o.id]);
 await t.db.query("update performer_profiles set specialties=array['air'] where user_id=$1",[m.id]);
 assert.equal((await t.api('GET',ctx,undefined,m.token)).status,404);
 await t.db.query("update performer_profiles set specialties=array['electric'] where user_id=$1",[m.id]);
 ok(await t.api('POST',order+'/step',{action:'start_work'},m.token));
 // Original single-specialty assertions above remain strict.
 await t.db.query("update performer_profiles set specialties=array['electric','air'] where user_id=$1",[m.id]);
 const multi=ok(await t.api('GET',ctx,undefined,m.token));
 assert.deepEqual(multi.referenceServices,['electric','air']);assert.equal(multi.originalService,'electric');
 assert.equal(multi.referenceService,'electric');assert.deepEqual(multi.materials,response.materials);
 const air=ok(await t.api('GET',ctx+'?specialty=air',undefined,m.token));
 assert.equal(air.referenceService,'air');assert.deepEqual(air.context,response.context);
 assert.deepEqual(air.materials.map(m=>m.id),['qa-other-task']);
 assert.equal((await t.api('GET',ctx+'?specialty=hydraulics',undefined,m.token)).status,404);
 assert.equal((await t.api('GET',ctx+'?specialty=air',undefined,other.token)).status,404);
 assert.equal((await t.api('GET',ctx+'?specialty=air',undefined,client.token)).status,403);
 assert.equal((await t.db.one('select service from orders where id=$1',[o.id])).service,'electric');
 b=await chromium.launch({executablePath:process.env.QA_CHROMIUM||undefined});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await b.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);let failure=false;const reads=[],writes=[],errors=[],codeQueries=[];
  p.on('pageerror',e=>errors.push(String(e)));
  p.on('console',e=>{if(e.text().includes('Section failed to render'))errors.push(e.text());});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname,j=(json,status=200)=>r.fulfill({json,status});
    if(u.origin!==origin)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return j({ticket:'sandbox-only'});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return j({ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'unknown'});
    if(a==='/api/techbase/dtc')codeQueries.push(Object.fromEntries(u.searchParams));
    if(a===ctx||a===order||a==='/api/me'||a===material||a==='/api/techbase/dtc'){
     reads.push(a);if(a===ctx&&failure)return j({error:'fixture'},503);
     const x=await t.api('GET',a+u.search,undefined,m.token);
     return j(x.body,x.status);
    }
    if(a.startsWith('/api/')){reads.push(a);return j([]);}
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try {return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(origin+'/#/order/'+o.id);
   const area=p.getByRole('region',{name:'ТехБаза по заявке',exact:true});
   const open=area.getByRole('button',{name:'Материалы по машине из заявки',exact:true});
   await open.waitFor();
   assert.ok(!reads.some(a=>a.startsWith('/api/techbase')));
   failure=true;await open.press('Enter');
   const retry=area.getByRole('button',{name:'Повторить проверку материалов',exact:true});
   await retry.waitFor();failure=false;await retry.press('Enter');
   const ref=area.getByRole('link',{name:/Учебный обзор системы/});
   await ref.waitFor();
   assert.equal(await area.getByRole('link').count(),1);
   assert.ok(await area.getByText('QA Truck · QA Series · 2011',{exact:true}).isVisible());
   assert.equal(reads.filter(a=>a===ctx).length,2);
   assert.equal(reads.filter(a=>a===material).length,0);
   if(w===390){
     const select=area.getByLabel('Специализация материалов',{exact:true});
     await select.selectOption('air');
     await area.getByRole('link',{name:/Учебный обзор пневматики/}).waitFor();
     assert.equal(await ref.count(),0);assert.ok(await area.getByText('QA Truck · QA Series · 2011',{exact:true}).isVisible());
     assert.equal(await area.getByRole('link').count(),1);
     assert.equal(await select.locator('option[value=hydraulics]').count(),0);
     await select.selectOption('electric');await ref.waitFor();
     assert.equal(await area.getByRole('link',{name:/Учебный обзор пневматики/}).count(),0);
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
   }
   const codes=area.getByRole('button',{name:'Найти код по машине из заявки',exact:true});
   await codes.press('Enter');
   const pane=area.getByRole('region',{name:'Коды неисправностей',exact:true});
   await pane.waitFor();
   assert.deepEqual(codeQueries,[],'opening the panel must not browse the full model catalog');
   assert.equal(await pane.getByLabel('Поиск по модели техники').count(),0);
   assert.equal(await pane.getByLabel('Модель',{exact:true}).count(),0);
   const submit=pane.getByRole('button',{name:'Найти расшифровку',exact:true});
   assert.ok(await submit.isDisabled(),'model-only search is not an implicit diagnosis');
   await pane.getByLabel('Код ошибки',{exact:true}).fill('QA321');
   await pane.getByLabel('Вариант ЭБУ (если известен)',{exact:true}).fill('QA-exact');
   await submit.press('Enter');
   await pane.getByRole('heading',{name:/QA321.*Учебная ошибка нужной машины/}).waitFor();
   await pane.getByText('Учебный совет: сначала сверить название блока в отчёте.',{exact:true}).waitFor();
   assert.equal(await pane.getByText(/Чужая учебная ошибка/).count(),0);
   assert.deepEqual(codeQueries,[{audience:'master',code:'QA321',kind:'truck',make:'QA Truck',model:'QA Series',year:'2011',variant:'QA-exact',page:'1'}]);
   await pane.getByLabel('Вариант ЭБУ (если известен)',{exact:true}).fill('QA-other');
   await submit.press('Enter');
   await pane.getByText('Поиск завершён, результатов: 0.',{exact:true}).waitFor();
   assert.equal(await pane.getByRole('heading',{name:/QA321/}).count(),0);
   assert.deepEqual(codeQueries[1],{...codeQueries[0],variant:'QA-other'});
   assert.equal(codeQueries.length,2,'no silent fallback to a broader search');
   // The same characters in the literal input resolve a real approved OEM
   // row. The explicit two-field query must not display that OEM row.
   await pane.getByLabel('Код ошибки',{exact:true}).fill('110:7');
   await submit.press('Enter');
   await pane.getByRole('heading',{name:/110:7.*Буквальный OEM-код с двоеточием/}).waitFor();
   assert.deepEqual(codeQueries[2],{...codeQueries[1],code:'110:7'});

   await pane.getByLabel('Формат поиска кода').selectOption('spn');
   await pane.getByLabel('SPN',{exact:true}).fill('110');
   assert.equal(await submit.isDisabled(),true);
   assert.equal(codeQueries.length,3,'a partial pair must not fetch the model catalog');
   await pane.getByLabel('FMI',{exact:true}).fill('7');
   await submit.press('Enter');
   await pane.getByText('Поиск завершён, результатов: 0.',{exact:true}).waitFor();
   assert.equal(await pane.getByRole('heading',{name:/Буквальный OEM-код с двоеточием/}).count(),0);
   assert.deepEqual(codeQueries[3],{...codeQueries[2],protocol:'J1939'});
   assert.equal(codeQueries.length,4,'no fallback to an ambiguous or broader query');

   await area.getByRole('button',{name:'Скрыть поиск кода',exact:true}).press('Enter');
   await pane.waitFor({state:'detached'});
   if(process.env.QA_SHOTS&&(w===1440||w===390))await area.screenshot({path:resolve(process.env.QA_SHOTS,'order-'+w+'.png')});
   await ref.press('Enter');await p.getByRole('figure').waitFor();
   assert.equal(reads.filter(a=>a===material).length,1);
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS exact active order → scoped code and model reference → approved version',w,h);
  }finally{await c.close();}
 }
}finally{
 for(const d of variants){const i=TECHBASE_CATALOG.indexOf(d);if(i>=0)TECHBASE_CATALOG.splice(i,1);}
 await b?.close();await t.close();
}
