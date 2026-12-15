import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_MP4_AIR_SUSPENSION as cards} from '../server/src/domain/techbaseActrosMp4AirSuspension.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-a26-sketch-stand.invalid',dir='/api/techbase';
const sketchBySuffix={
 'a26-clcs':'actros-9634-a26',
 'b19-front-pressure':'actros-body-air-front',
 'b20-b21-drive-pressure':'actros-body-air-bellows',
 'b24-b25-drive-height':'actros-body-air-level',
};
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,4);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,4);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/A1A/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  const exact=await t.api('GET',dir+'/materials/'+c.id+'/r1?audience=master',undefined,master.token);
  assert.equal(exact.status,200);
  const expectedSketch=Object.entries(sketchBySuffix).find(([suffix])=>c.id.endsWith('-'+suffix))?.[1];
  assert.ok(expectedSketch,'each enrolled card has an explicit mapping');
  assert.equal(exact.body.illustratedMaterial.placementSketch,expectedSketch);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/mercedes-actros-mp4-air-suspension-a26-clcs/r1?audience=master',undefined,client.token)).status,403);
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
   const selected=cards.filter(c=>c.id.endsWith('-a26-clcs')||c.id.endsWith('-b19-front-pressure'));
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
    await year.clear();
    const link=await visibleLink(groupFor(c.system));
    const entry=link.locator('xpath=ancestor::article');
    assert.equal(await entry.locator('a[href^=http]').count(),0);
    assert.ok(await entry.getByText('Документация производителя',{exact:true}).isVisible());
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    const sketch=figure.getByRole('region',{name:'Ориентиры A26 на Actros 963.4'});
    if(c.id.endsWith('-a26-clcs')){
      await sketch.waitFor();
      assert.equal(await sketch.getByRole('img').count(),2);
      assert.ok(await sketch.getByRole('img',{name:/Вид сверху/}).isVisible());
      assert.ok(await sketch.getByRole('img',{name:/Вид сбоку/}).isVisible());
      assert.ok(await sketch.getByText('Ориентиры, не в масштабе. Только показанное исполнение 963.4.',{exact:true}).isVisible());
      assert.ok(await sketch.getByText(/A26 CLCS: в центре трубчатой поперечины/).isVisible());
      assert.ok(await sketch.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'both projections must fit');
      if(process.env.QA_SHOTS&&(w===390||w===1440))await sketch.screenshot({path:resolve(process.env.QA_SHOTS,'a26-'+w+'.png')});
    }else{
      assert.equal(await sketch.count(),0,'A26 geometry must not be rendered on the B19 sibling');
      await figure.locator('svg[data-body-sketch="actros-body-air-front"]').waitFor();
    }

   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${w}×${h}: exact Actros A26 dual orientation + scope legend, B19 gets its own sketch`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
