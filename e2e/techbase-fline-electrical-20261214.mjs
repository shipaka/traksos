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
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,44);
 const materials = new Map();
 for (const card of cards) {
  const result=await t.api('GET',dir+'/materials/'+card.id+'/r1?audience=master',undefined,master.token);
  assert.equal(result.status,200);
  assert.deepEqual(result.body.materialParameters,card.materialParameters);
  assert.equal(result.body.illustratedMaterial.placementSketch,card.illustratedMaterial.placementSketch);
  materials.set(card.id,result.body);
 }
 const rows=id=>materials.get('ford-fline-electrical-'+id).materialParameters.rows.map(({label,value})=>[label,value]);
 assert.deepEqual(rows('wiper-motor'),[['F19','20']]);
 assert.deepEqual(rows('air-conditioner-control'),[['F19','5']]);
 assert.deepEqual(rows('power-windows'),[['F75','5'],['F76','20']]);
 assert.deepEqual(rows('roof-triple-marker-relay'),[['R22','20']]);
 const additions=Object.entries({"central-gateway-feeds":[["F3","2"],["F45","3"]],"camera-radar-feed":[["F4","7,5"]],"retarder-feeds":[["F5","7,5"],["F13","7,5"]],"lane-monitor-feed":[["F14","5"]],"abs-ebs-feeds":[["F1","5"],["F32","15"]],"edc-feeds":[["F8","5"],["F34","20"]],"urea-heater-feed":[["F33","15"]],"nox-feed":[["F36","15"]],"trailer-seven-pin-feed":[["F49","30"]],"short-range-radar-feed":[["F59","3"]],"generator-w-signal":[["F63","2"]],"vgt-egr-feed":[["F71","15"]]});
 for (const [id,expected] of additions) assert.deepEqual(rows(id),expected,id);
 let found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,44);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.deepEqual(c.catalogDesignation?.keys,materials.get(c.id).materialParameters.rows.map(row=>row.label));
  assert.equal(c.materialParameters,undefined);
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
   const selected=w===390?cards:cards.filter(c=>/(wiper-motor|power-windows|truck-parking|air-conditioner-control|roof-triple-marker-relay|double-cab-remote-fuse|central-gateway-feeds|trailer-seven-pin-feed)$/.test(c.id));
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill(w===390?'Форд':w===320?'Ford':'Ford Trucks');
    if(c===selected[0]){
      await form.getByLabel('Модель',{exact:true}).fill('F-MAX');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('heading',{name:/^F-LINE ·/}).count(),0,'F-LINE cannot appear for F-MAX');
    }
    await form.getByLabel('Модель',{exact:true}).fill('F-LINE');
    if(c===selected[0]){
      const query=form.getByLabel('Название, модель или система');
      const results=p.locator('article.techbase-document');
      const small=p.getByRole('link',{name:/Открыть иллюстрацию: .*Мотор стеклоочистителей/});
      const large=p.getByRole('link',{name:/Открыть иллюстрацию: .*Компоненты кондиционера/});
      for(const terms of ['F19','F 19','f-19','Ford Trucks F‑LINE F19','Форд F-LINE F19','F-LINE: F19']){
        await query.fill(terms);
        const exactGroup=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Предохранители кабины и освещения/})});
        await exactGroup.waitFor({state:'visible'});
        if(await exactGroup.getAttribute('open')===null)await exactGroup.locator(':scope > summary').press('Enter');
        await small.waitFor();await large.waitFor();
        assert.equal(await results.count(),2,'F19 matches exactly two blocks');
        assert.equal(await results.filter({hasText:'Малый блок · F19 · 20 А'}).getByRole('link').getAttribute('href'),
          '#/techbase/master/material/ford-fline-electrical-wiper-motor/r1');
        assert.equal(await results.filter({hasText:'Большой блок · F19 · 5 А'}).getByRole('link').getAttribute('href'),
          '#/techbase/master/material/ford-fline-electrical-air-conditioner-control/r1');
      }
      await large.press('Enter');
      const figure=p.getByRole('figure');await figure.waitFor();
      assert.equal(await figure.locator('svg[data-fline-board]').getAttribute('data-fline-board'),'large');
      await p.goBack({waitUntil:'domcontentloaded'});await large.waitFor();
      await p.waitForFunction(()=>document.activeElement?.getAttribute('data-list-material')==='ford-fline-electrical-air-conditioner-control');
      assert.equal(await query.inputValue(),'F-LINE: F19');
      assert.equal(await form.getByLabel('Модель',{exact:true}).inputValue(),'F-LINE');
      assert.equal(await form.getByLabel('Марка техники').inputValue(),w===390?'Форд':w===320?'Ford':'Ford Trucks');
      await small.press('Enter');await figure.waitFor();
      assert.equal(await figure.locator('svg[data-fline-board]').getAttribute('data-fline-board'),'small');
      await p.goBack({waitUntil:'domcontentloaded'});await small.waitFor();
      await query.fill('R22');
      const relay=p.getByRole('link',{name:/Открыть иллюстрацию: .*Реле тройных габаритных огней/});
      const relayGroup=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Предохранители кабины и освещения/})});
      await relayGroup.waitFor({state:'visible'});
      if(await relayGroup.getAttribute('open')===null)await relayGroup.locator(':scope > summary').press('Enter');
      await relay.waitFor();
      assert.equal(await results.count(),1);
      await form.getByLabel('Модель',{exact:true}).fill('F-MAX');
      await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
      assert.equal(await results.count(),0);
      await form.getByLabel('Модель',{exact:true}).fill('F-LINE');
      for(const terms of ['F2','F199']){
        await query.fill(terms);
        await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
        assert.equal(await results.count(),0,'no prefix or word-substring matching of the designation');
      }
      await query.clear();
      console.log('PASS maintenance designations, two F19 blocks, exact return and F-MAX exclusion',w,h);
    }
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Предохранители кабины и освещения/})});
    await group.waitFor({state:'visible'});
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const link=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    const board=figure.locator('svg[data-fline-board]');
    const variants={'ford-fline-fuse-small':'small','ford-fline-fuse-large':'large'};
    assert.equal(await board.getAttribute('data-fline-board'),variants[c.illustratedMaterial.placementSketch]);
    const highlights=await board.locator('[data-fline-slot]').evaluateAll(nodes=>nodes.map(node=>node.getAttribute('data-fline-slot')));
    assert.deepEqual(highlights,c.materialParameters.rows.map(row=>row.label));
    for (const node of await board.locator('[data-fline-slot]').all()) {
     const [x,y]=(await node.getAttribute('data-fline-position')).split(',').map(Number);
     assert.ok(x>=50&&x<538&&y>=92&&y<325);
    }
    const zoom=figure.getByRole('button',{name:'Увеличить схему'});
    const inline=figure.locator('[data-tech-zoom-inline="true"]');
    const beforeZoom=await inline.boundingBox();
    assert.ok(beforeZoom&&beforeZoom.height>0,'inline diagram has measurable height');
    await zoom.click();
    const dialog=p.getByRole('dialog',{name:'Увеличенная схема'});
    await dialog.waitFor();
    assert.equal(await dialog.locator('svg[data-fline-board]').count(),1);
    const retained=await inline.boundingBox();
    assert.ok(retained&&Math.abs(retained.height-beforeZoom.height)<=1,'opening zoom preserves inline footprint');
    assert.equal(await inline.getAttribute('aria-hidden'),'true');
    assert.equal(await inline.locator('svg').count(),0,'no duplicate SVG in placeholder');
    assert.equal(await figure.locator('svg[data-fline-board]').count(),1);
    const marked=dialog.locator('[data-tech-zoom-target="true"]');
    const port=dialog.getByRole('region',{name:'Область прокрутки схемы'});
    assert.equal(await marked.count(),highlights.length===1?1:0,c.id+' exact first-frame policy');
    if(highlights.length===1){
     assert.equal(await marked.getAttribute('data-fline-slot'),highlights[0]);
     const visible=await port.evaluate(el=>{
      const target=el.querySelector('[data-tech-zoom-target="true"]');
      const marker=target.getBoundingClientRect(),label=target.querySelector('text').getBoundingClientRect();
      const bounds=el.getBoundingClientRect(),x=bounds.left+el.clientLeft,y=bounds.top+el.clientTop;
      return [marker,label].every(a=>a.left>=x-1&&a.right<=x+el.clientWidth+1&&a.top>=y-1&&a.bottom<=y+el.clientHeight+1);
     });
     assert.ok(visible,c.id+' first frame must show the exact marker and label at '+w+'×'+h);
    }else{
     assert.deepEqual(await port.evaluate(e=>[e.scrollLeft,e.scrollTop]),[0,0],'multi-position maps keep their original framing');
    }
    const checkResize=(w===1440&&c.id.endsWith('roof-triple-marker-relay'))||(w===390&&c.id.endsWith('wiper-motor'));
    if(checkResize){
      const resized=w===1440?{width:320,height:568}:{width:568,height:320};
      await p.setViewportSize(resized);
      await p.waitForFunction(()=>{
       const el=document.querySelector('[aria-label="Область прокрутки схемы"]');
       const t=el?.querySelector('[data-tech-zoom-target="true"]');
       if(!el||!t)return false;
       const a=t.getBoundingClientRect(),b=el.getBoundingClientRect();
       const x=b.left+el.clientLeft,y=b.top+el.clientTop;
       return a.left>=x-1&&a.right<=x+el.clientWidth+1&&a.top>=y-1&&a.bottom<=y+el.clientHeight+1;
      });
      if(process.env.QA_SHOTS)await dialog.screenshot({path:resolve(process.env.QA_SHOTS,'after-resize-'+w+'.png')});
      const offset=await port.evaluate(el=>[el.scrollLeft,el.scrollTop]);
      assert.ok(offset[0]>0||offset[1]>0,'viewport shrink requires a new pan');
      await port.evaluate(el=>new Promise(resolve=>{
       el.addEventListener('scroll',()=>resolve(true),{once:true});
       el.scrollLeft=0;
       el.scrollTop=0;
      }));
      await p.setViewportSize(w===1440?{width:360,height:568}:{width:568,height:340});
      // Let both ResizeObserver and scroll events settle in the mounted dialog.
      const manual=await port.evaluate(el=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(()=>resolve([el.scrollLeft,el.scrollTop])))));
      assert.deepEqual(manual,[0,0],'preserve deliberate panning on subsequent resize');
      await p.setViewportSize({width:w,height:h});
    }
    if(process.env.QA_SHOTS&&(w===320||w===568)&&/(roof-triple-marker-relay|wiper-motor|air-conditioner-control)$/.test(c.id)){
     await dialog.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'-first-frame-'+w+'.png')});
    }
    if(w>=900)await p.keyboard.press('Escape');
    else if(w===320){
      const bridge=()=>window.dispatchEvent(new CustomEvent('traksos-native-back',{cancelable:true}));
      const cardUrl=p.url();
      assert.equal(await p.evaluate(bridge),false,'Android host must not leave the open card');
      assert.equal(p.url(),cardUrl);
      assert.equal(await p.evaluate(bridge),true,'next native Back is available to the host');
    }
    else await dialog.getByRole('button',{name:'Назад к схеме'}).click();
    await dialog.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    await inline.locator('svg[data-fline-board]').waitFor();
    assert.equal(await inline.getAttribute('aria-hidden'),null,'closed zoom restores accessible inline diagram');
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390&&/(wiper-motor|air-conditioner-control|roof-triple-marker-relay)$/.test(c.id))await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real Ford F-LINE cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
