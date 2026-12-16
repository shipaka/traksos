import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_AUX_FUSES as cards} from '../server/src/domain/techbaseActros963AuxFuses.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-gm-carrier-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const expected={a1:{f1:25,f2:10,f3:10,f4:10,f5:10,f6:15,f9:10,f10:15,f11:10,f12:15},a2:{f1:10,f2:20,f3:10,f4:15,f5:10,f6:10,f8:5}};
 for(const c of cards){
   const [,block,position]=c.id.match(/-(a[12])-(f\d+)$/);
   const p=c.materialParameters.rows[0];
   assert.equal(p.value,String(expected[block][position]));
   assert.equal(p.unit,'А');
   assert.match(p.condition,new RegExp(block.toUpperCase()+' '+position.toUpperCase()));
   assert.equal(/Только single SAM/.test(p.condition),block==='a1'&&position==='f11');
   assert.equal(c.illustratedMaterial.part,undefined);
 }
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,17);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,17);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/BM963.*04\/2014/);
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
   const reads=[],errors=[];let parametersUnavailable=false;
   await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     reads.push(a);const res=await t.api('GET',a+u.search,undefined,master.token);
     const payload=parametersUnavailable&&a.startsWith(dir+'/materials/')&&res.status===200
       ?{...res.body,materialParameters:undefined}:res.body;
     return r.fulfill({status:res.status,json:payload});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
     const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
     try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await context.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));

   for(const [i,c] of cards.filter(c=>/-a[12]-f1$/.test(c.id)).entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(i===0){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A[12] F/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A[12] F/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    const year=form.getByLabel('Год выпуска',{exact:true});
    await year.fill('2013');
    await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
    const options=p.locator('.techbase-tree-options');
    await options.getByRole('button').first().waitFor();
    const systemButton=options.getByRole('button',{name:c.system,exact:true});
    const nextPage=p.locator('.techbase-tree-pages').getByRole('button',{name:'Следующая',exact:true});
    while(await systemButton.count()===0&&await nextPage.count()>0&&await nextPage.isEnabled()){
     const counter=p.locator('.techbase-tree-pages').getByRole('status');
     const before=(await counter.innerText()).trim();
     await nextPage.click();
     await counter.getByText(before,{exact:true}).waitFor({state:'hidden'});
    }
    await systemButton.click();
    await options.getByRole('button',{name:c.materialStructure.block.label,exact:true}).click();
    await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
    await options.getByRole('button',{name:'Диагностика',exact:true}).click();
    await options.getByRole('button',{name:c.title+' Применимость к 2013 году не подтверждена',exact:true}).click();
    const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await reader.getByText('Применимость к 2013 году не подтверждена.',{exact:true}).waitFor();
    assert.equal(await reader.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    const open=reader.getByRole('link',{name:'Открыть отдельной страницей'});
    const separatePath='#/techbase/master/material/'+c.id+'/r1';
    const openSeparate=async()=>{
      assert.equal(await open.getAttribute('href'),separatePath);
      await open.focus();
      await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Открыть отдельной страницей');
      await p.keyboard.press('Enter');
      await p.waitForFunction(hash=>location.hash===hash,separatePath);
      await reader.waitFor({state:'hidden'});
    };
    const tabs=reader.getByRole('group',{name:'Разделы карточки'});
    const selectedSection=w===390||w===568?'Параметры':'Схема';
    const sectionButton=tabs.getByRole('button',{name:selectedSection,exact:true});
    await sectionButton.click();
    assert.equal(await sectionButton.getAttribute('aria-pressed'),'true');
    if(selectedSection==='Схема'){
     const zoom=reader.getByRole('button',{name:'Увеличить схему'});
     await zoom.press('Enter');
     await p.getByRole('dialog',{name:'Увеличенная схема'}).waitFor();
     // Reproduce slow-frame ordering: the next keyboard focus must win.
     await p.evaluate(()=>{
      window.qaZoomFrames=[];
      window.qaZoomOriginalFrame=window.requestAnimationFrame;
      window.requestAnimationFrame=callback=>{window.qaZoomFrames.push(callback);return window.qaZoomFrames.length;};
     });
     try{
      await p.keyboard.press('Escape');
      await p.getByRole('dialog',{name:'Увеличенная схема'}).waitFor({state:'hidden'});
      assert.ok(await zoom.evaluate(el=>document.activeElement===el));
      await p.waitForFunction(()=>window.qaZoomFrames.length>0,undefined,{polling:25});
      await open.focus();
     }finally{
      await p.evaluate(()=>{
       window.requestAnimationFrame=window.qaZoomOriginalFrame;
       const callbacks=window.qaZoomFrames.splice(0);
       delete window.qaZoomFrames;
       delete window.qaZoomOriginalFrame;
       for(const callback of callbacks)callback(performance.now());
      });
     }
     assert.ok(await open.evaluate(el=>document.activeElement===el),'closing zoom must not steal a newer keyboard focus');
    }
    await openSeparate();
    await reader.waitFor({state:'hidden'});
    await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await p.goBack();
    await p.waitForURL(u=>u.hash==='#/techbase/master');
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    assert.equal(await form.getByLabel('Марка техники').inputValue(),'Mercedes-Benz');
    assert.equal(await form.getByLabel('Год выпуска',{exact:true}).inputValue(),'2013');
    assert.equal(await form.getByLabel('Модель',{exact:true}).inputValue(),'Actros MP4');
    await reader.getByText('Применимость к 2013 году не подтверждена.',{exact:true}).waitFor();
    assert.ok(await open.evaluate(el=>document.activeElement===el));
    assert.equal(await sectionButton.getAttribute('aria-pressed'),'true');
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(history.state)),/parameters|diagram|A1 F1/);
    if(w===390){
     await openSeparate();
     await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
     parametersUnavailable=true;
     const restoredResponse=p.waitForResponse(r=>new URL(r.url()).pathname===dir+'/materials/'+c.id+'/r1'&&r.status()===200);
     await p.goBack();
     await p.waitForFunction(()=>location.hash==='#/techbase/master');
     const fresh=await (await restoredResponse).json();
     assert.equal(fresh.materialParameters,undefined);
     await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
     await reader.locator('button:disabled').getByText('Параметры',{exact:true}).waitFor();
     assert.equal(await sectionButton.isDisabled(),true);
     assert.equal(await tabs.getByRole('button',{name:'Обзор',exact:true}).getAttribute('aria-pressed'),'true');
     parametersUnavailable=false;
    }
    await reader.getByRole('button',{name:'К списку раздела',exact:true}).press('Enter');
    await reader.waitFor({state:'hidden'});
    const row=options.getByRole('button',{name:c.title+' Применимость к 2013 году не подтверждена',exact:true});
    await row.waitFor();
    assert.ok(await row.evaluate(el=>document.activeElement===el));
    await row.press('Enter');
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    assert.equal(await tabs.getByRole('button',{name:'Обзор',exact:true}).getAttribute('aria-pressed'),'true');
    await openSeparate();
    await reader.waitFor({state:'hidden'});
    await p.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
    await p.goBack();
    await p.waitForURL(u=>u.hash==='#/techbase/master');
    await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
    await p.waitForFunction(()=>document.querySelector('input[placeholder="Например, 2023"]')?.value==='');
    assert.equal(await form.getByLabel('Год выпуска',{exact:true}).inputValue(),'');
    assert.equal(await form.getByLabel('Модель',{exact:true}).inputValue(),'');
    assert.equal(await reader.count(),0);
    console.log('PASS exact catalog reader, selected tab and focus restored; unavailable tab or new session falls back safely at '+w+'×'+h);
    break;
   }
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
