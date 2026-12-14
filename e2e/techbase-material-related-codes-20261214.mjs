import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';
import {dtcIdentity,dtcRevision} from '../server/src/domain/sharedDtcCatalog.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_dtc_link_stand','a disposable PostgreSQL only');

const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://techbase-version-stand.invalid',id='qa-connection-stand',version='r1';
const dir='/api/techbase', path=dir+'/materials/'+id+'/'+version, codesPath=path+'/codes', route='#/techbase/master/material/'+id+'/'+version;
const pilot={id,title:'Учебный материал · связь двух узлов',audience:'master',kind:'truck',vehicleMake:'QA Truck',models:['QA Series'],modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'wiring',language:'RU',source:'Синтетические данные',url:'https://example.invalid/',access:'open',applicability:'model',warning:'Стенд, не ремонтный материал.',reviewedOn:'2026-12-14',
 illustratedMaterial:{status:'approved',version,caption:'Учебный маршрут, не распиновка.',path:['Узел А','Учебная связь','Узел Б']}};

const association={id:'qa-exact-binding',vehicle_kind:'truck',vehicle_make:'QA Truck',vehicle_model:'QA Series',
 generation:'',year_from:2011,year_to:2011,component_variant:'QA-E1',system_name:'Учебная система',evidence_url:'https://example.invalid/evidence'};
const code={protocol:'OBD2',make:'QA',ecu:'QA-ECU1',code:'QA1610',title_en:'Synthetic sample',title_ru:'Стендовая ошибка',
 detail_en:null,detail_ru:'Учебный текст. Не инструкция по ремонту.',source_url:'https://example.invalid/manual',source_license:'Synthetic fixture',review_state:'approved',applicability:[association]};
const wrongEcu={...code,ecu:'QA-ECU2',title_ru:'Стендовая ошибка другого ЭБУ',
 applicability:[{...association,id:'qa-other-binding',component_variant:'QA-E2'}]};
pilot.illustratedMaterial.relatedDtc=[{recordId:dtcIdentity(code),recordRevision:dtcRevision(code),applicabilityId:association.id}];
const publicFigure={...pilot.illustratedMaterial};
delete publicFigure.relatedDtc;
const scoped='?audience=master&code=QA1610&kind=truck&make='+encodeURIComponent(association.vehicle_make)+'&model='+encodeURIComponent(association.vehicle_model);
const exactQuery=scoped+'&year=2011&variant=QA-E1';
const t=await setup();
let browser;
try{
 for(const record of [code,wrongEcu]){
  const key=[record.protocol,record.make,record.ecu,record.code];
  await t.db.query('insert into diagnostic_codes(protocol,make,ecu,code,title_en,title_ru,detail_en,detail_ru,source_url,source_license,review_state) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)',
   [...key,record.title_en,record.title_ru,record.detail_en,record.detail_ru,record.source_url,record.source_license,record.review_state]);
  const a=record.applicability[0];
  await t.db.query('insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,generation,year_from,year_to,component_variant,system_name,evidence_url) values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14)',
   [a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,a.generation,a.year_from,a.year_to,a.component_variant,a.system_name,a.evidence_url]);
  await t.db.query('insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis) values($1,$2,$3,$4,$5,$6,$7)',
   [...key,dtcRevision(record),'master','Synthetic fixture']);
 }
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.equal((await t.api('GET',path+'?audience=master',undefined,master.token)).status,404);
 TECHBASE_CATALOG.push(pilot);
 const directory=await t.api('GET',dir+'?audience=master',undefined,master.token);
 const summary=directory.body.documents.find(d=>d.id===id);
 assert.deepEqual(summary.illustratedRef,{id,version});
 assert.equal(summary.illustratedMaterial,undefined,'directory must not preload payload');
 const reverse=(url=codesPath+'?audience=master',token=master.token)=>t.api('GET',url,undefined,token);
 const linked=await reverse();
 assert.equal(linked.status,200);assert.equal(linked.body.id,id);assert.equal(linked.body.version,version);
 assert.equal(linked.body.codes.length,1);assert.equal(linked.body.codes[0].ecu,'QA-ECU1');
 assert.equal(linked.body.codes[0].variant,'QA-E1');assert.equal(linked.body.codes[0].detail,code.detail_ru);
 assert.equal(Object.hasOwn(linked.body.codes[0],'source_url'),false);
 assert.equal((await reverse(codesPath+'?audience=master',client.token)).status,403);
 assert.equal((await reverse(codesPath+'?audience=driver',client.token)).status,404);
 assert.equal((await reverse(codesPath.replace('/r1','/r2')+'?audience=master')).status,404);
 assert.equal((await reverse(codesPath+'?audience=master&audience=driver')).status,400);
 const rb=pilot.illustratedMaterial.relatedDtc[0];
 pilot.illustratedMaterial.relatedDtc=[rb,rb];
 assert.equal((await reverse()).body.codes.length,1);
 for(const invalid of [{...rb,recordRevision:'0'.repeat(64)},{...rb,applicabilityId:'qa-other-binding'},{...rb,recordId:'not an identity'}]){
  pilot.illustratedMaterial.relatedDtc=[invalid];
  assert.deepEqual((await reverse()).body.codes,[]);
 }
 pilot.illustratedMaterial.relatedDtc=[rb];
 const sys=pilot.system, until=pilot.modelYearTo;
 pilot.system='Учебная чужая система';assert.deepEqual((await reverse()).body.codes,[]);pilot.system=sys;
 pilot.modelYearTo=2010;assert.deepEqual((await reverse()).body.codes,[]);pilot.modelYearTo=until;
 await t.db.query("update diagnostic_codes set title_ru=$1 where ecu=$2",['Учебная изменённая редакция','QA-ECU1']);
 assert.deepEqual((await reverse()).body.codes,[]);
 await t.db.query("update diagnostic_codes set title_ru=$1 where ecu=$2",[code.title_ru,'QA-ECU1']);
 const first=await t.api('GET',path+'?audience=master',undefined,master.token);
 assert.equal(first.status,200);assert.deepEqual(first.body.illustratedMaterial,publicFigure);
 assert.equal((await t.api('GET',path+'?audience=master')).status,401);
 assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',path+'?audience=driver',undefined,client.token)).status,404);
 assert.equal((await t.api('GET',path.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 pilot.illustratedMaterial.status='review';
 assert.equal((await t.api('GET',path+'?audience=master',undefined,master.token)).status,404);
 assert.equal((await reverse()).status,404);
 const held=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.find(d=>d.id===id);
 assert.equal(held.illustratedRef,undefined);assert.equal(held.illustratedMaterial,undefined);
 pilot.illustratedMaterial.status='approved';
 const read=async q=>(await t.api('GET',dir+'/dtc'+q,undefined,master.token)).body.records;
 assert.deepEqual((await read(exactQuery))[0].relatedMaterials,[{id,version,label:pilot.title}]);
 for(const q of ['?audience=master&code=QA1610',scoped+'&year=2011',scoped+'&year=2012&variant=QA-E1',scoped+'&year=2011&variant=QA-E2',scoped+'&variant=QA-E1']){
  assert.ok((await read(q)).every(record=>!record.relatedMaterials),'loose or different ECU lookup cannot link a diagram');
 }
 const binding=pilot.illustratedMaterial.relatedDtc[0];
 for(const invalid of [{...binding,recordRevision:'0'.repeat(64)},{...binding,applicabilityId:'qa-other-binding'}]){
  pilot.illustratedMaterial.relatedDtc=[invalid];
  assert.ok((await read(exactQuery)).every(record=>!record.relatedMaterials));
 }
 pilot.illustratedMaterial.relatedDtc=[binding];
 pilot.illustratedMaterial.status='review';
 assert.ok((await read(exactQuery)).every(record=>!record.relatedMaterials));
 pilot.illustratedMaterial.status='approved';
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
    ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  let broken=false,codesBroken=false,clientMode=false;const reads=[],writes=[],errors=[];
  p.on('pageerror',e=>errors.push(e.message));
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&q.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/me')return r.fulfill({json:{id:clientMode?'qa-driver':'qa-master',name:'Учебный участник',roles:[clientMode?'client':'master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'962b951b67f800da842101ce48899983854a50d6'}});
    if(a===dir||a===dir+'/dtc'||a.startsWith(dir+'/materials/')){
     reads.push(a);
     if((a===path&&broken)||(a===codesPath&&codesBroken))return r.fulfill({status:503,json:{error:'Учебный сбой'}});
     const res=await t.api('GET',a+u.search,undefined,clientMode?client.token:master.token);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   await p.goto(base+'/#/techbase/master');
   const search=p.getByRole('region',{name:'Поиск технических материалов'});
   await search.getByLabel('Марка техники').fill('QA Truck');
   const anchor=p.getByRole('link',{name:'Открыть иллюстрацию: '+pilot.title});
   await anchor.waitFor();
   assert.deepEqual(reads,[dir]);
   assert.equal(await p.getByRole('figure').count(),0);
   broken=true;await anchor.press('Enter');
   const retry=p.getByRole('button',{name:'Повторить загрузку',exact:true});await retry.waitFor();
   assert.equal(await p.getByRole('figure').count(),0);
   broken=false;await retry.press('Enter');
   const figure=p.getByRole('figure');await figure.waitFor();
   assert.equal(await figure.getByRole('listitem').count(),3);
   if(process.env.QA_SHOTS&&(w===390||w===1440))await figure.screenshot({path:resolve(process.env.QA_SHOTS,'material-'+w+'.png')});
   assert.ok(await p.getByText('Годы: 2011 — 2011 · Версия r1',{exact:true}).isVisible());
   assert.equal(reads.filter(r=>r===dir).length,1,'article does not fetch another directory');
   await p.goto(base+'/'+route.replace('/r1','/r2'));
   await p.getByText(/Другую версию не подставляем/).waitFor();
   assert.equal(await p.getByRole('figure').count(),0);
   await p.goto(base+'/#/techbase/master');
   await p.getByRole('button',{name:'Коды',exact:true}).click();
   const dtc=p.getByRole('region',{name:'Коды неисправностей'});
   await dtc.getByLabel('Код ошибки',{exact:true}).fill(code.code);
   await dtc.getByRole('button',{name:'Найти расшифровку',exact:true}).click();
   await dtc.getByRole('heading',{name:/Стендовая ошибка другого ЭБУ/}).waitFor();
   assert.equal(await dtc.getByRole('link',{name:/Связанная схема/}).count(),0);
   await dtc.getByLabel('Поиск по модели техники').check();
   await dtc.getByLabel('Марка',{exact:true}).fill(association.vehicle_make);
   await dtc.getByLabel('Модель',{exact:true}).fill(association.vehicle_model);
   await dtc.getByLabel('Год выпуска',{exact:true}).fill('2011');
   await dtc.getByRole('textbox',{name:/Вариант ЭБУ/}).fill('QA-E1');
   const count=reads.filter(r=>r===path).length;
   await dtc.getByRole('button',{name:'Найти расшифровку',exact:true}).click();
   const related=dtc.getByRole('link',{name:'Связанная схема: '+pilot.title,exact:true});
   await related.waitFor();
   assert.equal(await related.getAttribute('href'),route);
   assert.equal(reads.filter(r=>r===path).length,count,'code results do not fetch figure');
   await related.press('Enter');
   await p.getByRole('figure').waitFor();
   assert.equal(reads.filter(r=>r===path).length,count+1);
   assert.equal(reads.filter(r=>r===codesPath).length,0,'opening a diagram must not preload related codes');
   const reveal=p.getByRole('button',{name:'Показать связанные коды',exact:true});
   const group=p.getByRole('region',{name:'Связанные расшифровки',exact:true});
   codesBroken=true;await reveal.press('Enter');
   const retryCodes=group.getByRole('button',{name:'Повторить чтение кодов',exact:true});
   await retryCodes.waitFor();
   assert.ok(await p.getByRole('figure').isVisible());
   assert.equal(await group.locator('details').count(),0);
   codesBroken=false;await retryCodes.press('Enter');
   const specific=group.locator('summary').filter({hasText:'QA1610 · QA-ECU1 · Стендовая ошибка'});
   await specific.waitFor();
   assert.equal(await group.locator('summary').count(),1);
   await specific.press('Enter');
   await group.getByText('Учебный текст. Не инструкция по ремонту.',{exact:true}).waitFor();
   assert.match(await group.innerText(),/QA-E1/);
   assert.doesNotMatch(await group.innerText(),/другого ЭБУ/);
   if(process.env.QA_SHOTS&&(w===390||w===1440))
    await group.screenshot({path:resolve(process.env.QA_SHOTS,'reverse-material-'+w+'.png')});
   await group.getByRole('button',{name:'Скрыть связанные коды',exact:true}).press('Enter');
   assert.equal(await group.locator('summary').count(),0);
   pilot.illustratedMaterial.relatedDtc=[];
   await reveal.press('Enter');
   await group.getByText('Для этой версии нет подтверждённых связанных кодов.',{exact:true}).waitFor();
   pilot.illustratedMaterial.relatedDtc=[rb];
   assert.equal(reads.filter(r=>r===codesPath).length,3);

   if(process.env.QA_SHOTS&&(w===390||w===1440))
    await p.getByRole('figure').screenshot({path:resolve(process.env.QA_SHOTS,'dtc-material-'+w+'.png')});
   clientMode=true;const before=reads.length;
   await p.goto(base+'/?separate-role-session=1'+route,{waitUntil:'domcontentloaded'});
   await p.getByText('Нет доступа к этому разделу ТехБазы',{exact:true}).waitFor();
   assert.equal(reads.length,before,'wrong role must not request material or catalog');
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS exact bidirectional code/diagram, lazy codes, retry, empty, role denied',w,h);
  }catch(e){console.error((await p.locator('main').innerText()).slice(0,3200));throw e;}finally{await c.close();}
 }
}finally{
 const i=TECHBASE_CATALOG.indexOf(pilot);
 if(i>=0)TECHBASE_CATALOG.splice(i,1);
 await browser?.close();
 await t.close();
}
