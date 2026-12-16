import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {TECHBASE_CATALOG} from '../server/src/domain/techbase.ts';
import {editorialDetails} from '../server/src/domain/sharedDtcEditorial.ts';
import {dtcIdentity,dtcRevision} from '../server/src/domain/sharedDtcCatalog.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_dtc_link_stand','a disposable PostgreSQL only');

const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://techbase-version-stand.invalid',id='qa-connection-stand',version='r1';
const dir='/api/techbase', path=dir+'/materials/'+id+'/'+version, route='#/techbase/master/material/'+id+'/'+version;
const pilot={id,title:'Учебный материал · связь двух узлов',audience:'master',kind:'truck',vehicleMake:'QA Truck',models:['QA Series'],modelYearFrom:2011,modelYearTo:2011,componentMake:null,system:'Учебная система',type:'wiring',language:'RU',source:'Синтетические данные',url:'https://example.invalid/',access:'open',applicability:'model',warning:'Стенд, не ремонтный материал.',reviewedOn:'2026-12-14',
 illustratedMaterial:{status:'approved',version,caption:'Учебный маршрут, не распиновка.',path:['Узел А','Учебная связь','Узел Б']}};

const association={id:'qa-exact-binding',vehicle_kind:'truck',vehicle_make:'QA Truck',vehicle_model:'QA Series',
 generation:'',year_from:2011,year_to:2011,component_variant:'QA-E1',system_name:'Учебная система',evidence_url:'https://example.invalid/evidence'};
const facts={scope:'QA Truck QA Series, QA-E1',meaning:'Тестовый сигнал отсутствует.',location:null,checks:'Сверьте маркировку ЭБУ. [Порядок проверки](https://example.invalid/in-notes) https://example.invalid/raw',measurements:null,wiring:null,illustrations:null};
const editorial=editorialDetails({sourceLocator:'STAND-INTERNAL-LOCATOR p. 7',ru:facts,en:{...facts,meaning:'Test signal missing.'}});
const code={protocol:'OBD2',make:'QA',ecu:'QA-ECU1',code:'QA1610',title_en:'Synthetic sample',title_ru:'Стендовая ошибка',
 detail_en:editorial.detailEn,detail_ru:editorial.detailRu,source_url:'https://example.invalid/manual',source_license:'Synthetic fixture',review_state:'approved',applicability:[association]};
const wrongEcu={...code,ecu:'QA-ECU2',title_ru:'Стендовая ошибка другого ЭБУ',detail_ru:'Обычное описание второго ЭБУ.',detail_en:null,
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
 const first=await t.api('GET',path+'?audience=master',undefined,master.token);
 assert.equal(first.status,200);assert.deepEqual(first.body.illustratedMaterial,publicFigure);
 assert.equal((await t.api('GET',path+'?audience=master')).status,401);
 assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',path+'?audience=driver',undefined,client.token)).status,404);
 assert.equal((await t.api('GET',path.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 pilot.illustratedMaterial.status='review';
 assert.equal((await t.api('GET',path+'?audience=master',undefined,master.token)).status,404);
 const held=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.find(d=>d.id===id);
 assert.equal(held.illustratedRef,undefined);assert.equal(held.illustratedMaterial,undefined);
 pilot.illustratedMaterial.status='approved';
 const read=async q=>(await t.api('GET',dir+'/dtc'+q,undefined,master.token)).body.records;
 const exact=(await read(exactQuery))[0];
 assert.deepEqual(exact.relatedMaterials,[{id,version,label:pilot.title}]);
 assert.ok(exact.detail_ru.includes('Проверки: Сверьте маркировку ЭБУ. Порядок проверки'));
 assert.ok(exact.detail_en.includes('Meaning: Test signal missing.'));
 assert.ok(!JSON.stringify(exact).includes('STAND-INTERNAL-LOCATOR'));
 assert.equal(exact.discussion,undefined,'ordinary lookup must not advertise discussion');
 assert.equal(Object.hasOwn(exact,'source_url'),false);
 assert.equal(Object.hasOwn(exact,'source_license'),false);
 assert.ok(exact.applicability.every(a=>!Object.hasOwn(a,'evidence_url')));
 assert.ok(!JSON.stringify(exact).includes('example.invalid'));
 const linked=await t.api('GET',path+'/codes?audience=master',undefined,master.token);
 assert.equal(linked.status,200);
 assert.equal(linked.body.codes[0]?.detail,exact.detail_ru);
 assert.ok(!JSON.stringify(linked.body).includes('STAND-INTERNAL-LOCATOR'));
 assert.ok(!JSON.stringify(linked.body).includes('example.invalid'));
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
  let broken=false,clientMode=false;const reads=[],writes=[],errors=[];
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
     if(a===path&&broken)return r.fulfill({status:503,json:{error:'Учебный сбой'}});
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
   assert.ok(await dtc.getByText('Обычное описание второго ЭБУ.',{exact:true}).isVisible());
   await dtc.getByLabel('Поиск по модели техники').check();
   await dtc.getByLabel('Марка',{exact:true}).fill(association.vehicle_make);
   await dtc.getByLabel('Модель',{exact:true}).fill(association.vehicle_model);
   await dtc.getByLabel('Год выпуска',{exact:true}).fill('2011');
   await dtc.getByRole('textbox',{name:/Вариант ЭБУ/}).fill('QA-E1');
   const count=reads.filter(r=>r===path).length;
   await dtc.getByRole('button',{name:'Найти расшифровку',exact:true}).click();
   const related=dtc.getByRole('link',{name:'Связанная схема: '+pilot.title,exact:true});
   await related.waitFor();
   assert.ok(await dtc.getByText('Описание и проверки',{exact:true}).isVisible());
   const repair=dtc.locator('dl[aria-label="Подробности диагностики"]');
   assert.equal(await repair.locator('dt').count(),7);
   assert.ok(await repair.getByText('Что означает ошибка',{exact:true}).isVisible());
   assert.ok(await repair.getByText('Что проверять и что делать',{exact:true}).isVisible());
   assert.equal(await repair.getByText('Нет подтверждённых данных',{exact:true}).count(),4);
   assert.ok(!(await repair.innerText()).includes('STAND-INTERNAL-LOCATOR'));
   assert.ok(await repair.evaluate(el=>el.scrollWidth<=el.clientWidth+1));
   assert.ok(await dtc.getByText(/Сверьте маркировку ЭБУ\. Порядок проверки/).isVisible());
   assert.equal(await dtc.locator('a[href^="http"], a[href^="//"]').count(),0);
   assert.ok(!(await dtc.innerText()).includes('example.invalid'));
   assert.ok(await dtc.getByRole('region',{name:'Связанные узлы и схемы ТехБазы'}).isVisible());

   await related.waitFor();
   assert.equal(await related.getAttribute('href'),route);
   assert.equal(reads.filter(r=>r===path).length,count,'code results do not fetch figure');
   await related.press('Enter');
   await p.getByRole('figure').waitFor();
   assert.equal(reads.filter(r=>r===path).length,count+1);
   if(process.env.QA_SHOTS&&(w===390||w===1440))
    await p.getByRole('figure').screenshot({path:resolve(process.env.QA_SHOTS,'dtc-material-'+w+'.png')});
   const codeSection=p.getByRole('button',{name:'Коды',exact:true});
   if(await codeSection.count())await codeSection.click();else await p.getByText('Показать связанные коды',{exact:true}).click();
   const reverse=p.getByText(/QA1610 · QA-ECU1 · Стендовая ошибка/);
   await reverse.click();
   const reverseSections=p.locator('dl[aria-label="Подробности диагностики"]');
   assert.equal(await reverseSections.locator('dt').count(),7);
   assert.ok(await reverseSections.getByText('Тестовый сигнал отсутствует.',{exact:true}).isVisible());
   assert.ok(!(await reverseSections.innerText()).includes('STAND-INTERNAL-LOCATOR'));
   clientMode=true;const before=reads.length;
   await p.goto(base+'/?separate-role-session=1'+route,{waitUntil:'domcontentloaded'});
   await p.getByText('Нет доступа к этому разделу ТехБазы',{exact:true}).waitFor();
   assert.equal(reads.length,before,'wrong role must not request material or catalog');
   assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS exact code and ECU → lazy same-version diagram, wrong revision and role denied',w,h);
  }catch(e){console.error((await p.locator('main').innerText()).slice(0,3200));throw e;}finally{await c.close();}
 }
}finally{
 const i=TECHBASE_CATALOG.indexOf(pilot);
 if(i>=0)TECHBASE_CATALOG.splice(i,1);
 await browser?.close();
 await t.close();
}
