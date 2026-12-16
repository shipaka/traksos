import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_TCM_LAST_VALVES as cards} from '../server/src/domain/techbaseActros963TcmSingleValves.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-tcm-last-valve-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,10);
 assert.equal(new Set(cards.map(c=>c.id)).size,10);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial.placementSketch)).size,3);
 assert.deepEqual(cards.map(c=>c.id.slice(-6)),['14f6e3','14f6e4','14f6e5','15f6e3','15f6e4','15f6e5','17f6e3','17f6e5','18f6e3','18f6e5']);
 assert.ok(cards.find(c=>c.id.endsWith('-17f6e3')).illustratedMaterial.placementSketch.endsWith('-14'));
 assert.ok(cards.find(c=>c.id.endsWith('-15f6e3')).illustratedMaterial.placementSketch.endsWith('-12'));
 assert.ok(cards.find(c=>c.id.endsWith('-18f6e3')).illustratedMaterial.placementSketch.endsWith('-13'));
 assert.ok(cards.every(c=>!c.materialParameters&&!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,10);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,10);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.deepEqual(c.materialDiagnosticKey,{ecu:'A5',code:c.id.split('-').at(-1).toUpperCase()});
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
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · TCM 17F6E3/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · TCM 17F6E3/,includeHidden:true}).count(),0);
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
    const image=f.locator('svg[data-actros-tcm-valve-branch="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    if(i===0||c.id.endsWith('-01f5e3')||c.id.endsWith('-09f5e3')||c.id.endsWith('-0ef2e4')){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-actros-tcm-valve-branch]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    const prefix='actros-963-y900-air-';
    const branch=c.id.split('-').at(-1).slice(0,2);
    const routes={'14':'gate','15':'gear','17':'gate','18':'gate'};
    const backByNode={gear:['11F6E3','11F6E4','11F6E5','12F6E3','12F6E4','12F6E5','15F6E3','15F6E4','15F6E5'],
      gate:['13F6E3','13F6E4','13F6E5','14F6E3','14F6E4','14F6E5','17F6E3','17F6E5','18F6E3','18F6E5']};
    const node=routes[branch],target=prefix+node;
    const region=p.getByRole('region',{name:'Связанный узел отдельного клапана Y900'});
    assert.deepEqual(await region.getByRole('link').evaluateAll(a=>a.map(e=>e.getAttribute('href'))),['#/techbase/master/material/'+target+'/r1'],c.id);
    assert.equal(await region.getByText(/не ко всей ветви/).count(),1);
    const clipped=await image.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(node=>{
     const b=node.getBBox();return b.x<5||b.x+b.width>635;
    }).map(node=>node.textContent));
    assert.deepEqual(clipped,[],c.id);
    if(c.id.endsWith('e3')){
      const detail=await t.api('GET',dir+'/materials/'+target+'/r1?audience=master',undefined,master.token);
      assert.equal(detail.status,200,target);
      await region.getByRole('link').click();
      await p.getByRole('heading',{name:detail.body.title,exact:true}).waitFor();
      await p.getByRole('button',{name:'Показать связанные коды',exact:true}).click();
      const reverse=p.getByRole('list',{name:'Коды отдельных клапанов Y900'});await reverse.waitFor();
      assert.equal(await p.getByRole('list',{name:'Коды клапанов TCM Y900'}).count(),1);
      const code=c.id.split('-').at(-1).toUpperCase();
      const keys=(await reverse.getByRole('link').allTextContents()).map(s=>s.trim().split(' ')[1]);
      assert.deepEqual(keys,backByNode[node],node);
      await reverse.getByRole('link',{name:new RegExp(code)}).click();
      await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    }

   }
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   await form.getByLabel('Марка техники').fill('Mercedes-Benz');
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
   const input=form.getByLabel('Название, модель или система');
   const desired=p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · TCM 17F6E3/,includeHidden:true});
   const sample=[];
   for(const q of ['17F6E3','TCM 17F6E3','A5 17F6E3','17F6E3 / A5','A13 17F6E3']){
    await input.fill(q);
    const empty=p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false});
    await desired.or(empty).first().waitFor({state:'attached'});
    sample.push([q,await desired.count()]);
   }
   assert.deepEqual(sample.map(x=>x[1]),[1,1,1,1,0]);
   await input.fill('A5 00F6E3');
   await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · TCM 00F6E3/,includeHidden:true}).waitFor({state:'attached'});
   assert.equal(await desired.count(),0);
   for(const nonexistent of ['17F6E4','18F6E4','16F6E3']){
    await input.fill('A5 '+nonexistent);
    assert.equal(await p.getByRole('link',{name:new RegExp('TCM '+nonexistent),includeHidden:true}).count(),0);
   }
   for(const alias of ['14F6E3','13F6E3','12F6E3']){
    await input.fill('A5 '+alias);
    await p.getByRole('link',{name:new RegExp('TCM '+alias),includeHidden:true}).waitFor({state:'attached'});
   }
   await input.fill('A5 09F5E3');
   await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · TCM 09F5E3/,includeHidden:true}).waitFor({state:'attached'});
   await input.fill('A11 17F6E3');
   assert.equal(await desired.count(),0);
   await input.fill('A5 17F6E3');
   await form.getByLabel('Год выпуска',{exact:true}).fill('2010');
   assert.equal(await desired.count(),0);
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
   assert.equal(await desired.count(),0);
   console.log(w+'×'+h+' lookup '+JSON.stringify(sample));
   assert.deepEqual(errors,[]);
   console.log('PASS 10 final Y900 valve codes with exact controller and reciprocal notes at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
