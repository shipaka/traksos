import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {dtcRevision} from '../server/src/domain/sharedDtcCatalog.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const base='http://techbase-folders-stand.invalid',root=resolve('web/dist'),assets=resolve('web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const t=await setup();let browser;
try{
 const master=await t.login('+79997623388','master');
 for(const [protocol,ecu,code,year] of [['J1939','QA-A','84:2',2023],['J1939','QA-B','84:9',2024],['OEM','QA-C','84:2',2023],['J1939','QA-D','840:2',2023]]){
  const a={id:ecu+'-test',vehicle_kind:'truck',vehicle_make:'Ford Trucks',vehicle_model:'F-LINE',generation:'',
    year_from:year,year_to:year,component_variant:'',system_name:'QA EBS',evidence_url:'https://example.invalid/test-evidence'};
  const d={protocol,make:'QA-FORD',ecu,code,title_en:'QA '+ecu,title_ru:null,detail_en:null,detail_ru:null,
   source_url:'https://example.invalid/testing',source_license:'test',review_state:'approved',applicability:[a]};
  const key=[protocol,d.make,ecu,code];
  await t.db.query(`insert into diagnostic_codes(protocol,make,ecu,code,title_en,source_url,source_license,review_state)
    values($1,$2,$3,$4,$5,$6,$7,$8)`,[...key,d.title_en,d.source_url,d.source_license,d.review_state]);
  await t.db.query(`insert into diagnostic_code_applicability(id,protocol,make,ecu,code,vehicle_kind,vehicle_make,vehicle_model,year_from,year_to,system_name,evidence_url)
    values($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,[a.id,...key,a.vehicle_kind,a.vehicle_make,a.vehicle_model,year,year,a.system_name,a.evidence_url]);
  await t.db.query(`insert into diagnostic_code_publication(protocol,make,ecu,code,content_sha256,audience,permission_basis)
    values($1,$2,$3,$4,$5,'master','test')`,[...key,dtcRevision(d)]);
 }
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
 for(const [width,height] of [[1440,900],[390,844],[320,568]]){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   let materialsMode='unavailable',materialRequests=0,releasePartial;
   const holdPartial=new Promise(done=>{releasePartial=done;});
   let structureRequests=0,releaseStructure,structureStarted;
   const holdStructure=new Promise(done=>{releaseStructure=done;});
   const structureRetryStarted=new Promise(done=>{structureStarted=done;});
   await c.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true}});
    if(a==='/api/techbase'||a.startsWith('/api/techbase/')){
     if(a==='/api/techbase/structure'){
      structureRequests++;
      if(structureRequests===1){
       reads.push([a,503,u.searchParams]);
       return r.fulfill({status:503,json:{error:'qa-structure-unavailable',message:'Временная недоступность структуры'}});
      }
      if(structureRequests===2){structureStarted();await holdStructure;}
     }
     if(a==='/api/techbase'){
      materialRequests++;
      if(materialsMode==='volvo-fallback'){reads.push([a,200,u.searchParams]);return r.fulfill({json:{audiences:['driver','master'],documents:[]}});}
      if(materialsMode==='unavailable'){
       reads.push([a,503,u.searchParams]);return r.fulfill({status:503,json:{error:'Временная недоступность каталога'}});
      }
      if(materialsMode==='partial'){
       await holdPartial;
       const res=await t.api('GET',a+u.search,undefined,master.token);reads.push([a,res.status,u.searchParams]);
       return r.fulfill({status:res.status,json:{...res.body,documents:[...res.body.documents,null]}});
      }
     }

     const res=await t.api('GET',a+u.search,undefined,master.token);reads.push([a,res.status,u.searchParams]);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
      const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
      try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
   await p.goto(base+'/#/techbase/master');
   const pasteOverflowYear=async field=>{
    await field.fill('');await field.focus();
    await p.keyboard.insertText('20130');
    assert.equal(await field.inputValue(),'20130','a five-digit paste must not become the real year 2013');
    assert.equal(await field.getAttribute('aria-invalid'),'true');
   };
   const listYear=p.getByRole('textbox',{name:'Год выпуска',exact:true});
   await pasteOverflowYear(listYear);
   await p.getByText('Введите четырёхзначный год от 1900 до 2100; пока год не применён.',{exact:true}).waitFor();
   await listYear.fill('');
   await p.getByRole('button',{name:'Структура техники',exact:true}).click();
   const tree=p.getByRole('region',{name:'Структура каталога техники'});
   const button=name=>tree.getByRole('button',{name,exact:true});
   const follow=async names=>{for(const n of names)await button(n).click();};
   await tree.getByRole('alert').getByText('Временная недоступность структуры',{exact:true}).waitFor();
   const retryStructure=button('Повторить загрузку структуры');
   await retryStructure.press('Enter');
   const pendingStructure=button('Структура загружается…');
   await pendingStructure.waitFor();
   await structureRetryStarted;
   assert.equal(await pendingStructure.getAttribute('aria-disabled'),'true');
   assert.equal(await pendingStructure.evaluate(el=>document.activeElement===el),true);
   await pendingStructure.press('Enter');
   assert.equal(structureRequests,2);
   releaseStructure();
   await p.waitForFunction(()=>document.activeElement?.textContent==='Тип техники');
   await button('Грузовики').waitFor();
   assert.equal(structureRequests,2);
   console.log('PASS',width,'structure retry preserves keyboard focus and avoids duplicate reads');
   await follow(['Грузовики','МАЗ','5440С5','Электрика и питание','АКБ и выключатель питания','Батареи','Проверки и ремонт']);
   const empty='В этом разделе пока нет подтверждённых материалов.';
   const year=tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'});
   await year.fill('2020');
   await tree.getByRole('alert').getByText('Не удалось загрузить карточки раздела.',{exact:true}).waitFor();
   assert.equal(await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).count(),0);
   const retry=button('Повторить загрузку карточек');
   materialsMode='partial';
   await retry.press('Enter');
   const pending=button('Карточки загружаются…');
   await pending.waitFor();
   assert.equal(await pending.getAttribute('aria-disabled'),'true');
   await tree.getByRole('status').getByText('Загружаем карточки раздела…',{exact:true}).waitFor();
   assert.equal(await tree.getByText(empty,{exact:true}).count(),0);
   await pending.press('Enter');
   assert.equal(materialRequests,2);
   releasePartial();
   await tree.getByRole('alert').getByText('Карточки раздела загружены не полностью.',{exact:true}).waitFor();
   assert.equal(await year.inputValue(),'2020');
   const storedBattery=button('МАЗ-5440С5/С9 · Стартерные батареи в контейнере');
   assert.equal(await tree.getByText(empty,{exact:true}).count(),0);
   assert.equal(await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).count(),0);
   materialsMode='ready';
   await retry.press('Enter');
   await p.waitForFunction(()=>document.activeElement?.textContent==='Материалы раздела');
   assert.equal(await year.inputValue(),'2020');
   assert.equal(materialRequests,3);
   // All dates remain unconfirmed for this exact legacy battery reference.
   // The keyboard action removes itself, so return focus to the retained field.
   await button('Показать без фильтра по году').press('Enter');
   assert.equal(await year.inputValue(),'');
   assert.ok(await year.evaluate(el=>document.activeElement===el),'keyboard clear restores year field focus');
   await year.fill('2020');
   await year.fill('');
   await storedBattery.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/maz-5440-s-battery-pair/r1'&&s===200));
   console.log('PASS',width,'503, pending, partial and true ready remain distinct; exact card, year and focus recover');
   await follow(['Структура','Грузовики','Scania','R420','Трансмиссия','GMS · управление КПП','Контроллеры','Коды ошибок']);
   await tree.getByRole('status').getByText('В этом разделе пока нет подтверждённых материалов.',{exact:true}).waitFor();
   assert.equal(reads.filter(([a])=>a.startsWith('/api/techbase/materials/')).length,1);
   await follow(['Структура','Грузовики','МАЗ','5440С5','Электрика и питание','АКБ и выключатель питания','Батареи','Проверки и ремонт']);
   const battery=button('МАЗ-5440С5/С9 · Стартерные батареи в контейнере');
   await battery.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/maz-5440-s-battery-pair/r1'&&s===200));
   await button('К материалам раздела').click();
   await battery.waitFor();
   await p.waitForFunction(()=>document.activeElement?.textContent?.includes('Стартерные батареи в контейнере'));
   await follow(['Структура','Грузовики','Mercedes-Benz','Actros MP4','Кабина и кузов','Двери, стеклоочистители и кабина','A16 · дверь водителя','Коды ошибок']);
   await tree.getByText('Общий поиск охватывает все блоки выбранной модели. Проверьте прежний код или оставьте поле пустым, чтобы посмотреть коды модели. Запрос отправляется после нажатия кнопки поиска.',{exact:true}).waitFor();
   assert.ok(await button('Поиск кодов по этой модели').isVisible());
   const localCode=tree.getByRole('textbox',{name:'Код в выбранном блоке'});
   await localCode.fill('FFFFFFF');
   await tree.getByText('В выбранном блоке совпадений нет.',{exact:true}).waitFor();
   await button('Сбросить код').press('Enter');
   assert.equal(await localCode.inputValue(),'');
   assert.ok(await localCode.evaluate(el=>document.activeElement===el),'keyboard clear restores local code field focus');
   assert.equal(await button('Сбросить код').count(),0);
   await localCode.fill('40 f0 e3');
   const code=tree.getByRole('button',{name:/A16 40F0E3/});
   await code.waitFor();
   assert.equal(await tree.getByRole('button',{name:/A17 40F0E3/}).count(),0);
   await pasteOverflowYear(tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}));
   const yearError=tree.getByRole('alert').getByText('Укажите четырёхзначный год или оставьте поле пустым.',{exact:true});
   await yearError.waitFor();
   const errorId=await yearError.getAttribute('id');
   assert.ok(errorId,'invalid-year alert must have a stable association');
   assert.equal(await year.getAttribute('aria-describedby'),errorId);
   assert.equal(await code.count(),0);
   await tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}).fill('2008');
   assert.equal(await year.getAttribute('aria-describedby'),null);
   await tree.getByText('Нет подтверждённых материалов для этого года.',{exact:true}).waitFor();
   assert.equal(await code.count(),0);
   await tree.getByRole('textbox',{name:'Год выпуска для проверки применимости'}).fill('');
   await code.click();
   await tree.getByRole('button',{name:'Схема',exact:true}).click();
   await tree.getByRole('figure').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/actros-door-dtc-a16-40f0e3/r1'&&s===200));
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   const crumbs=tree.getByRole('navigation',{name:'Путь в структуре ТехБазы'}).getByRole('button');
   const originalCrumbs=await crumbs.allTextContents();
   assert.equal(originalCrumbs.length,8);
   const related=tree.getByRole('region',{name:'Связанный дверной узел'}).getByRole('link');
   assert.equal(await related.getAttribute('href'),'#/techbase/master/material/actros-cab-door-m3/r1');
   const targetRead=p.waitForResponse(response=>new URL(response.url()).pathname==='/api/techbase/materials/actros-cab-door-m3/r1'&&response.status()===200);
   await related.click();
   await p.waitForURL('**/#/techbase/master/material/actros-cab-door-m3/r1');
   await targetRead;
   await p.locator('main.techbase-page > article.techbase-document').waitFor();
   assert.ok(reads.some(([a,s])=>a==='/api/techbase/materials/actros-cab-door-m3/r1'&&s===200));
   await p.goBack();
   await tree.waitFor();await tree.getByRole('figure').waitFor();
   assert.deepEqual(await crumbs.allTextContents(),originalCrumbs);
   assert.equal(await tree.getByRole('button',{name:'Схема',exact:true}).getAttribute('aria-pressed'),'true');
   console.log('PASS',width,'embedded TechBase related material Back restores exact folder and section');
   await button('К материалам раздела').click();
   assert.equal(await localCode.inputValue(),'40 f0 e3');
   await follow(['Кабина и кузов','Отопление и климат','A12b · HVAC','Коды ошибок']);
   assert.equal(await localCode.inputValue(),'');
   await localCode.fill('31f0e2');
   await tree.getByRole('button',{name:/HVAC 31F0E2/}).waitFor();
   assert.equal(await tree.getByRole('button',{name:/ITH 31F0E2/}).count(),0);
   await follow(['Отопление и климат','A13 · ITH','Коды ошибок']);
   assert.equal(await localCode.inputValue(),'');
   await localCode.fill('31f0e2');
   await tree.getByRole('button',{name:/ITH 31F0E2/}).waitFor();
   assert.equal(await tree.getByRole('button',{name:/HVAC 31F0E2/}).count(),0);
   await follow(['Структура','Грузовики','ГАЗ','Валдай 8','Обслуживание и эксплуатация','Общие процедуры','Материалы блока','Проверки и ремонт']);
   await button('Валдай 8 · выбор семейства').click();
   await tree.getByText('Справка для выбора семейства. Не подтверждает год выпуска, VIN-применимость или совместимость запчастей и диагностики. Только грузовые исполнения.',{exact:true}).waitFor();
   assert.ok(await tree.getByRole('button',{name:'Расположение',exact:true}).isDisabled());
   assert.ok(await tree.getByRole('button',{name:'Параметры',exact:true}).isDisabled());
   assert.equal(await tree.getByRole('button',{name:'Схема',exact:true}).count(),0);
   await tree.getByRole('button',{name:'Идентификация',exact:true}).click();
   await tree.getByText('Карта идентификации',{exact:true}).waitFor();
   await tree.getByRole('list',{name:'Шаги идентификации'}).waitFor();
   assert.equal(await tree.getByText('Схема связи',{exact:true}).count(),0);
   console.log('PASS',width,'family identity label rather than wiring diagram (embedded)');
   await p.getByRole('navigation',{name:'Разделы ТехБазы'}).getByRole('button',{name:'Коды',exact:true}).click();
   const dtc=p.getByRole('region',{name:'Коды неисправностей'});
   const lastSearch=()=>reads.filter(([a])=>a==='/api/techbase/dtc').at(-1)?.[2];
   const record=code=>dtc.getByRole('heading',{name:new RegExp('^'+code+' —')});
   const find=dtc.getByRole('button',{name:'Найти расшифровку',exact:true});
   const mode=dtc.getByRole('combobox',{name:'Формат поиска кода'});
   const spn=dtc.getByRole('textbox',{name:'SPN',exact:true});
   const fmi=dtc.getByRole('textbox',{name:/^FMI/});
   await mode.selectOption('spn');
   await spn.fill('000084');
   assert.equal(lastSearch(),undefined);
   // Desktop keyboard and actual pointer on the compact layouts.
   if(width===1440)await spn.press('Enter');else await find.click();
   await dtc.getByRole('heading',{name:'Найдено: 2',exact:true}).waitFor();
   assert.equal(lastSearch().get('spn'),'84');
   assert.equal(lastSearch().has('fmi'),false);
   assert.equal(lastSearch().has('code'),false);
   assert.equal(await record('84:2').count(),1);
   assert.equal(await record('84:9').count(),1);
   assert.equal(await record('840:2').count(),0);
   assert.equal(await dtc.getByText('OEM · QA-FORD · QA-C',{exact:true}).count(),0);
   const blocks=dtc.getByRole('combobox',{name:'Система / электронный блок'});
   const aGroup=await blocks.locator('option').filter({hasText:'QA-A'}).getAttribute('value');
   await blocks.selectOption(aGroup);
   await dtc.getByRole('heading',{name:'Найдено: 1',exact:true}).waitFor();
   assert.equal(lastSearch().get('group'),aGroup);
   assert.equal(lastSearch().get('spn'),'84');
   await fmi.fill('32');
   assert.ok(await find.isDisabled());
   assert.equal(await record('84:2').count(),0);
   await fmi.fill('02');
   await find.click();
   await dtc.getByRole('heading',{name:'Найдено: 1',exact:true}).waitFor();
   assert.equal(lastSearch().get('code'),'84:2');
   assert.equal(lastSearch().get('protocol'),'J1939');
   assert.equal(lastSearch().has('group'),false);
   await dtc.getByRole('checkbox',{name:'Поиск по модели техники'}).check();
   await dtc.getByRole('combobox',{name:'Марка',exact:true}).fill('Ford Trucks');
   await dtc.getByRole('combobox',{name:'Модель',exact:true}).fill('F-LINE');
   const dtcYear=dtc.getByRole('textbox',{name:'Год выпуска',exact:true});
   await pasteOverflowYear(dtcYear);
   assert.equal(await find.isDisabled(),true);
   const beforeYear=reads.filter(([a])=>a==='/api/techbase/dtc').length;
   await dtcYear.press('Enter');
   assert.equal(reads.filter(([a])=>a==='/api/techbase/dtc').length,beforeYear);
   await dtc.getByRole('textbox',{name:'Год выпуска',exact:true}).fill('2024');
   await find.click();
   await dtc.getByRole('heading',{name:'Найдено: 0',exact:true}).waitFor();
   await dtc.getByRole('textbox',{name:'Год выпуска',exact:true}).fill('2023');
   await find.click();
   await dtc.getByRole('heading',{name:'Найдено: 1',exact:true}).waitFor();
   assert.equal(lastSearch().get('year'),'2023');
   await mode.selectOption('exact');
   await dtc.getByRole('textbox',{name:'Код ошибки',exact:true}).fill('84:2');
   await dtc.getByRole('checkbox',{name:'Поиск по модели техники'}).uncheck();
   await find.click();
   await dtc.getByRole('heading',{name:'Найдено: 2',exact:true}).waitFor();
   assert.equal(lastSearch().get('code'),'84:2');
   assert.equal(lastSearch().has('spn'),false);
   assert.equal(lastSearch().has('protocol'),false);
   assert.equal(await dtc.getByText('OEM · QA-FORD · QA-C',{exact:true}).count(),1);
   assert.equal(await dtc.locator('a[href^="https://example.invalid"]').count(),0);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   const standalone=await c.newPage();standalone.on('pageerror',e=>errors.push(e.message));standalone.setDefaultTimeout(8000);
   try{
    const identityRead=standalone.waitForResponse(response=>new URL(response.url()).pathname==='/api/techbase/materials/gaz-valdai-8-identity/r1'&&response.status()===200);
    await standalone.goto(base+'/#/techbase/master/material/gaz-valdai-8-identity/r1');
    await identityRead;
    const identityDocument=standalone.locator('main.techbase-page > article.techbase-document');
    await identityDocument.getByText('Карта идентификации',{exact:true}).waitFor();
    await identityDocument.getByRole('list',{name:'Шаги идентификации'}).waitFor();
    assert.equal(await identityDocument.getByText('Схема связи',{exact:true}).count(),0);
    console.log('PASS',width,'family identity label rather than wiring diagram (standalone)');
   }finally{await standalone.close();}
   await p.getByRole('navigation',{name:'Разделы ТехБазы'}).getByRole('button',{name:'По модели',exact:true}).click();
   const filters=p.getByRole('region',{name:'Поиск технических материалов'});
   await filters.getByLabel('Марка техники',{exact:true}).fill('ГАЗ');
   const manualModel=filters.getByLabel('Модель',{exact:true});
   await manualModel.fill('Valdai 8');
   await p.getByRole('heading',{name:'Валдай 8 · выбор семейства',exact:true}).waitFor();
   assert.equal(await p.getByRole('heading',{name:'Валдай 45 · выбор семейства',exact:true}).count(),0);
   await manualModel.fill('Valdai 45 PRO');
   await p.getByRole('heading',{name:'Валдай 45 PRO · выбор семейства',exact:true}).waitFor();
   assert.equal(await p.getByRole('heading',{name:'Валдай 45 · выбор семейства',exact:true}).count(),0);
   await manualModel.fill('Valdai 8 PRO');
   await p.getByText('Для выбранных условий пока нет подтверждённых материалов. Мы не показываем схемы другой машины как подходящие.',{exact:true}).waitFor();
   assert.equal(await p.getByRole('heading',{name:'Валдай 8 · выбор семейства',exact:true}).count(),0);
   console.log('PASS',width,'manual exact family alias matches only its reference');
   await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
   await tree.waitFor({state:'detached'});
   assert.deepEqual(errors,[]);
   console.log('PASS',width,'Scania, MAZ and Actros folders; real Ford fixture SPN/FMI, group, year, exact protocol separation and session');
   materialsMode='volvo-fallback';
   await p.reload();
   await p.getByRole('heading',{name:'ТехБаза мастера',exact:true}).waitFor();
   await p.getByRole('link',{name:'Для мастера',exact:true}).waitFor();
   const fallbackFilters=p.getByRole('region',{name:'Поиск технических материалов'});
   // Native SELECT labels include their option text in Playwright getByLabel.
   const selectField=caption=>fallbackFilters.locator('label').filter({has:p.locator('b').filter({hasText:new RegExp('^'+caption+'$')})}).locator('select');
   const kindField=selectField('Раздел техники');
   const makeField=fallbackFilters.getByLabel('Марка техники',{exact:true});
   const modelField=fallbackFilters.getByLabel('Модель',{exact:true});
   const yearField=fallbackFilters.getByLabel('Год выпуска',{exact:true});
   const typeField=selectField('Тип материала');
   await kindField.selectOption('truck');
   await makeField.fill('Volvo');
   await modelField.fill('FH (4)');
   await yearField.fill('2020');
   await typeField.selectOption('wiring');
   await p.getByRole('link',{name:'откройте раздел водителя',exact:true}).press('Enter');
   await p.getByRole('heading',{name:'ТехБаза водителя',exact:true}).waitFor();
   await p.getByRole('link',{name:'Для водителя',exact:true}).waitFor();
   assert.deepEqual(await Promise.all([kindField,makeField,modelField,yearField,typeField].map(field=>field.inputValue())),['truck','Volvo','FH (4)','2020','']);
   assert.deepEqual(errors,[]);
   console.log('PASS',width,'Volvo empty list fallback transfers exact vehicle filters, not document type');
  }finally{await c.close();}
 }
}finally{await browser?.close();await t.close();}
