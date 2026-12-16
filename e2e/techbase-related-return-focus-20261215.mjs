import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {ACTROS_963_HVAC_REMAINING as cards} from '../server/src/domain/techbaseActros963HvacRemaining.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://actros-963-hvac-dtc-stand.invalid',dir='/api/techbase';
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const catalogue=(await t.api('GET',dir+'?audience=master',undefined,master.token)).body.documents;
 const cases=[
  ['actros-963-climate-node-b928','actros-963-hvac-dtc-24f0e3','Коды','Точные коды HVAC A12b'],
  ['actros-963-climate-node-m20','actros-963-hvac-dtc-22f0e3','Коды','Точные коды HVAC A12b'],
  ['actros-963-climate-node-y49','actros-963-hvac-dtc-25f0e3','Коды','Точные коды HVAC A12b'],
  ['actros-cab-door-m3','actros-door-dtc-a16-40f0e3','Коды','Точные дверные коды A16 и A17'],
  ['actros-cab-door-heater','actros-door-dtc-a17-54f0e4','Коды','Точные дверные коды A16 и A17'],
  ['actros-door-dtc-a17-70f0e5','actros-cab-door-a29','Схема','Связанный дверной узел'],
 ];
 browser=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const context=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await context.addInitScript(()=>{localStorage.setItem('traksos.token','qa-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await context.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   let blocked=null,stalled=null;
   let releaseStall;

   await context.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'test-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV}});
    if(a===dir||a.startsWith(dir+'/materials/')){
     if(a===blocked)return r.fulfill({status:404,json:{error:'fixture removed'}});
     if(a===stalled)await new Promise(resolve=>{releaseStall=resolve;});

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

   let scenario=0;
   async function through(id,target,section){
    const c=catalogue.find(x=>x.id===id),d=catalogue.find(x=>x.id===target);
    assert.ok(c&&d,[id,target].join(' -> '));
    assert.equal((await t.api('GET',dir+'/materials/'+id+'/r1?audience=master',undefined,client.token)).status,403);
    assert.equal((await t.api('GET','/api/public/techbase/materials/'+id+'/r1')).status,404);
    await p.goto(base+'/?focus-case='+(++scenario)+'#/techbase/master',{waitUntil:'domcontentloaded'});
    const form=p.getByRole('region',{name:'Поиск технических материалов'});
    await form.getByLabel('Марка техники').fill('Mercedes-Benz');
    await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
    const lookup=form.getByLabel('Название, модель или система');
    await lookup.fill(c.title);
    await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам',exact:true}).click();
    const opts=p.locator('.techbase-tree-options');
    for(const node of [c.system,c.materialStructure.block.label,c.materialStructure.component.label,'Диагностика',c.title])
      await opts.getByRole('button',{name:node,exact:true}).click();
    const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await reader.getByRole('button',{name:section,exact:true}).press('Enter');
    const link=reader.locator('a[href$="/'+target+'/r1"]');
    await link.waitFor();
    await link.press('Enter');
    await p.getByRole('heading',{name:d.title,exact:true}).waitFor();
    return {c,reader,link,lookup,section};
   }
   for(const [id,target,section] of cases){
    const {c,reader,link,lookup}=await through(id,target,section);
    await p.goBack();
    await reader.getByRole('heading',{name:c.title,exact:true}).waitFor();
    await link.waitFor();
    await p.waitForFunction(href=>document.activeElement?.getAttribute('href')===href,await link.getAttribute('href'));
    assert.equal(await lookup.inputValue(),c.title);
    assert.equal(await reader.getByRole('button',{name:section,exact:true}).getAttribute('aria-pressed'),'true');
    assert.doesNotMatch(await p.evaluate(()=>JSON.stringify(history.state)),/B928|24f0e3|40f0e3|diagnostics|section/);
   }
   if(w===390){
    const first=cases[0];
    const missing=await through(...first);
    blocked=dir+'/materials/'+first[0]+'/r1';
    await p.goBack();
    const fallback=missing.reader.getByRole('link',{name:'Открыть отдельной страницей'});
    await missing.reader.getByText('Схема этой версии недоступна. Другую версию не подставляем.',{exact:true}).waitFor();
    await p.waitForFunction(href=>document.activeElement?.getAttribute('href')===href,await fallback.getAttribute('href'));
    blocked=null;
    const slow=await through(...first);
    stalled=dir+'/materials/'+first[0]+'/r1';
    const pending=p.waitForRequest(r=>new URL(r.url()).pathname===stalled);
    await p.goBack();
    await pending;
    const restart=slow.reader.getByRole('link',{name:'Открыть отдельной страницей'});
    await p.waitForFunction(href=>document.activeElement?.getAttribute('href')===href,await restart.getAttribute('href'));
    await p.keyboard.press('Tab');
    assert.notEqual(await restart.evaluate(el=>document.activeElement===el),true);
    stalled=null;
    releaseStall?.();
    await slow.link.waitFor();
    assert.equal(await slow.link.evaluate(el=>document.activeElement===el),false);
    console.log('PASS missing target fallback and focus not stolen after delayed material');
   }
   assert.deepEqual(errors,[]);
   console.log('PASS 6 embedded returns with exact restored focus and selected section at '+w+'×'+h);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
