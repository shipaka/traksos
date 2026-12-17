import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {FORD_FMAX_ELECTRICAL as cards} from '../server/src/domain/techbaseFordFmax.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://fmax-release-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,22);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,22);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/ford-fmax-electrical-cab-kl30/r1?audience=master',undefined,client.token)).status,403);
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
   const selected=w===390?cards:cards.filter(c=>/(cab-kl30|chassis-kl30|roof-park|fms-can|trailer-stop)$/.test(c.id));
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const aliasForm=p.getByRole('region',{name:'Поиск технических материалов'});
   const mark=aliasForm.getByLabel('Марка техники'),model=aliasForm.getByLabel('Модель',{exact:true});
   const maxLinks=p.locator('a[href*="/material/ford-fmax-"]');
   const lineLinks=p.locator('a[href*="/material/ford-fline-"]');
   await model.fill('F-MAX');
   for(const name of ['Ford','Форд','Форд Тракс','Форд Трак']){
    await mark.fill(name); await model.fill('F-MAX'); assert.equal(await maxLinks.count(),22,name+' should find exact model');
    assert.equal(await lineLinks.count(),0,name+' should not mix models');
   }
   await mark.fill('Форд Трак'); await model.fill('F-LINE');
   assert.ok(await lineLinks.count()>0); assert.equal(await maxLinks.count(),0);
   await mark.fill('Форд Трак Неизвестный');
   assert.equal(await lineLinks.count(),0,'nearby unknown make stays unmatched');
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Ford Trucks');
    await form.getByLabel('Модель',{exact:true}).fill('F-MAX');
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    const diagram=figure.locator('svg[data-ford-fmax-circuit="'+c.illustratedMaterial.placementSketch+'"]');await diagram.waitFor();
    assert.deepEqual(await diagram.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(n=>{const b=n.getBBox();return b.x<5||b.x+b.width>635||b.y<0||b.y+b.height>420;}).map(n=>n.textContent)),[]);
    if(c.id.endsWith('-fms-can')){
     assert.equal(await diagram.getByText('I-CAN High · контакт 6',{exact:true}).count(),1);
     assert.equal(await diagram.getByText('I-CAN Low · контакт 9',{exact:true}).count(),1);
    }
    if(c===selected[0]){
     const inlineWidth=await diagram.evaluate(svg=>svg.getBoundingClientRect().width);
     const launcher=figure.getByRole('button',{name:'Увеличить схему'});
     await launcher.click();
     const zoom=p.getByRole('dialog',{name:'Увеличенная схема'});
     const enlarged=zoom.locator('svg[data-ford-fmax-circuit]');
     await enlarged.waitFor();
     assert.ok(await enlarged.evaluate(svg=>svg.getBoundingClientRect().width)>inlineWidth*1.25,
      'large view must visibly enlarge the actual diagram');
     const scroll=zoom.getByRole('region',{name:'Область прокрутки схемы'});
     assert.ok(await scroll.evaluate(el=>el.scrollWidth>el.clientWidth),
      'enlargement scrolls inside the dialog, not the page');
     if(process.env.QA_ZOOM_SHOTS)await zoom.screenshot({path:resolve(process.env.QA_ZOOM_SHOTS,'fmax-zoom-'+w+'.png')});
     if(w>=900)await p.keyboard.press('Escape');
     else await zoom.getByRole('button',{name:'Назад к схеме'}).tap();
     await zoom.waitFor({state:'hidden'});
     await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    }
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(process.env.QA_SHOTS&&w===390)await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   await form.getByLabel('Марка техники').fill('Ford Trucks');
   await form.getByLabel('Модель',{exact:true}).fill('F-MAX');
   await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
   const menu=p.locator('.techbase-tree-options');
   await menu.getByRole('button',{name:'Электрика надстройки и прицепа',exact:true}).click();
   for(const zone of ['Кабина','Шасси','Крыша кабины','Телематика FMS','Прицеп'])await menu.getByRole('button',{name:zone,exact:true}).waitFor();
   await menu.getByRole('button',{name:'Кабина',exact:true}).click();
   await menu.getByRole('button',{name:'Постоянное питание надстройки',exact:true}).click();
   await menu.getByRole('button',{name:'Схемы',exact:true}).click();
   const chosen=cards.find(c=>c.id.endsWith('-cab-kl30'));
   const button=menu.getByRole('button',{name:chosen.title,exact:true});
   await button.click();
   const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
   await reader.getByRole('heading',{name:chosen.title,exact:true}).waitFor();
   await reader.getByRole('button',{name:'Схема',exact:true}).click();
   await reader.locator('svg[data-ford-fmax-circuit="ford-fmax-cab"]').waitFor();
   await reader.getByRole('button',{name:'К списку раздела'}).click();
   await button.waitFor();
   assert.ok(await button.evaluate(e=>document.activeElement===e));
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real Ford F-MAX cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
