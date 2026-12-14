import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {FORD_FLINE_ELECTRICAL as cards} from '../server/src/domain/techbaseFordFline.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://fline-release-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,32);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,32);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.ok(c.catalogDesignation?.keys?.length>0,'every exact card has a public designation');
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/ford-fline-electrical-wiper-motor/r1?audience=master',undefined,client.token)).status,403);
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
   const selected=w===390?cards:cards.filter(c=>/(wiper-motor|power-windows|truck-parking|air-conditioner-control|roof-triple-marker-relay|double-cab-remote-fuse)$/.test(c.id));
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Ford Trucks');
    if(c===selected[0]){
      await form.getByLabel('Модель',{exact:true}).fill('F-MAX');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('heading',{name:/^F-LINE ·/}).count(),0,'F-LINE cannot appear for F-MAX');
    }
    await form.getByLabel('Модель',{exact:true}).fill('F-LINE');
    if(c===selected[0]){
      const query=form.getByLabel('Название, модель или система');
      for(const terms of ['F19','F 19','f-19']){
        await query.fill(terms);
        const result=p.locator('article.techbase-document');
        await result.last().waitFor();
        assert.equal(await result.count(),2,'F19 matches exactly two blocks');
        assert.equal(await result.filter({hasText:'Малый блок · F19 · 20 А'}).getByRole('link').getAttribute('href'),
          '#/techbase/master/material/ford-fline-electrical-wiper-motor/r1');
        assert.equal(await result.filter({hasText:'Большой блок · F19 · 5 А'}).getByRole('link').getAttribute('href'),
          '#/techbase/master/material/ford-fline-electrical-air-conditioner-control/r1');
      }
      await query.fill('R22');
      const relay=p.getByRole('link',{name:/Открыть иллюстрацию: .*Реле тройных габаритных огней/});
      await relay.waitFor();
      assert.equal(await p.locator('article.techbase-document').count(),1);
      for(const terms of ['F2','F199']){
        await query.fill(terms);
        await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
        assert.equal(await p.locator('article.techbase-document').count(),0,'no prefix or word-substring matching of the designation');
      }
      await query.clear();
      console.log('PASS exact maintenance designations and the two distinct F19 blocks',w,h);
    }
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Предохранители кабины и освещения/})});
    await group.waitFor({state:'visible'});
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const link=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390)await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real Ford F-LINE cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
