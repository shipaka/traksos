import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_MP4_CABIN_INTERFACE as cab} from '../server/src/domain/techbaseActrosMp4CabinInterface.ts';
import {ACTROS_MP4_AIR_SUSPENSION as air} from '../server/src/domain/techbaseActrosMp4AirSuspension.ts';
import {ACTROS_MP4_EXTERIOR_LIGHTING as light} from '../server/src/domain/techbaseActrosMp4ExteriorLighting.ts';
import {ACTROS_MP4_HVAC as climate} from '../server/src/domain/techbaseActrosMp4Hvac.ts';
import {ACTROS_MP4_B3H as retarder} from '../server/src/domain/techbaseActrosMp4B3h.ts';
const earlyIcuc='mercedes-actros-mp4-cabin-interface-a1-icuc';
const cards=[...[...cab,...air,...light,...climate,...retarder].filter(c=>c.illustratedMaterial.placementSketch?.startsWith('actros-body-')),
 ...cab.filter(c=>c.id===earlyIcuc)];
// #1765 explicitly released only these three cards from this suite for guests.
// A26 and Knorr EAPU are covered by the separate guest-discovery suite.
const publishedBody=new Map([
 ['mercedes-actros-mp4-air-suspension-b19-front-pressure','actros-body-air-front'],
 ['mercedes-actros-mp4-air-suspension-b20-b21-drive-pressure','actros-body-air-bellows'],
 ['mercedes-actros-mp4-air-suspension-b24-b25-drive-height','actros-body-air-level'],
]);

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-body-orientation-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,13);
 for(const id of publishedBody.keys())assert.ok(ids.has(id),id+' covered');
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,13);
 // #1752/#1755/#1758: only the verified original references graduated from
 // the editorial bundle. Keep the product IDs and each variant-specific
 // warning explicit, rather than treating all BM963 trucks as equivalent.
 const originalFollowups=[
  [cab,/ICUC\/MSF/, [earlyIcuc,'mercedes-actros-mp4-cabin-interface-a43-msf','mercedes-actros-mp4-cabin-interface-a48-a49-roof']],
  [light,/A7 SCA и A8 SCH/,['headlamps','fog-drl','rear-lamp-units','side-markers'].map(id=>'mercedes-actros-mp4-exterior-lighting-'+id)],
  [climate,/A12b/,['a12b-panel','b929-evaporator'].map(id=>'mercedes-actros-mp4-hvac-'+id)],
  [retarder,/B3H/,['mercedes-actros-mp4-b3h-a11-rcm']],
 ];
 for(const [group,scope,expectedIds] of originalFollowups){
  assert.deepEqual(group.map(c=>c.id),expectedIds);
  for(const id of expectedIds){
   const doc=found.find(c=>c.id===id);
   assert.ok(doc,id+' enrolled');
   assert.match(doc.warning,scope);
  }
 }
 for(const id of ['mercedes-actros-mp4-hvac-m13-blower','mercedes-actros-mp4-b3h-b933-temperature']){
  assert.equal((await t.api('GET',dir+'/materials/'+id+'/r1?audience=master',undefined,master.token)).status,404,id+' unconfirmed legacy location');
  assert.equal((await t.api('GET','/api/public/techbase/materials/'+id+'/r1')).status,404,id+' not public');
 }
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/963/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 for(const id of ids)assert.equal((await t.api('GET',dir+'/materials/'+id+'/r1?audience=master',undefined,client.token)).status,403,id);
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
   const selected=cards;
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(c===selected[0]){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros MP4/,includeHidden:true}).count(),0,'MP4 must not match MP3');
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    const year=form.getByLabel('Год выпуска',{exact:true});
    const groupFor=name=>p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:name})});
    const exactIllustration='Открыть иллюстрацию: '+c.title;
    const visibleLink=async group=>{
      await group.waitFor({state:'visible'});
      if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
      const cardLink=group.getByRole('link',{name:exactIllustration,exact:true});
      await cardLink.waitFor({state:'visible'});
      return cardLink;
    };
    await visibleLink(groupFor(c.system));
    await year.fill('2010');
    assert.equal(await p.getByRole('link',{name:exactIllustration,exact:true,includeHidden:true}).count(),0,'2010 precedes the supported model');
    await year.fill('2013');
    const uncertainCard=(await visibleLink(groupFor(c.system))).locator('xpath=ancestor::article');
    assert.equal(await groupFor('Год применимости не подтверждён').count(),0,'incomplete applicability never replaces the actual system');
    assert.ok(await uncertainCard.getByText(c.warning,{exact:true}).isVisible());
    assert.ok(await uncertainCard.locator('[data-year-applicability="unconfirmed"]')
      .getByText('Применимость к 2013 году не подтверждена.',{exact:true}).isVisible());
    assert.match(await uncertainCard.innerText(),/Годы: 2011 — не указан/);
    if(c===selected[0]){
      await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
      const options=p.locator('.techbase-tree-options');
      await options.getByRole('button').first().waitFor();
      const systemButton=options.getByRole('button',{name:c.system,exact:true});
      const pager=p.locator('.techbase-tree-pages'),nextPage=pager.getByRole('button',{name:'Следующая',exact:true});
      const pageStatus=pager.getByRole('status');
      const first=await pageStatus.count()?(await pageStatus.innerText()).trim():'1 / 1';
      const last=Number(first.split('/').at(-1)?.trim());
      assert.ok(Number.isInteger(last)&&last>=1,'valid number of catalog pages');
      for(let page=1;page<last&&await systemButton.count()===0;page++){
       assert.equal(await nextPage.isEnabled(),true,'wanted system is not on the current catalog page');
       await nextPage.click();
       await pageStatus.getByText(`${page+1} / ${last}`,{exact:true}).waitFor();
      }
      await systemButton.click();
      await options.getByRole('button',{name:'Диагностика',exact:true}).click();
      await options.getByRole('button',{name:c.title+' Применимость к 2013 году не подтверждена',exact:true}).click();
      const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
      await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
      assert.ok(await reader.locator('[data-year-applicability="unconfirmed"]')
        .getByText('Применимость к 2013 году не подтверждена.',{exact:true}).isVisible());
      await reader.getByRole('button',{name:'Схема',exact:true}).click();
      const scopedFigure=reader.getByRole('figure');await scopedFigure.waitFor();
      assert.deepEqual(await scopedFigure.locator('li b').allTextContents(),c.illustratedMaterial.path);
      assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
      await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
      assert.equal(await reader.count(),0);
    }
    await year.clear();
    const link=await visibleLink(groupFor(c.system));
    const entry=link.locator('xpath=ancestor::article');
    assert.equal(await entry.locator('a[href^=http]').count(),0);
    assert.ok(await entry.getByText('Документация производителя',{exact:true}).isVisible());
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    const instrument=figure.getByRole('region',{name:'Ориентиры приборной панели A1 ICUC'});
    if(c.id===earlyIcuc){
     await instrument.waitFor();
     assert.ok(await instrument.getByRole('img',{name:'Слева p2 — скорость, по центру p1 — экран, справа p5 — тахометр'}).isVisible());
     assert.ok(await instrument.getByText('Ранний Actros Type 963, пример 09/2011. Схематично, не в масштабе. Состав и исполнение панели зависят от опций.',{exact:true}).isVisible());
     assert.deepEqual(await instrument.getByRole('listitem').allTextContents(),[
      'p2 · слева. Указатель скорости.','p1 · по центру. Многофункциональный экран.','p5 · справа. Тахометр.',
     ]);
     assert.ok(await instrument.evaluate(el=>el.scrollWidth<=el.clientWidth+1),'instrument orientation must fit');
    }else{
     await figure.locator('svg[data-body-sketch="'+c.illustratedMaterial.placementSketch+'"]').waitFor();
     assert.equal(await instrument.count(),0,'ICUC diagram must not replace another confirmed sketch');
    }
    const publicPath='/api/public/techbase/materials/'+c.id;
    const guest=await t.api('GET',publicPath+'/r1');
    assert.equal(guest.status,publishedBody.has(c.id)?200:404,c.id+' explicit publication');
    if(publishedBody.has(c.id)){
      assert.equal(guest.body.id,c.id);
      assert.equal(guest.body.version,'r1');
      assert.equal(guest.body.placementSketch,publishedBody.get(c.id));
      for(const field of ['illustratedMaterial','materialParameters','source','url','audience'])
        assert.equal(guest.body[field],undefined,c.id+' public field '+field);
      assert.equal((await t.api('GET',publicPath+'/r2')).status,404);
    }
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390)await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} Actros 963 cabin and body cards with real orientation SVG: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
