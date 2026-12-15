import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_Y900_AIR as cards} from '../server/src/domain/techbaseActros963Y900Air.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-hvac-parts-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,10);
 assert.equal(new Set(cards.map(c=>c.id)).size,10);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial.placementSketch)).size,10);
 const by=(suffix)=>cards.find(c=>c.id==='actros-963-y900-air-'+suffix);
 assert.deepEqual(cards.flatMap(c=>c.materialParameters?.rows.map(r=>r.value)??[]).sort(),Array.from({length:13},(_,i)=>'y'+(i+1)).sort());
 assert.match(by('range').illustratedMaterial.notes.purpose,/y12 — втягивание, y13 — выдвижение/);
 assert.match(by('gate').illustratedMaterial.notes.purpose,/y10 — выдвижение, y11 — втягивание/);
 assert.match(by('protection').illustratedMaterial.notes.checks,/Не обходите защиту/);
 assert.ok(cards.every(c=>!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,10);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,10);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.ok(c.warning);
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
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · Y900 y1\/y2 · плавное сцепление/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · Y900 y1\/y2 · плавное сцепление/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const lookup=form.getByLabel('Название, модель или система');
    await lookup.fill(c.title.replace('Actros 963 · ',''));
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    const figureTitle=c.materialStructure.coverage.diagram==='functional'?'Схема связи':'Карта расположения';
    if(i===0||i===5){
      await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
      const options=p.locator('.techbase-tree-options');
      await options.getByRole('button',{name:c.system,exact:true}).click();
      await options.getByRole('button',{name:c.materialStructure.block.label,exact:true}).click();
      await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
      await options.getByRole('button',{name:'Диагностика',exact:true}).click();
      await options.getByRole('button',{name:i===0?c.title+' Применимость к 2013 году не подтверждена':c.title,exact:true}).click();
      const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
      await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
      await reader.getByRole('button',{name:'Схема',exact:true}).click();
      await reader.locator('svg[data-actros-y900-air="'+c.illustratedMaterial.placementSketch+'"]').waitFor();
      await reader.getByRole('figure').getByText(figureTitle,{exact:true}).waitFor();
      const note=reader.getByText('Функциональная карта. Трасса и распиновка не подтверждены.',{exact:true});
      assert.equal(await note.count(),c.materialStructure.coverage.diagram==='functional'?1:0,c.id);
      await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
      await reader.waitFor({state:'hidden'});
    }

    await cardLink.press('Enter');
    const scheme=p.getByRole('button',{name:'Схема',exact:true});
    if(await scheme.count())await scheme.click();
    const f=p.getByRole('figure');await f.waitFor();
    const image=f.locator('svg[data-actros-y900-air="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    await f.getByText(figureTitle,{exact:true}).waitFor();
    const outside=await image.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(node=>{
     const box=node.getBBox();return box.x<5||box.x+box.width>635;
    }).map(node=>node.textContent));
    assert.deepEqual(outside,[],c.id+' labels fit the SVG');
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    const params=p.getByRole('region',{name:'Подтверждённые характеристики'});
    for(const row of c.materialParameters?.rows??[])await params.getByText(row.value+' '+row.unit,{exact:true}).waitFor();
    assert.equal(await params.count(),c.materialParameters?1:0);
    const ports=p.getByRole('region',{name:'Пневмоподключения'});
    if(c.materialPneumaticPorts)assert.deepEqual(await ports.locator('dt').allTextContents(),['Порт 21','Порт 22','Порт 23']);
    else assert.equal(await ports.count(),0);
    if([0,2,4,6,7,9,11].includes(i)){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-y900-air]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    const linked=p.getByRole('region',{name:'Связанные ветви Y900'}).getByRole('link');
    assert.ok(await linked.count()>0);
    for(const href of await linked.evaluateAll(a=>a.map(e=>e.getAttribute('href')))){
     assert.match(href,/^#\/techbase\/master\/material\//);
     const id=href.split('/').at(-2);
     assert.equal((await t.api('GET',dir+'/materials/'+id+'/r1?audience=master',undefined,master.token)).status,200,id);
    }
    if(i===2){
     const a=p.getByRole('region',{name:'Связанные ветви Y900'}).getByRole('link',{name:'Y900 · общий вид позиционера',exact:true}); 
     const h=await a.getAttribute('href');
     const d=await t.api('GET',dir+'/materials/'+h.split('/').at(-2)+'/r1?audience=master',undefined,master.token);
     await a.click();
     await p.getByRole('heading',{name:d.body.title,exact:true}).waitFor();
     await p.goBack();await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    }

   }
   assert.deepEqual(errors,[]);
   console.log('PASS 10 PowerShift Y900 pneumatics diagrams, valve roles and references at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
