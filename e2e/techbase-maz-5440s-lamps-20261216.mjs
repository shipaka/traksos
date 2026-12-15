import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {MAZ_5440_S_LAMPS as cards} from '../server/src/domain/techbaseMaz5440SLamps.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://maz-s-lamp-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const ids=new Set(cards.map(c=>c.id));assert.equal(ids.size,12);
 const found=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents.filter(d=>ids.has(d.id));
 assert.equal(found.length,12);
 assert.equal(new Set(cards.map(c=>c.illustratedMaterial.placementSketch)).size,5);
 assert.equal((await t.api('GET','/api/public/techbase/materials/maz-5440-s-lamp-low/r1')).status,404);
 for(const c of found){
  const sourceCard=cards.find(x=>x.id===c.id);
  assert.deepEqual(c.catalogSearchAliases,sourceCard.catalogSearchAliases);
  assert.equal(c.materialParameters,undefined);
  assert.equal(c.url,undefined);
  assert.equal(c.source,'Документация производителя');
  assert.deepEqual(c.illustratedRef,{id:c.id,version:'r1'});assert.equal(c.illustratedMaterial,undefined);
  assert.equal((await t.api('GET',dir+'/materials/'+c.id+'/r2?audience=master',undefined,master.token)).status,404);
 }
 assert.equal((await t.api('GET',dir+'/materials/maz-5440-s-lamp-low/r1?audience=master',undefined,client.token)).status,403);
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
   const selected=w===390?cards:cards.filter(c=>/-(low|front-fog|side-marker|reverse|coupling)$/.test(c.id));
   assert.equal(selected.length,w===390?12:5);
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const search=p.getByRole('region',{name:'Поиск технических материалов'});
   await search.getByLabel('Марка техники').fill('МАЗ');
   const model=search.getByLabel('Модель',{exact:true});
   const q=search.getByLabel('Название, модель или система');
   const lamps=p.locator('a[href*="/material/maz-5440-s-lamp-"]');
   await model.fill(w===390?'5440С5-8580-031':'5440С9-570-031');
   await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
   for(const [terms,expected] of [
    ['4462.3431-05',['side-marker']],['4462.3431‑05',['side-marker']],
    ['h1',['high','low']],['24VP21W',['rear-fog','rear-turn','reverse','stop']],
    ['АКГ 24-70',['high','low']],['А   24–21',['rear-fog','rear-turn','reverse','stop']],
    ['4462.3431',[]],['4462.3431-0',[]],['АКГ 24-7',[]],['F19',[]],['A16 40F0E3',[]],
   ]){
    await q.fill(terms);
    if(expected.length)await lamps.first().waitFor({state:'attached'});
    const found=(await lamps.evaluateAll(links=>links.map(a=>a.href.match(/maz-5440-s-lamp-([a-z-]+)\/r1$/)?.[1]))).sort();
    assert.deepEqual(found,expected,terms);
   }
   await q.fill('4462.3431-05');
   await lamps.first().waitFor({state:'attached'});
   await model.fill('5440В9');
   await p.getByText('Для выбранных условий пока нет подтверждённых материалов.',{exact:false}).waitFor();
   assert.equal(await lamps.count(),0,'wrong model does not inherit a matching designation');
   await q.clear();
   for(const c of selected){
    await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('МАЗ');
    if(c===selected[0]){
     await form.getByLabel('Модель',{exact:true}).fill('5440В9');
     await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
     assert.equal(await p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true,includeHidden:true}).count(),0);
    }
    await form.getByLabel('Модель',{exact:true}).fill(w===390?'5440С5-8580-031':'5440С9-570-031');
    const section=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:c.system})});
    await section.waitFor({state:'visible'});
    if(await section.getAttribute('open')===null)await section.locator(':scope > summary').press('Enter');
    const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+c.title,exact:true});
    assert.equal(await link.locator('xpath=ancestor::article').locator('a[href^=http]').count(),0);
    await link.press('Enter');
    const figure=p.getByRole('figure');await figure.waitFor();
    const sketch=figure.locator('svg[data-maz-s-lamp="'+c.illustratedMaterial.placementSketch+'"]');await sketch.waitFor();
    assert.deepEqual(await sketch.evaluate(svg=>Array.from(svg.querySelectorAll('text')).filter(n=>{const b=n.getBBox();return b.x<5||b.x+b.width>635||b.y<0||b.y+b.height>360;}).map(n=>n.textContent)),[]);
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
    const marker=sketch.locator('[data-tech-zoom-target="true"]');
    assert.equal(await marker.count(),1);
    await p.getByText('Связь с блоком',{exact:true}).click();
    await p.getByText(/Контакты и цвета проводки не установлены/).waitFor();
    assert.deepEqual(await figure.locator('li b').allTextContents(),c.illustratedMaterial.path);
    assert.ok(reads.includes(dir+'/materials/'+c.id+'/r1'));
    assert.ok(await p.getByText('Версия r1',{exact:false}).isVisible());
    assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
    const trigger=figure.getByRole('button',{name:'Увеличить схему'});
    await trigger.press('Enter');
    const dialog=p.getByRole('dialog',{name:'Увеличенная схема'});
    await dialog.waitFor();
    assert.equal(await dialog.locator('svg[data-maz-s-lamp]').count(),1);
    const scroll=dialog.getByRole('region',{name:'Область прокрутки схемы'});
    const visible=await scroll.evaluate(port=>{
     const mark=port.querySelector('[data-tech-zoom-target="true"]');
     if(!mark||port.querySelectorAll('[data-tech-zoom-target="true"]').length!==1)return false;
     const r=mark.getBoundingClientRect(),v=port.getBoundingClientRect();
     const left=v.left+port.clientLeft,top=v.top+port.clientTop;
     return r.left>=left-1&&r.right<=left+port.clientWidth+1&&r.top>=top-1&&r.bottom<=top+port.clientHeight+1;
    });
    assert.ok(visible,`zoom must reveal ${c.id} without manual scrolling at ${w}×${h}`);
    const back=dialog.getByRole('button',{name:'Назад к схеме'});
    assert.ok(await back.evaluate(e=>document.activeElement===e));
    if(c===selected[0]){
     if(process.env.QA_SHOTS)await dialog.screenshot({path:resolve(process.env.QA_SHOTS,'zoom-'+w+'.png')});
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
    if(c.id.endsWith('-low')){
     const links=p.getByRole('region',{name:'Лампа и защита тягача'});
     await links.getByRole('link',{name:'F19 · ближний слева',exact:true}).click();
     await p.getByRole('figure').locator('svg[data-maz-s-lower]').waitFor();
     assert.ok(reads.includes(dir+'/materials/maz-5440-s-lower-f19/r1'));
     await p.getByRole('region',{name:'Лампа и защита тягача'}).getByRole('link',{name:'Ближний свет',exact:true}).click();
     await p.getByRole('figure').locator('svg[data-maz-s-lamp]').waitFor();
    }
    if(process.env.QA_SHOTS&&w===390&&/-(low|reverse|coupling)$/.test(c.id))await figure.screenshot({path:resolve(process.env.QA_SHOTS,c.id+'.png')});
   }
   assert.deepEqual(errors,[]);
   console.log(`PASS ${selected.length} real МАЗ-5440С5/С9 outside lighting cards: ${w}×${h}, exact maps through search and authenticated API`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
