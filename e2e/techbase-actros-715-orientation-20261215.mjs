import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_MP4_POWERSHIFT as cards} from '../server/src/domain/techbaseActrosMp4Powershift.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-715-orientation-stand.invalid',dir='/api/techbase';
const targetByKey={
 'a5-tcm':['A5 TCM','actros-963-715-a5','a5-y900-left-assembly'],
 'y900-positioner':['Y900','actros-963-715-y900','a5-y900-left-assembly'],
 'b505-oil-temperature':['B505','actros-963-715-b505','b505-middle-left-zone'],
};
const targetOf=id=>targetByKey[id.replace('mercedes-actros-mp4-powershift-','')];
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,3);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,3);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/G5G/); assert.match(c.warning,/Wabco\/Festo/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  const exact=await t.api('GET',dir+'/materials/'+c.id+'/r1?audience=master',undefined,master.token);
  assert.equal(exact.status,200);
  assert.equal(exact.body.illustratedMaterial.placementSketch,targetOf(c.id)[1]);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/mercedes-actros-mp4-powershift-a5-tcm/r1?audience=master',undefined,client.token)).status,403);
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
   const uniqueGraphics=new Set();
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
    const candidate=groupFor('Год применимости не подтверждён');
    const uncertain=await candidate.count()?candidate:groupFor(c.system);
    const uncertainCard=(await visibleLink(uncertain)).locator('xpath=ancestor::article');
    assert.ok(await uncertainCard.getByText(c.warning,{exact:true}).isVisible());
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
    const [label,mode,graphic]=targetOf(c.id);
    const sketch=figure.getByRole('region',{name:'Ориентиры КПП 715 · '+label});
    await sketch.waitFor();
    assert.equal(await sketch.getAttribute('data-placement-sketch'),mode);
    assert.equal(await sketch.getAttribute('data-placement-graphic'),graphic);
    uniqueGraphics.add(graphic);
    assert.ok(await sketch.getByText('Расположение условное, не в масштабе. Сверьте исполнение коробки и маркировку; по одному году не выбирайте.',{exact:true}).isVisible());
    assert.equal(await sketch.getByRole('img').count(),label==='B505'?1:2);
    if(label==='B505'){
      assert.ok(await sketch.getByText(/Выделена зона поиска, не отверстие или точка крепления/).isVisible());
      assert.equal(await sketch.getByRole('img',{name:/позиционере/}).count(),0);
    }else{
      assert.ok(await sketch.getByRole('img',{name:'Блок A5 установлен на позиционере Y900; выделен '+label}).isVisible());
      assert.ok(await sketch.getByText('A5 установлен на Y900; оба узла находятся слева на корпусе коробки.',{exact:true}).isVisible());
    }
    assert.ok(await sketch.evaluate(e=>e.scrollWidth<=e.clientWidth+1),'orientation must fit');
    if(process.env.QA_SHOTS&&(w===390||w===1440))await sketch.screenshot({path:resolve(process.env.QA_SHOTS,mode+'-'+w+'.png')});
   }
   assert.deepEqual([...uniqueGraphics].sort(),['a5-y900-left-assembly','b505-middle-left-zone']);
   assert.deepEqual(errors,[]);
   console.log(`PASS ${w}×${h}: exact 715/G5G A5, Y900 and B505; two unique physical orientation graphics`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
