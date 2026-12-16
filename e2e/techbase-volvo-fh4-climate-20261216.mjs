import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {VOLVO_FH4_CLIMATE as cards} from '../server/src/domain/techbaseVolvoFh4Climate.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://volvo-fh4-climate-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,11);
 assert.equal((await t.api('GET',dir+'/materials/volvo-fh4-climate-f38/r1?audience=master')).status,401);
 assert.equal((await t.api('GET','/api/public/techbase/materials/volvo-fh4-climate-f38/r1')).status,404);
 assert.ok(cards.every(c=>!c.materialDiagnosticKey));
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,11);
 for(const c of found){
  assert.equal(c.catalogLiteralCode,c.id.split('-').at(-1).toUpperCase());
  assert.equal(c.url,undefined);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/volvo-fh4-climate-f38/r1?audience=master',undefined,client.token)).status,403);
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
   assert.equal(selected.length,11);
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const search=p.getByRole('region',{name:'Поиск технических материалов'});
   await search.getByLabel('Марка техники').fill('Volvo');
   await search.getByLabel('Модель',{exact:true}).fill('FH (4)');
   await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
   const q=search.getByLabel('Название, модель или система');
   const links=p.locator('a[href*="/material/volvo-fh4-climate-"]');
   await q.fill('FH4');
   await links.first().waitFor({state:'attached'});
   assert.equal(await links.count(),11,'model-only query keeps all FH4 cards');
   for(const [terms,id] of [
    ['F3',null],['F8',null],['B24',null],['XC14',null],['A34',null],['A34C',null],['Volvo FH3 F38',null],
    ['Volvo FH4 F38','f38'],['Volvo FH4 F80','f80'],['F 38','f38'],['FH (4) XC 144','xc144'],['Вольво FH4 A 170','a170'],['Volvo FH4 A34B','a34b'],['FH (4) A 34 B','a34b'],
   ]){
    await q.fill(terms);
    if(id)await p.locator('a[href*="/material/volvo-fh4-climate-'+id+'/r1"]').waitFor({state:'attached'});
    assert.equal(await links.count(),id?1:0,terms);
   }
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Volvo');
    if(c===selected[0]){
     await form.getByLabel('Модель',{exact:true}).fill('FH3');
     await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
     assert.equal(await p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill(w===390?'Volvo FH4':'FH (4)');
    const query=form.getByLabel('Название, модель или система');
    if(c===selected[0]){
     await query.fill('В9 F38');
     await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
    }
    const token=c.catalogLiteralCode;
    assert.ok(token,'expected exact designation for '+c.id);
    await query.fill(token);
    const section=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await section.waitFor({state:'visible'});
    if(await section.getAttribute('open')===null)await section.locator(':scope > summary').press('Enter');
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    await figure.getByText('Схема связи',{exact:true}).waitFor();
    const sketch=figure.locator('svg[data-volvo-fh4-climate="'+c.illustratedMaterial.placementSketch+'"]');await sketch.waitFor();
    assert.deepEqual(await sketch.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(n=>{const b=n.getBBox();return b.x<3||b.x+b.width>637||b.y<0||b.y+b.height>svg.viewBox.baseVal.height;}).map(n=>n.textContent)),[]);
    if(c.materialParameters){
     const tab=p.getByRole('button',{name:'Параметры',exact:true});
     if(await tab.count())await tab.click();
     const panel=p.getByRole('region',{name:'Подтверждённые характеристики'});
     for(const x of c.materialParameters.rows){
      await panel.getByText(x.label,{exact:true}).waitFor();
      assert.ok((await panel.innerText()).includes([x.value,x.unit].filter(Boolean).join(' ')));
     }
     if(await tab.count())await p.getByRole('button',{name:'Схема',exact:true}).click();
    }else{
     assert.equal(await p.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    }
    const markers=sketch.locator('[data-tech-zoom-target="true"]');
    assert.equal(await markers.count(),1);
    await p.getByText('Связь с блоком',{exact:true}).click();
    await p.getByText(/артикулы и аналоги не подтверждены/i).first().waitFor();
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    const trigger=figure.getByRole('button',{name:'Увеличить схему'});
    await trigger.press('Enter');
    const dialog=p.getByRole('dialog',{name:'Увеличенная схема'});
    await dialog.waitFor();
    assert.equal(await dialog.locator('svg[data-volvo-fh4-climate]').count(),1);
    const scroll=dialog.getByRole('region',{name:'Область прокрутки схемы'});
    const visible=await scroll.evaluate(port=>{
     const mark=port.querySelector('[data-tech-zoom-target="true"]');
     if(!mark)return false;
     if(port.querySelectorAll('[data-tech-zoom-target="true"]').length!==1)return false;
     const r=mark.getBoundingClientRect(),v=port.getBoundingClientRect();
     const left=v.left+port.clientLeft,top=v.top+port.clientTop;
     return r.left>=left-1&&r.right<=left+port.clientWidth+1&&r.top>=top-1&&r.bottom<=top+port.clientHeight+1;
    });
    assert.ok(visible,`zoom must reveal ${c.id} without manual scrolling at ${w}×${h}`);
    const contacts=dialog.locator('[data-trace-contacts="true"]');
    if(!/-(f38|f80|a34b|a168)$/.test(c.id)){
     assert.equal(await contacts.count(),1);
     assert.match(await contacts.textContent(),/ · .*X2:\d+$/);
     if(c.id.endsWith('-a170'))assert.equal((await contacts.textContent()).trim(),'A170:1 · XC144:1 · X2:4');
     if(c.id.endsWith('-b236'))assert.equal((await contacts.textContent()).trim(),'B236:1 · XC140:10 · X2:11');
     const fullyVisible=await scroll.evaluate(port=>{
       const t=port.querySelector('[data-trace-contacts="true"]');
       if(!t)return false;
       const r=t.getBoundingClientRect(),v=port.getBoundingClientRect();
       const x=v.left+port.clientLeft,y=v.top+port.clientTop;
       return r.left>=x&&r.right<=x+port.clientWidth&&r.top>=y&&r.bottom<=y+port.clientHeight;
     });
     assert.ok(fullyVisible,`first view must show both contacts and pass-through: ${c.id} ${w}×${h}`);
     if(process.env.QA_SHOTS&&w===320&&/-(a170|b236)$/.test(c.id))
       await dialog.screenshot({path:resolve(process.env.QA_SHOTS,'volvo-ha-first-'+c.id+'-320.png')});
    }
    const back=dialog.getByRole('button',{name:'Назад к схеме'});
    assert.ok(await back.evaluate(e=>document.activeElement===e));
    if(c===selected[0]){
     if(process.env.QA_SHOTS)await dialog.screenshot({path:resolve(process.env.QA_SHOTS,'panel-zoom-'+w+'.png')});
     if(w<900){
      await scroll.evaluate(e=>{e.scrollLeft=0;e.scrollTop=0;});
      await p.waitForTimeout(70);
      assert.deepEqual(await scroll.evaluate(e=>[e.scrollLeft,e.scrollTop]),[0,0],'manual panning is not reset');
     }
    }
    if(w===1440)await p.keyboard.press('Escape');
    else await back.click();
    await dialog.waitFor({state:'hidden'});
    await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    if(process.env.QA_SHOTS&&w===390&&/-(f38|a170|b244|b240|b236)$/.test(c.id))await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real Volvo FH4 climate cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
