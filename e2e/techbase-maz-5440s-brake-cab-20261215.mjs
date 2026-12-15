import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {MAZ_5440_S_BRAKE_CAB as cards} from '../server/src/domain/techbaseMaz5440SBrakeCab.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://maz-s-brake-cab-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,16);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,16);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/maz-5440-s-electronic-fuse-1-a/r1?audience=master',undefined,client.token)).status,403);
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
   const selected=w===390?cards:cards.filter(c=>/(fuse-1-a|fuse-2-v|fuse-3-a|pressure-rear|abs-obd)$/.test(c.id));
   assert.equal(selected.length,w===390?16:5);
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('МАЗ');
    if(c===selected[0]){
     await form.getByLabel('Модель',{exact:true}).fill('5440В9');
     await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
     assert.equal(await p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true,includeHidden:true}).count(),0);
    }
    const logical=w<=390?'5440С5-8580-031':'5440С9-570-031';
    const latin=logical.replace('С','C');
    const model=form.getByLabel('Модель',{exact:true});
    await model.fill(latin);
    if(c===selected[0]){
     const configId=w<=390?'maz-5440-c5-8580-031-configuration':'maz-5440-c9-570-031-configuration';
     const correct=p.locator('a[data-list-material="'+configId+'"]');
     const wrong=p.locator('a[data-list-material="'+configId.replace('-031-','-030-')+'"]');
     const query=form.getByLabel('Название, модель или система');
     const configGroup=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:/^Идентификация шасси и агрегатов/})});
     await configGroup.waitFor({state:'visible'});
     if(await configGroup.getAttribute('open')===null)await configGroup.locator(':scope > summary').press('Enter');
     await correct.waitFor();
     assert.equal(await wrong.count(),0,'adjacent full trim must not be substituted');
     await model.fill(logical);
     await correct.waitFor();assert.equal(await wrong.count(),0);
     await model.clear();await query.fill('МАЗ-'+latin);
     await configGroup.waitFor({state:'visible'});
     if(await configGroup.getAttribute('open')===null)await configGroup.locator(':scope > summary').press('Enter');
     await correct.waitFor();assert.equal(await wrong.count(),0);
     await query.clear();await model.fill(latin);
     const openTree=p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true});
     await openTree.click();
     const path=p.getByRole('navigation',{name:'Путь по каталогу',exact:true});
     assert.equal(await path.getByRole('button',{name:logical,exact:true}).getAttribute('aria-current'),'location');
     await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
     const card=p.locator('a[data-list-material="'+c.id+'"]');
     const cardGroup=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
     await cardGroup.waitFor({state:'visible'});
     if(await cardGroup.getAttribute('open')===null)await cardGroup.locator(':scope > summary').press('Enter');
     await card.press('Enter');await p.getByRole('figure').waitFor();
     await p.goBack({waitUntil:'domcontentloaded'});await card.waitFor();
     assert.equal(await model.inputValue(),latin);
     await p.waitForFunction(id=>document.activeElement?.getAttribute('data-list-material')===id,c.id);
     console.log('PASS MAZ Latin/Cyrillic, exact trim, scoped tree, and browser back',w,h);
    }
    const section=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await section.waitFor({state:'visible'});
    if(await section.getAttribute('open')===null)await section.locator(':scope > summary').press('Enter');
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    const sketch=figure.locator('svg[data-maz-s-brake-cab="'+c.illustratedMaterial.placementSketch+'"]');await sketch.waitFor();
    assert.deepEqual(await sketch.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(n=>{const b=n.getBBox();return b.x<5||b.x+b.width>635||b.y<0||b.y+b.height>350;}).map(n=>n.textContent)),[]);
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
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(c===selected[0]){
     await figure.getByRole('button',{name:'Увеличить схему'}).click();
     const dialog=p.getByRole('dialog',{name:'Увеличенная схема'});await dialog.waitFor();
     assert.equal(await dialog.locator('svg[data-maz-s-brake-cab]').count(),1);
     if(process.env.QA_SHOTS)await dialog.screenshot({path:resolve(process.env.QA_SHOTS,'zoom-'+w+'.png')});
     await dialog.getByRole('button',{name:'Назад к схеме'}).click();await dialog.waitFor({state:'hidden'});
    }
    if(process.env.QA_SHOTS&&w===390&&/(fuse-1-a|pressure-rear|abs-obd)$/.test(c.id))await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real МАЗ-5440С5/С9 brake/cab cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
