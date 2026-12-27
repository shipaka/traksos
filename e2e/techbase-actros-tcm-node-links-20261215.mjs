import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_TCM_DTC as cards} from '../server/src/domain/techbaseActros963TcmDtc.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-tcm-dtc-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 assert.equal(cards.length,18);
 assert.equal(new Set(cards.map(c=>c.id)).size,18);
 assert.equal(cards.filter(c=>c.materialStructure.block.label==='Питание датчиков').length,6);
 assert.equal(cards.filter(c=>c.materialStructure.block.label==='Сигнал температуры масла').length,4);
 assert.equal(cards.filter(c=>c.materialStructure.block.label==='Питание и масса блока').length,8);
 assert.match(cards.find(c=>c.id.endsWith('-09f5e3')).title,/Обрыв или КЗ на плюс/);
 assert.match(cards.find(c=>c.id.endsWith('-09f5f2')).illustratedMaterial.notes.placement,/не температура масла/);
 assert.match(cards.find(c=>c.id.endsWith('-09f2e5')).title,/30A/);
 assert.match(cards.find(c=>c.id.endsWith('-0cf2e5')).title,/31B/);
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

   const old='mercedes-actros-mp4-powershift-',fresh='actros-963-shift-node-',dtc='actros-963-tcm-dtc-';
   const groupY=['y900-b1','y900-b2','y900-b3'].map(k=>fresh+k);
   const getMaterial=async id=>{
    const d=await t.api('GET',dir+'/materials/'+id+'/r1?audience=master',undefined,master.token);assert.equal(d.status,200,id);return d.body;
   };
   const goto=async id=>{
    const m=await getMaterial(id);
    await p.goto(base+'/#/techbase/master/material/'+id+'/r1',{waitUntil:'domcontentloaded'});
    await p.getByRole('heading',{name:m.title,exact:true}).waitFor();
   };
   for(const [code,refs] of [
    ['01f5e3',groupY],['01f5e4',groupY],['02f5e3',[fresh+'b503']],['02f5e4',[fresh+'b503']],
    ['00f5e3',[]],['00f5e4',[]],['09f5e3',[]],
   ]){
    await goto(dtc+code);
    const shared=p.getByRole('region',{name:'Датчики общей цепи TCM'});
    if(refs.length)await shared.waitFor();
    assert.deepEqual(await shared.getByRole('link').evaluateAll(a=>a.map(e=>e.getAttribute('href'))),
     refs.map(id=>'#/techbase/master/material/'+id+'/r1'),code);
    if(refs.length){
     await shared.getByText(/Код не выбирает/).waitFor();
     for(const id of refs)await getMaterial(id);
    }
    assert.equal(await p.getByRole('region',{name:'Связанный узел коробки'}).getByRole('link').count(),1);
   }
   for(const [id,expected] of [
    ...groupY.map(id=>[id,['01F5E3','01F5E4']]),[fresh+'b503',['02F5E3','02F5E4']],
    [old+'y900-positioner',['01F5E3','01F5E4']],
    [old+'b505-oil-temperature',['09F5E3','09F5E4','09F5EB','09F5F2']],
    [old+'a5-tcm',['09F2E5','0AF2E5','0BF2E5','0CF2E5','0DF2E3','0DF2E4','0EF2E3','0EF2E4']],
    [fresh+'b501',[]],[fresh+'b502',[]],
   ]){
    await goto(id);
    await p.getByRole('button',{name:'Показать связанные коды',exact:true}).click();
    const group=p.getByRole('region',{name:'Точные коды TCM A5'});
    if(expected.length)await group.waitFor();
    assert.deepEqual((await group.getByRole('link').allTextContents()).map(s=>s.split(' ')[1]),expected,id);
    if(expected.length){
     const m=await getMaterial(dtc+expected[0].toLowerCase());
     await group.getByRole('link',{name:new RegExp(expected[0])}).click();
     await p.getByRole('heading',{name:m.title,exact:true}).waitFor();
    }
   }
   for(const id of [fresh+'y900-b1',fresh+'b503']){
    const m=await getMaterial(id);
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    await form.getByLabel('Год выпуска',{exact:true}).fill('2013');
    await form.getByLabel('Название, модель или система').fill(m.title.replace('Actros 963 · ',''));
    await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
    const options=p.locator('.techbase-tree-options');
    for(const n of [m.system,m.materialStructure.block.label,m.materialStructure.component.label,'Диагностика',m.title+' Применимость к 2013 году не подтверждена']){
     await options.getByRole('button',{name:n,exact:true}).click();
    }
    let rd=p.getByRole('region',{name:'Чтение выбранного материала'});
    await rd.getByRole('button',{name:'Коды',exact:true}).click();
    const exact=rd.getByRole('region',{name:'Точные коды TCM A5'});
    const code=id.endsWith('b503')?'02F5E3':'01F5E3';
    const target=dtc+code.toLowerCase(), targetPath=dir+'/materials/'+target+'/r1';
    const expected=await getMaterial(target);
    const link=exact.getByRole('link',{name:new RegExp('^TCM '+code+' · ')});
    const href='#/techbase/master/material/'+target+'/r1';
    assert.equal(await link.getAttribute('href'),href,'exact operator-facing code link');
    // Exercise the real viewport input mode: Playwright click uses a mouse
    // even in a touch context. Keep the link clear of the mobile toolbar.
    const point=await link.evaluate(el=>{
     el.scrollIntoView({block:'center',inline:'nearest',behavior:'instant'});
     const box=el.getBoundingClientRect(), x=box.x+box.width/2, y=box.y+box.height/2;
     const hit=document.elementFromPoint(x,y)?.closest('a,button')?.getAttribute('href')??null;
     return {x,y,hit};
    });
    const opened=p.waitForResponse(r=>{
     const u=new URL(r.url());
     return r.request().method()==='GET'&&u.pathname===targetPath&&u.searchParams.get('audience')==='master';
    });
    let response;
    try{
     [response]=await Promise.all([opened,p.waitForURL(u=>u.hash===href),w<900?link.tap():link.click()]);
    }catch(cause){
     const hit=await p.evaluate(({x,y})=>document.elementFromPoint(x,y)?.closest('a,button')?.getAttribute('href')??null,point).catch(()=>null);
     throw new Error(`TCM ${code}, ${w}×${h}: expected ${href}; actual ${p.url()}; center hit before/after ${point.hit}/${hit}; latest material reads: ${reads.slice(-6).join(', ')}`,{cause});
    }
    assert.equal(response.status(),200);
    const material=await response.json();
    assert.deepEqual([material.id,material.version,material.audience,material.system,material.materialStructure.component.label],
     [target,'r1','master','КПП 715 · коды A5 TCM',expected.materialStructure.component.label]);
    assert.match(material.materialStructure.component.label,new RegExp('^'+code+' · '));
    await p.getByRole('heading',{name:expected.title,exact:true}).waitFor();
    await p.goBack();await p.waitForURL(u=>u.hash==='#/techbase/master');
    await link.waitFor();
    assert.equal(await rd.getByRole('button',{name:'Коды',exact:true}).getAttribute('aria-pressed'),'true');
   }
   // The legacy code → gearbox reference must also preserve the embedded reader.
   {
    const m=await getMaterial(dtc+'01f5e3');
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    await form.getByLabel('Год выпуска',{exact:true}).fill('2013');
    await form.getByLabel('Название, модель или система').fill(m.title.replace('Actros 963 · ',''));
    await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
    const options=p.locator('.techbase-tree-options');
    for(const n of [m.system,m.materialStructure.block.label,m.materialStructure.component.label,'Диагностика',m.title+' Применимость к 2013 году не подтверждена']){
     await options.getByRole('button',{name:n,exact:true}).click();
    }
    const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await reader.getByRole('heading',{name:m.title,exact:true}).waitFor();
    await reader.getByRole('button',{name:'Схема',exact:true}).click();
    const link=reader.getByRole('region',{name:'Связанный узел коробки'}).getByRole('link');
    const target=old+'y900-positioner', expected=await getMaterial(target);
    assert.equal(await link.getAttribute('href'),'#/techbase/master/material/'+target+'/r1');
    await link.scrollIntoViewIfNeeded();
    await (w<900?link.tap():link.click());
    await p.getByRole('heading',{name:expected.title,exact:true}).waitFor();
    await p.goBack();await p.waitForURL(u=>u.hash==='#/techbase/master');
    await link.waitFor();
    assert.equal(await reader.getByRole('button',{name:'Схема',exact:true}).getAttribute('aria-pressed'),'true');
   }
   assert.deepEqual(errors,[]);
   console.log('PASS '+w+'×'+h+' shared TCM scope, 7 exact reverse groups, B500 exclusion and embedded Back');
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
