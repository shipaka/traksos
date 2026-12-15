import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_CLCS_VALVE_DTC as cards} from '../server/src/domain/techbaseActros963ClcsValveDtc.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-clcs-valve-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,18);
 assert.equal(new Set(cards.map(c=>c.id)).size,18);
 assert.equal(cards.filter(c=>/вариантов: Y21 у двухосной или Y21a/.test(c.warning)).length,9);
 assert.equal(cards.filter(c=>/Только Y21a/.test(c.warning)).length,6);
 assert.equal(cards.filter(c=>/Только передний Y20/.test(c.warning)).length,3);
 assert.match(cards.find(c=>c.id.endsWith('-2af3e3')).illustratedMaterial.notes.purpose,/Левая сторона/);
 assert.match(cards.find(c=>c.id.endsWith('-2bf3e3')).illustratedMaterial.notes.purpose,/Правая сторона/);
 assert.match(cards.find(c=>c.id.endsWith('-34f3e5')).illustratedMaterial.notes.purpose,/Опускание/);
 assert.ok(cards.every(c=>!c.materialParameters&&!c.illustratedMaterial.part&&!c.url&&c.illustratedMaterial.notes.checks.length<=350));
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,18);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,18);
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
   const checkedReverse=new Set();
   const expected={
    y20:['3d'],y21:['29','2a','2b'],y21a:['29','2a','2b','33','34'],
   };
   const exactCodes=key=>expected[key].flatMap(stem=>['3','4','5'].map(tail=>stem+'f3e'+tail));

   for(const [i,c] of cards.entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(i===0){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · CLCS 29F3E3/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · CLCS 29F3E3/,includeHidden:true}).count(),0);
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
    const image=f.locator('svg[data-clcs-valve-dtc="'+c.illustratedMaterial.placementSketch+'"]');await image.waitFor();
    assert.deepEqual(await f.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    if(i===0||c.id.endsWith('-2bf3e4')||c.id.endsWith('-34f3e5')||c.id.endsWith('-3df3e3')){
     await f.getByRole('button',{name:'Увеличить схему'}).click();
     const modal=p.getByRole('dialog',{name:'Увеличенная схема'});
     await modal.locator('svg[data-clcs-valve-dtc]').waitFor();
     await modal.getByRole('button',{name:'Назад к схеме'}).click();
     await modal.waitFor({state:'hidden'});
     await image.waitFor();
    }
    if(process.env.QA_SHOTS&&w===390)await f.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.equal(await p.getByRole('button',{name:'Скопировать артикул'}).count(),0);
    const links=p.getByRole('region',{name:'Связанные клапанные блоки'}).getByRole('link');
    const idsForNode=c.id.includes('-3d')?['y20']:(c.id.includes('-33')||c.id.includes('-34'))?['y21a']:['y21','y21a'];
    assert.equal(await links.count(),idsForNode.length);
    for(const [j,key] of idsForNode.entries()){
      const related=links.nth(j);
      const target='actros-963-clcs-part-'+key;
      assert.ok((await related.getAttribute('href')).endsWith(target+'/r1'));
      if(i===0||c.id.endsWith('-34f3e5')||c.id.endsWith('-3df3e3')){
        await related.click();
        await p.getByRole('heading',{name:new RegExp('^Actros 963 · '+key.toUpperCase()+' ·','i')}).waitFor();
        await p.locator('svg[data-actros-clcs-part-sketch="actros-clcs-part-'+key+'"]').waitFor();
        assert.ok(reads.includes(dir+'/materials/'+target+'/r1'));
        if(!checkedReverse.has(key)){
         checkedReverse.add(key);
         const generic=p.waitForResponse(r=>new URL(r.url()).pathname===dir+'/materials/'+target+'/r1/codes'&&r.status()===200);
         await p.getByRole('button',{name:'Показать связанные коды',exact:true}).click();
         const exact=p.getByRole('region',{name:'Коды клапана A26'});
         await exact.waitFor();await generic;
         assert.equal(await exact.locator('details[open]').count(),0);
         assert.deepEqual(await exact.locator('a').evaluateAll(a=>a.map(x=>x.getAttribute('href'))),
          exactCodes(key).map(code=>'#/techbase/master/material/actros-963-clcs-valve-dtc-'+code+'/r1'));
         assert.equal(await p.getByText('Для этой версии нет подтверждённых связанных кодов.',{exact:true}).count(),0);
         const family=exact.locator('details').filter({has:p.locator('a[href$="'+c.id+'/r1"]')});
         await family.locator('summary').press('Enter');
         if(c.id.includes('-29'))await family.getByText('Y21 или Y21a: сверяйте маркировку и компоновку.',{exact:true}).waitFor();
         const backCode=family.locator('a[href$="'+c.id+'/r1"]');
         await backCode.click();await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
         await p.goBack();await p.getByRole('heading',{name:new RegExp('^Actros 963 · '+key.toUpperCase()+' ·','i')}).waitFor();
        }
        await p.goBack();
        await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
      }
    }

   }
   assert.deepEqual([...checkedReverse].sort(),['y20','y21','y21a']);
   // Reader entry: selecting a code and going back keeps the "Коды" tab.
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   await form.getByLabel('Марка техники').fill('Mercedes-Benz');
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
   await form.getByLabel('Название, модель или система').fill('Y21a · клапанный блок');
   await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
   const opts=p.locator('.techbase-tree-options');
   for(const name of ['Пневмоподвеска · уровень рамы','Клапаны уровня и подъёма','Y21a · клапанный блок трёхосной машины','Диагностика','Actros 963 · Y21a · клапанный блок трёхосной машины']){
    await opts.getByRole('button',{name,exact:true}).click();
   }
   const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
   await reader.getByRole('button',{name:'Коды',exact:true}).click();
   const exact=reader.getByRole('region',{name:'Коды клапана A26'});
   await exact.getByText('Подъём дополнительной оси (3)',{exact:true}).click();
   await exact.getByRole('link',{name:'33F3E3 · КЗ на плюс',exact:true}).click();
   await p.getByRole('heading',{name:cards.find(c=>c.id.endsWith('-33f3e3')).title,exact:true}).waitFor();
   await p.goBack();
   await reader.getByRole('heading',{name:'Actros 963 · Y21a · клапанный блок трёхосной машины',exact:true}).waitFor();
   assert.equal(await reader.getByRole('button',{name:'Коды',exact:true}).getAttribute('aria-pressed'),'true');
   await reader.getByRole('region',{name:'Коды клапана A26'}).waitFor();
   assert.deepEqual(errors,[]);
   console.log('PASS 18 CLCS codes, 27 exact reverse references and reader Back at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
