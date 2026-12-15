import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_CLCS_PARTS as cards} from '../server/src/domain/techbaseActros963ClcsParts.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-clcs-parts-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
const expectedPorts={
 y20:['3','11','22','23'],
 y21:['1','3','21','22','23'],
 y21a:['11','22','23','25','26','27','31','32'],
};
try{
 assert.equal(cards.length,15);
 assert.equal(new Set(cards.map(c=>c.id)).size,15);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial.placementSketch)).size,15);
 const low=cards.find(c=>c.id.endsWith('-limit05')),high=cards.find(c=>c.id.endsWith('-limit8'));
 assert.deepEqual([low,high].map(c=>c.materialParameters.rows[0].value),['0,5','8,0']);
 assert.equal(cards.flatMap(c=>c.materialParameters?.rows??[]).length,2);
 assert.match(cards.find(c=>c.id.endsWith('-b27')).illustratedMaterial.notes.placement,/за передней осью/);
 assert.match(cards.find(c=>c.id.endsWith('-y21a')).warning,/трёхосная/);
 assert.match(cards.find(c=>c.id.endsWith('-y21')).warning,/двухосный/);
 assert.doesNotMatch(cards.find(c=>c.id.endsWith('-y18')).warning,/4×4/);
 assert.match(cards.find(c=>c.id.endsWith('-y14')).warning,/8×4 ENA/);
 for(const [key,expected] of Object.entries(expectedPorts)){
  const doc=cards.find(c=>c.id.endsWith('-'+key));
  assert.deepEqual(doc.materialPneumaticPorts.rows.map(r=>r.port),expected);
  assert.equal(doc.materialPneumaticPorts.version,'r1');
 }
 assert.ok(cards.every(c=>!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,15);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,15);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.ok(c.warning);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);assert.equal(c.materialParameters,undefined);assert.equal(c.materialPneumaticPorts,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/'+cards[0].id+'/r1?audience=master',undefined,client.token)).status,403);
 for(const key of Object.keys(expectedPorts)){
  const path=dir+'/materials/actros-963-clcs-part-'+key+'/r1';
  const exact=await t.api('GET',path+'?audience=master',undefined,master.token);
  assert.equal(exact.status,200);
  assert.deepEqual(exact.body.materialPneumaticPorts,cards.find(c=>c.id.endsWith('-'+key)).materialPneumaticPorts);
  assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
 }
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
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · B27 · высота передней оси/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · B27 · высота передней оси/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const lookup=form.getByLabel('Название, модель или система');
    await lookup.fill(c.title.replace('Actros 963 · ',''));
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    if(i===0){
      await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
      const options=p.locator('.techbase-tree-options');
      await options.getByRole('button',{name:c.system,exact:true}).click();
      await options.getByRole('button',{name:c.materialStructure.block.label,exact:true}).click();
      await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
      await options.getByRole('button',{name:'Диагностика',exact:true}).click();
      await options.getByRole('button',{name:c.title+' Применимость к 2013 году не подтверждена',exact:true}).click();
      const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
      await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
      await reader.getByRole('button',{name:'Схема',exact:true}).click();
      await reader.locator('svg[data-actros-clcs-part-sketch="'+c.illustratedMaterial.placementSketch+'"]').waitFor();
      await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
      await reader.waitFor({state:'hidden'});
    }

    const key=c.id.split('-').at(-1);
    if(Object.hasOwn(expectedPorts,key)){
     await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
     const options=p.locator('.techbase-tree-options');
     await options.getByRole('button',{name:c.system,exact:true}).click();
     await options.getByRole('button',{name:c.materialStructure.block.label,exact:true}).click();
     await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
     await options.getByRole('button',{name:'Диагностика',exact:true}).click();
     await options.getByRole('button',{name:c.title,exact:true}).click();
     const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
     const tab=reader.getByRole('button',{name:'Параметры',exact:true});
     await tab.waitFor();
     assert.equal(await tab.isEnabled(),true);
     await tab.click();
     const ports=reader.getByRole('region',{name:'Пневмоподключения'});
     await ports.waitFor();
     assert.deepEqual(await ports.locator('dt').allTextContents(),expectedPorts[key].map(port=>'Порт '+port));
     assert.deepEqual(await ports.locator('dd').allTextContents(),c.materialPneumaticPorts.rows.map(row=>row.purpose));
     assert.equal(await ports.evaluate(el=>el.scrollWidth<=el.clientWidth),true);
     const [label,purpose]=await ports.locator('dl>div').first().evaluate(row=>[...row.children].map(c=>c.getBoundingClientRect().top));
     assert.ok(Math.abs(label-purpose)<2,'port and purpose side by side');
     if(key==='y21a')await ports.getByText('Выпуск с ограничением остаточного давления 0,5 бар',{exact:true}).waitFor();
     assert.equal(await reader.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
     if(process.env.QA_SHOTS)await ports.screenshot({path:resolve(process.env.QA_SHOTS,'ports-'+key+'-'+w+'.png')});
     await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
     await reader.waitFor({state:'hidden'});
    }
    await cardLink.press('Enter');
    const scheme=p.getByRole('button',{name:'Схема',exact:true});
    if(await scheme.count())await scheme.click();
    const f=p.getByRole('figure');await f.waitFor();
    const image=f.locator('svg[data-actros-clcs-part-sketch="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    await f.getByText('Карта расположения',{exact:true}).waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    const params=p.getByRole('region',{name:'Подтверждённые характеристики'});
    for(const row of c.materialParameters?.rows??[])await params.getByText(row.value+' '+row.unit,{exact:true}).waitFor();
    assert.equal(await params.count(),c.materialParameters?1:0);
    if(Object.hasOwn(expectedPorts,key)){
     const ports=p.getByRole('region',{name:'Пневмоподключения'});
     await ports.waitFor();
     assert.deepEqual(await ports.locator('dt').allTextContents(),expectedPorts[key].map(port=>'Порт '+port));
    }else assert.equal(await p.getByRole('region',{name:'Пневмоподключения'}).count(),0);
    if(i===0||c.id.endsWith('-y21a')||c.id.endsWith('-limit05')||c.id.endsWith('-y18')){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-clcs-part-sketch]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS 15 Actros BM963 CLCS components and exact fit variants at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
