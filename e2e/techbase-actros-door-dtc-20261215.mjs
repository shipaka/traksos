import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_DOOR_DTC as cards} from '../server/src/domain/techbaseActros963DoorDtc.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-cgw-network-dtc-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,20);
 const lookup=(ecu,code)=>cards.find(c=>c.id.endsWith('-'+ecu+'-'+code));
 assert.match(lookup('a16','70f0e5').illustratedMaterial.notes.purpose,/не уточняет тип короткого/);
 assert.match(lookup('a17','70f0e5').illustratedMaterial.notes.purpose,/КЗ на массу/);
 assert.match(lookup('a16','40f0e3').title,/M3/);
 assert.match(lookup('a17','40f0e3').title,/M4/);
 assert.match(lookup('a16','54f0e4').title,/R904/);
 assert.match(lookup('a17','54f0e4').title,/R905/);
 assert.ok(cards.every(c=>!c.materialParameters&&!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,20);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,20);
 for(const c of found){
  assert.equal(c.url,undefined);
  const [,ecu,code]=c.id.match(/-(a1[67])-([0-9a-f]{6})$/);
  assert.deepEqual(c.materialDiagnosticKey,{ecu:ecu.toUpperCase(),code:code.toUpperCase()});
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
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A16 40F0E3/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A16 40F0E3/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const lookup=form.getByLabel('Название, модель или система');
    await lookup.fill(c.id.split('-').at(-1).toUpperCase());
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    await cardLink.press('Enter');
    const scheme=p.getByRole('button',{name:'Схема',exact:true});
    if(await scheme.count())await scheme.click();
    const f=p.getByRole('figure');await f.waitFor();
    const image=f.locator('svg[data-actros-door-dtc="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    if(c.id.endsWith('-70f0e5'))await image.getByText(c.id.includes('-a16-')?'Обрыв или КЗ':'Обрыв или КЗ на массу',{exact:true}).waitFor();
    assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    if(i===0||c.id.endsWith('-70f0e5')||c.id.endsWith('-a17-40f0e3')){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-door-dtc]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    const related=p.getByRole('region',{name:'Связанный дверной узел'}).getByRole('link');
    const code=c.id.split('-').at(-1),driver=c.id.includes('-a16-');
    const suffix=code.startsWith('40')?(driver?'m3':'m4'):code.startsWith('54')?'heater':code.startsWith('60')?'exit':driver?'a28':'a29';
    const target='actros-cab-door-'+suffix;
    assert.equal(await related.count(),1);
    assert.ok((await related.getAttribute('href')).includes(target+'/r1'));
    if(code==='40f0e3'||code==='54f0e4'||code==='60f0e5'||code==='70f0e5'){
      const path=dir+'/materials/'+target+'/r1';
      const detail=await t.api('GET',path+'?audience=master',undefined,master.token);
      assert.equal(detail.status,200);
      const response=p.waitForResponse(r=>new URL(r.url()).pathname===path&&r.status()===200);
      await related.click();
      await response;
      await p.getByRole('heading',{name:detail.body.title,exact:true}).waitFor();
      await p.getByRole('figure').locator('svg[data-actros-cab-door]').waitFor();
      await p.goBack();
      await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    }

   }
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   await form.getByLabel('Марка техники').fill('Mercedes-Benz');
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
   await form.getByLabel('Год выпуска',{exact:true}).fill('2013');
   const lookup=form.getByLabel('Название, модель или система');
   const a16=p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A16 40F0E3/,includeHidden:true});
   const a17=p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A17 40F0E3/,includeHidden:true});
   const empty=p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false});
   const sample=[];
   for(const q of ['40F0E3','A16 40F0E3','40F0E3 / A16','A17 40F0E3','40F0E3 / A17','A11 40F0E3']){
    await lookup.fill(q);
    await a16.or(a17).or(empty).first().waitFor({state:'attached'});
    sample.push([await a16.count(),await a17.count()]);
   }
   assert.deepEqual(sample,[[1,1],[1,0],[1,0],[0,1],[0,1],[0,0]]);
   console.log(w+'×'+h+' door lookup patterns: '+sample.length+' passed');
   const links={
    m3:['a16-40f0e3','a16-40f0e4','a16-40f0e5'],m4:['a17-40f0e3','a17-40f0e4','a17-40f0e5'],
    a28:['a16-70f0e5'],a29:['a17-70f0e5'],
    heater:['a16-54f0e3','a16-54f0e4','a16-54f0e5','a17-54f0e3','a17-54f0e4','a17-54f0e5'],
    exit:['a16-60f0e3','a16-60f0e4','a16-60f0e5','a17-60f0e3','a17-60f0e4','a17-60f0e5'],
   };
   for(const [key,expected] of Object.entries(links)){
    await p.goto(base+'/#/techbase/master/material/actros-cab-door-'+key+'/r1',{waitUntil:'domcontentloaded'});
    await p.locator('svg[data-actros-cab-door]').waitFor();
    await p.getByRole('button',{name:'Показать связанные коды',exact:true}).click();
    const list=p.getByRole('list',{name:'Точные дверные коды A16 и A17'});
    const anchors=list.getByRole('link');
    await list.waitFor();
    assert.deepEqual(await anchors.evaluateAll(a=>a.map(e=>e.getAttribute('href'))),expected.map(k=>'#/techbase/master/material/actros-door-dtc-'+k+'/r1'));
    for(const name of await anchors.allTextContents())assert.match(name,/A1[67]\s+[0-9A-F]{6}/);
    assert.equal(await p.getByText('Для этой версии нет подтверждённых связанных кодов.',{exact:true}).count(),0);
    const first=cards.find(c=>c.id.endsWith(expected[0]));
    assert.ok(first);
    await anchors.first().click();
    await p.getByRole('heading',{name:first.title,exact:true}).waitFor();
    await p.getByRole('region',{name:'Связанный дверной узел'}).getByRole('link').click();
    await p.locator('svg[data-actros-cab-door]').waitFor();
    assert.match(new URL(p.url()).hash,new RegExp('actros-cab-door-'+key+'/r1$'));
   }
   console.log(w+'×'+h+' door reverse links: 20 passed');
   assert.deepEqual(errors,[]);
   console.log('PASS 20 A16/A17 door codes, exact ECU scope and linked components at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
