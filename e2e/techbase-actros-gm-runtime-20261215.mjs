import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_GM as cards} from '../server/src/domain/techbaseActros963Gm.ts';
const expected=[[9,10,2,10],[1,20,1,20],[30,20,37,20],[29,15,15,15],[37,15,39,15],[36,20,7,20],[28,10,41,10],[4,20,12,20],[15,20,26,20],[16,20,25,20],[31,15,10,20],[6,25,35,25]];

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-gm-carrier-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,12);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,12);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/BM963.*04\/2014/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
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
   const selected=cards;
   for(const [i,c] of selected.entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(c===selected[0]){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · GM/,includeHidden:true}).count(),0,'MP4 must not match MP3');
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
      const nextPage=p.locator('.techbase-tree-pages').getByRole('button',{name:'Следующая',exact:true});
      while(await systemButton.count()===0&&await nextPage.count()>0&&await nextPage.isEnabled()){
        const counter=p.locator('.techbase-tree-pages').getByRole('status');
        const before=(await counter.innerText()).trim();
        await nextPage.click();
        await counter.getByText(before,{exact:true}).waitFor({state:'hidden'});
      }
      await systemButton.click();
      await options.getByRole('button',{name:'Базовый модуль GM',exact:true}).click();
      await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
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
    await figure.getByRole('img',{name:'GM между A32 и A31 в главном держателе'}).waitFor();
    assert.deepEqual(c.illustratedMaterial.gmFuses.flatMap(r=>[Number(r.position.slice(1)),r.ratingA]),expected[i]);
    for(const row of c.illustratedMaterial.gmFuses){
      const entry=figure.locator('[data-gm-architecture="'+row.architecture+'"]');
      await entry.getByText(row.position+' · '+row.ratingA+' А',{exact:true}).waitFor();
      await entry.getByText(row.terminal?'Клемма '+row.terminal:'Клемма не указана в таблице',{exact:true}).waitFor();
    }
    await figure.getByText(/Артикул и заменители не подтверждены/).waitFor();
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+c.id+'/r1')).status,404);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.equal(await p.locator('main article a[href^=http]').count(),0);
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(i===0&&w<=390){
      await figure.getByRole('button',{name:'Увеличить схему',exact:true}).click();
      const popup=p.getByRole('dialog',{name:'Увеличенная схема'});
      await popup.waitFor();
      assert.ok(await popup.locator('svg[role=img]').first().evaluate(x=>x.getBoundingClientRect().width)>=600);
      const screen=popup.getByRole('region',{name:'Область прокрутки схемы'});
      assert.ok(await screen.evaluate(x=>x.scrollWidth>x.clientWidth));
      await popup.getByRole('button',{name:'Назад к схеме'}).click();
      await popup.waitFor({state:'hidden'});
      await p.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Увеличить схему');
    }
    if(process.env.QA_SHOTS&&w===390)await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} GM r1 cards with scoped SVG and SCA/single SAM: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
