import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_IAC_DTC as cards} from '../server/src/domain/techbaseActros963IacDtc.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-iac-dtc-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,16);
 const lookup=(code)=>cards.find(c=>c.id.endsWith('-'+code));
 assert.match(lookup('00f0e3').title,/A41 b1/);
 assert.match(lookup('01f0e4').title,/B908/);
 assert.match(lookup('02f0e3').title,/B909/);
 assert.match(lookup('21f0e3').title,/Y27/);
 assert.match(lookup('22f0e3').title,/A41 m1/);
 assert.match(lookup('23f0e3').title,/M904.*Обрыв или КЗ на массу/);
 assert.match(lookup('30f0e4').title,/Пониженное напряжение/);
 assert.ok(cards.every(c=>/A14 IAC/.test(c.warning)));
 assert.ok(cards.every(c=>!c.materialParameters&&!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,16);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,16);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.ok(c.warning);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.deepEqual(c.materialDiagnosticKey,{ecu:'A14',code:c.id.split('-').at(-1).toUpperCase()});assert.equal(c.illustratedMaterial,undefined);assert.equal(c.materialParameters,undefined);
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
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · IAC 00F0E3/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · IAC 00F0E3/,includeHidden:true}).count(),0);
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
    const image=f.locator('svg[data-actros-iac-dtc="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    await image.getByText(c.illustratedMaterial.path[2],{exact:true}).waitFor();
    assert.ok(await image.evaluate(svg=>[...svg.querySelectorAll('text')].every(node=>{
     const box=node.getBBox();return box.x>=5&&box.x+box.width<=635;
    })),'all labels fit the SVG');
    assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    if([0,2,4,6,8,10,12,14].includes(i)){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-iac-dtc]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    const related=p.getByRole('region',{name:'Связанный узел D6H'});
    const code=c.id.split('-').at(-1),stem=code.slice(0,2);
    const target={'00':'actros-963-climate-aux-a41b1','01':'actros-963-climate-aux-b908',
      '02':'actros-963-climate-aux-b909','20':'actros-963-climate-aux-a41y1','21':'actros-963-hvac-part-d6h-y27',
      '22':'actros-963-climate-aux-a41m1','23':'actros-963-climate-aux-m904','30':'actros-963-climate-aux-a14'}[stem];
    const actual=await related.getByRole('link').evaluateAll(nodes=>nodes.map(x=>x.getAttribute('href')));
    assert.deepEqual(actual,['#/techbase/master/material/'+target+'/r1']);
    if(i%2===0){
      const path=dir+'/materials/'+target+'/r1',detail=await t.api('GET',path+'?audience=master',undefined,master.token);
      assert.equal(detail.status,200);
      await related.getByRole('link').click();
      await p.getByRole('heading',{name:detail.body.title,exact:true}).waitFor();
      const extra=p.waitForResponse(r=>new URL(r.url()).pathname===path+'/codes'&&r.status()===200);
      await p.getByRole('button',{name:'Показать связанные коды',exact:true}).click();
      const reverse=p.getByRole('list',{name:'Точные коды IAC A14'});
      await extra;await reverse.waitFor();
      assert.equal(await reverse.getByRole('link').count(),2);
      assert.equal(await p.getByText('Для этой версии нет подтверждённых связанных кодов.',{exact:true}).count(),0);
      if(stem==='21')assert.equal(await reverse.getByRole('link',{name:/HVAC|Y40/}).count(),0);
      await reverse.getByRole('link',{name:new RegExp(code.toUpperCase())}).click();
      await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    }

   }
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   await form.getByLabel('Марка техники').fill('Mercedes-Benz');
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
   const input=form.getByLabel('Название, модель или система');
   const names={
    iac:/Открыть иллюстрацию: Actros 963 · IAC 21F0E3: Y27/,
    hvac:/Открыть иллюстрацию: Actros 963 · HVAC 21F0E3: Y40/,
   };
   const rows=(key)=>p.getByRole('link',{name:names[key],includeHidden:true});
   const expected=[
    ['21F0E3',1,1],['IAC 21F0E3',1,0],['HVAC 21F0E3',0,1],
    ['A14 21F0E3',1,0],['A12b 21F0E3',0,1],['21f0e3 / a14',1,0],
   ];
   for(const [query,nIac,nHvac] of expected){
    await input.fill(query);
    if(nIac)await rows('iac').waitFor({state:'attached'});
    if(nHvac)await rows('hvac').waitFor({state:'attached'});
    assert.equal(await rows('iac').count(),nIac,query);
    assert.equal(await rows('hvac').count(),nHvac,query);
   }
   await input.fill('A14 31F0E2');
   await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
   assert.equal(await p.locator('details.techbase-system').count(),0);
   await input.fill('A12b 31F0E2');
   await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · HVAC 31F0E2: B928/,includeHidden:true}).waitFor({state:'attached'});
   await input.fill('A12b 00F0E3');
   await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · HVAC 00F0E3: B929/,includeHidden:true}).waitFor({state:'attached'});
   await input.fill('A14 21F0E3');
   const group=p.locator('details.techbase-system').filter({has:rows('iac')});
   await group.waitFor();
   if(await group.getAttribute('open')===null)await group.locator('summary').first().press('Enter');
   if(w===390&&process.env.QA_SHOTS)await group.screenshot({path:resolve(process.env.QA_SHOTS,'search-a14-exact-result.png')});
   await rows('iac').press('Enter');
   await p.getByRole('heading',{name:/^Actros 963 · IAC 21F0E3: Y27/}).waitFor();
   assert.deepEqual(errors,[]);
   console.log('PASS 16 IAC A14 D6H codes and reciprocal links, qualified search and no collision with A12b at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
