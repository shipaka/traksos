import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_OM471_EATU as cards} from '../server/src/domain/techbaseActros963Eatu.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-om471-eatu-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const zones={b38:'Сторона выхода сажевого фильтра',b67:'Вход потока в DOC',b68:'Верхняя ветвь DOC',b69:'Нижняя ветвь DOC',b70:'Выход газов из DPF',b73:'После блока SCR',b74:'Бак AdBlue',y627:'Клапан подачи ОЖ',r6:'Возвратная линия',r7:'Всасывающая линия',r8:'Напорная линия'};
 for(const c of cards){
   const code=c.id.split('-').at(-1);
   assert.ok(code in zones);assert.match(c.warning,/M5Z Euro VI/);
   assert.deepEqual(c.materialParameters?.rows.map(r=>r.value),code==='y627'?['около 8','65']:undefined);
   assert.equal(c.illustratedMaterial.part,undefined);
   assert.equal(c.materialStructure.coverage.location,code==='b38'?'unconfirmed':'confirmed');
   if(code==='b38')assert.equal(c.materialStructure.coverage.diagram,'functional');
 }
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,11);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,11);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/OM471.9.*M5Z.*09\/2011/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);assert.equal(c.materialParameters,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/'+cards[0].id+'/r1?audience=master',undefined,client.token)).status,403);
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await context.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await context.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     reads.push(a);const res=await t.api('GET',a+u.search,undefined,master.token);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));

   for(const [i,c] of cards.entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(i===0){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · (B38|B67|B68|B69|B70|B73|B74|Y627|R6|R7|R8)/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · (B38|B67|B68|B69|B70|B73|B74|Y627|R6|R7|R8)/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    await cardLink.press('Enter');
    const scheme=p.getByRole('button',{name:'Схема',exact:true});
    if(await scheme.count())await scheme.click();
    const f=p.getByRole('figure');await f.waitFor();
    const code=c.id.split('-').at(-1);
    const alt='Actros M5Z · '+code.toUpperCase()+' · '+zones[code];
    await f.getByRole('img',{name:alt,exact:true}).waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    await f.getByText(/Не монтаж, номера контактов/).waitFor();
    const params=p.getByRole('region',{name:'Подтверждённые характеристики'});
    for(const row of c.materialParameters?.rows??[]){
      await params.getByText(row.label,{exact:true}).waitFor();
      await params.getByText(row.value+' '+row.unit,{exact:true}).waitFor();
      await params.getByText(row.condition,{exact:true}).waitFor();
    }
    if(!c.materialParameters)assert.equal(await params.count(),0);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390&&[0,2,3,6,7,8].includes(i)){
      await f.getByRole('img',{name:alt}).screenshot({path:resolve(process.env.QA_SHOTS,code+'-inline.png')});
      await p.getByRole('button',{name:'Увеличить схему',exact:true}).click();
      const dlg=p.getByRole('dialog',{name:'Увеличенная схема'});
      await dlg.getByRole('img',{name:alt}).screenshot({path:resolve(process.env.QA_SHOTS,code+'.png')});
      await dlg.getByRole('button',{name:'Назад к схеме'}).click();
      await dlg.waitFor({state:'hidden'});
    }

   }
   // The drawing locates the pressure tap, not the sensor housing. Preserve both
   // the useful drawing and the boundary of what was actually verified.
   for(const code of ['b38','b67']){
    const c=cards.find(card=>card.id.endsWith('-'+code));
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    await form.getByLabel('Год выпуска',{exact:true}).fill('2013');
    await form.getByLabel('Название, модель или система').fill(c.title.split(': ').at(-1));
    await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
    const options=p.locator('.techbase-tree-options');
    for(const label of [c.system,c.materialStructure.block.label,c.materialStructure.component.label,'Диагностика']){
      await options.getByRole('button',{name:label,exact:true}).click();
    }
    await options.getByRole('button',{name:c.title,exact:false}).click();
    const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    const location=reader.getByRole('button',{name:'Расположение',exact:true});
    assert.equal(await location.isDisabled(),code==='b38');
    if(code==='b38'){
      await reader.getByText(/Подтверждённых данных пока нет: расположение/).waitFor();
      await reader.getByRole('button',{name:'Схема',exact:true}).click();
      await reader.getByText('Функциональная карта. Трасса и распиновка не подтверждены.',{exact:true}).waitFor();
      const f=reader.getByRole('figure');
      await f.getByText(/Показана точка отбора давления за DPF. Место корпуса датчика не подтверждено/).waitFor();
      await f.getByRole('img',{name:'Actros M5Z · B38 · '+zones.b38,exact:true}).waitFor();
      if(process.env.QA_SHOTS&&w===390)await reader.screenshot({path:resolve(process.env.QA_SHOTS,'b38-hierarchy.png')});
    }else{
      await location.click();
      await reader.getByRole('region',{name:'Расположение узла'}).getByText(/До окислительного катализатора/).waitFor();
    }
   }
   assert.deepEqual(errors,[]);
   console.log('PASS 11 OM471.9 M5Z EATU cards with scoped maps at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
