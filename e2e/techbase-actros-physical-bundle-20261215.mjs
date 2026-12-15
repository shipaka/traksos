import {systemChoice} from './techbase-system-choice-20261215.mjs';
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_MP4_EBS_LOCATION as ebs} from '../server/src/domain/techbaseActrosMp4EbsLocation.ts';
import {ACTROS_MP4_POWERSHIFT as power} from '../server/src/domain/techbaseActrosMp4Powershift.ts';
import {ACTROS_MP4_EAPU as air} from '../server/src/domain/techbaseActrosMp4Eapu.ts';
import {ACTROS_MP4_CABIN_INTERFACE as cab} from '../server/src/domain/techbaseActrosMp4CabinInterface.ts';
import {ACTROS_MP4_AIR_SUSPENSION as suspension} from '../server/src/domain/techbaseActrosMp4AirSuspension.ts';
const cards=[...ebs,...power,...air.filter(x=>x.id.endsWith('-b1d-knorr-location')),...cab,...suspension.filter(x=>x.id.endsWith('-a26-clcs'))];

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-physical-orientation-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,12);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,12);
 for(const c of found){
  assert.equal(c.url,undefined);

  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/mercedes-actros-mp4-ebs-front-wheel-speed/r1?audience=master',undefined,client.token)).status,403);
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
      await (await systemChoice(p,c.system)).click();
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
    assert.ok(c.illustratedMaterial.placementSketch,'each enrolled card has a physical sketch');
    assert.ok((await figure.locator('svg[role=img]').count())>=1,'real original graphic, not labels');
    if(c===selected[0]){
      const zoom=figure.getByRole('button',{name:'Увеличить схему',exact:true});
      await zoom.click();
      const popup=p.getByRole('dialog',{name:'Увеличенная схема'});
      await popup.waitFor();
      assert.ok(await popup.locator('svg[role=img]').first().evaluate(x=>x.getBoundingClientRect().width)>=600);
      const scroll=popup.getByRole('region',{name:'Область прокрутки схемы'});
      if (h===320) {
        const metrics=await scroll.evaluate(el=>{
          const dlg=el.closest('dialog'), rect=dlg.getBoundingClientRect();
          return {height:el.clientHeight,outerScroll:dlg.scrollHeight-dlg.clientHeight,top:rect.top,bottom:rect.bottom,screen:innerHeight};
        });
        assert.ok(metrics.height>=205,JSON.stringify(metrics));
        assert.ok(metrics.outerScroll<=1,JSON.stringify(metrics));
        assert.ok(metrics.top>=0&&metrics.bottom<=metrics.screen+1,JSON.stringify(metrics));
        assert.ok(await scroll.evaluate(el=>{
          el.scrollTop=100;el.scrollLeft=100;const moved=el.scrollTop>0&&el.scrollLeft>0;
          el.scrollTop=0;el.scrollLeft=0;return moved;
        }),'the landscape diagram must pan in both directions inside the dialog');
        if(process.env.QA_SHOTS)await popup.screenshot({path:process.env.QA_SHOTS+'/568-master-zoom.png'});
        console.log('Landscape master zoom: '+JSON.stringify(metrics));
      }

      if(w<=390)assert.ok(await scroll.evaluate(x=>x.scrollWidth>x.clientWidth));
      await p.keyboard.press('Escape');
      await popup.waitFor({state:'hidden'});
      await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    }

    const material=(await t.api('GET',dir+'/materials/'+c.id+'/r1?audience=master',undefined,master.token)).body;
    assert.equal(material.illustratedMaterial.placementSketch,c.illustratedMaterial.placementSketch);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390)await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real Mercedes Actros MP4 cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
