import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_AUX_FUSES as cards} from '../server/src/domain/techbaseActros963AuxFuses.ts';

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
 const expected={a1:{f1:25,f2:10,f3:10,f4:10,f5:10,f6:15,f9:10,f10:15,f11:10,f12:15},a2:{f1:10,f2:20,f3:10,f4:15,f5:10,f6:10,f8:5}};
 for(const c of cards){
   const [,block,position]=c.id.match(/-(a[12])-(f\d+)$/);
   const p=c.materialParameters.rows[0];
   assert.equal(p.value,String(expected[block][position]));
   assert.equal(p.unit,'А');
   assert.match(p.condition,new RegExp(block.toUpperCase()+' '+position.toUpperCase()));
   assert.equal(/Только single SAM/.test(p.condition),block==='a1'&&position==='f11');
   assert.equal(c.illustratedMaterial.part,undefined);
 }
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 assert.ok(cards.every(c=>c.illustratedMaterial.path.every(label=>label.length<=38)),'labels must fit the authored map');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,17);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,17);
 for(const c of found){
  assert.equal(c.url,undefined);
  assert.match(c.warning,/BM963.*04\/2014/);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);assert.equal(c.materialParameters,undefined);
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

   for(const [i,c] of cards.filter(c=>/-a[12]-f1$/.test(c.id)).entries()){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    if(i===0){
      await form.getByLabel('Модель',{exact:true}).fill('Actros MP3');
      await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A[12] F/,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    if(i===0){
      const year=form.getByLabel('Год выпуска',{exact:true});
      await year.fill('2010');
      assert.equal(await p.getByRole('link',{name:/Открыть иллюстрацию: Actros 963 · A[12] F/,includeHidden:true}).count(),0);
      await year.fill('2013');
    }
    const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await group.waitFor();
    if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
    const cardLink=group.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    const year=form.getByLabel('Год выпуска',{exact:true});
    await year.fill('2013');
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
    await options.getByRole('button',{name:c.materialStructure.block.label,exact:true}).click();
    await options.getByRole('button',{name:c.materialStructure.component.label,exact:true}).click();
    await options.getByRole('button',{name:'Диагностика',exact:true}).click();
    await options.getByRole('button',{name:c.title+' Применимость к 2013 году не подтверждена',exact:true}).click();
    const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await reader.getByText('Применимость к 2013 году не подтверждена.',{exact:true}).waitFor();
    assert.equal(await reader.getByRole('region',{name:'Подтверждённые характеристики'}).count(),0);
    const tabs=reader.getByRole('group',{name:'Разделы карточки'});
    const overview=tabs.getByRole('button',{name:'Обзор',exact:true});
    const parameterTab=tabs.getByRole('button',{name:'Параметры',exact:true});
    assert.equal(await overview.getAttribute('aria-pressed'),'true');
    await parameterTab.focus();
    await p.keyboard.press('Enter');
    assert.equal(await parameterTab.getAttribute('aria-pressed'),'true');
    assert.equal(await overview.getAttribute('aria-pressed'),'false');
    assert.equal(await tabs.locator('button[aria-pressed="true"]').count(),1);
    const styling=await parameterTab.evaluate(el=>{
     const x=getComputedStyle(el);return [x.backgroundColor,x.backgroundImage,x.outlineStyle,x.outlineWidth,x.color,x.boxShadow,el.matches(':focus-visible')];
    });
    assert.equal(styling[0],'rgb(98, 67, 29)');
    assert.equal(styling[1],'none');
    assert.equal(styling[2],'solid');
    assert.equal(styling[3],'2px');
    assert.equal(styling[4],'rgb(255, 243, 212)');
    assert.ok(styling[5].includes('inset'));
    assert.equal(styling[6],true);
    assert.ok(await parameterTab.evaluate(el=>el.getBoundingClientRect().height>=44));
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    if(i===0&&w===1440){
     await p.emulateMedia({forcedColors:'active'});
     assert.equal(await parameterTab.evaluate(el=>getComputedStyle(el).borderTopWidth),'2px');
     await p.emulateMedia({forcedColors:'none'});
    }
    const params=reader.getByRole('region',{name:'Подтверждённые характеристики'});
    const expectedRow=c.materialParameters.rows[0];
    await params.getByText(expectedRow.value+' '+expectedRow.unit,{exact:true}).waitFor();
    await params.getByText(expectedRow.condition,{exact:true}).waitFor();
    if(process.env.QA_SHOTS&&w===390&&i%3===0)await reader.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'-params.png')});
    await reader.getByRole('button',{name:'Схема',exact:true}).click();
    const map=reader.getByRole('figure');await map.getByRole('img',{name:'Зона A1/A2 рядом с A31 в главном держателе'}).waitFor();
    assert.deepEqual(await map.locator('li b').allTextContents(),c.illustratedMaterial.path);
    await p.getByRole('button',{name:'Показать список результатов',exact:true}).click();
    assert.equal(await reader.count(),0);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
   }
   assert.deepEqual(errors,[]);
   console.log('PASS A1/A2 F1; amber tabs, exact keyboard focus, non-color marker, visible parameters and chart, no page overflow at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
