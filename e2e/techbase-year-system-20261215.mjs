import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_techbase_version_stand','disposable DB only');
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const assets=resolve(process.env.QA_WEB_PUBLIC??'web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const base='http://techbase-navigation-stand.invalid',dir='/api/techbase';
const transmission='КПП 715 · PowerShift 3',brakes='Тормозная система · ABS/EBS';
function sample(system,id,title){
 return {id,title,vehicleMake:'Mercedes-Benz',models:['Actros MP4'],modelYearFrom:2011,kind:'truck',componentMake:null,
  audience:'master',system,type:'diagnostics',language:'RU',source:'Стендовый пример',warning:'Только для проверки каталога.',
  access:'open',applicability:'model',reviewedOn:'2026-12-15',illustratedRef:{id,version:'r1'}};
}
const t=await setup();let browser;
try{
 const master=await t.login('+79995553530','master'),client=await t.login('+79995553531','client');
 const dirRes=await t.api('GET',dir+'?audience=master',undefined,master.token);
 assert.equal(dirRes.status,200);
 const live=dirRes.body.documents.find(x=>x.id.startsWith('mercedes-actros-mp4-powershift-')&&x.system===transmission);
 const seed=[sample(transmission,'qa-gearbox','Стендовая карточка коробки'),sample(brakes,'qa-brakes','Стендовая карточка тормозов')];
 if(process.env.QA_REQUIRE_REAL_ACTROS)assert.ok(live,'test requires the real Actros runtime data');
 const expected=live??seed[0],path=dir+'/materials/'+expected.id+'/r1';
 assert.equal(expected.modelYearFrom,2011);
 assert.equal(expected.modelYearTo,undefined);
 if(live){
   assert.ok(dirRes.body.documents.some(x=>x.system===brakes&&x.models.includes('Actros MP4')));
   assert.equal((await t.api('GET',path+'?audience=master',undefined,client.token)).status,403);
   assert.equal((await t.api('GET',path.replace('/r1','/r2')+'?audience=master',undefined,master.token)).status,404);
 }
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
     if(!live&&a===dir&&res.status===200)return r.fulfill({json:{...res.body,documents:[...res.body.documents,...seed]}});
     if(!live&&a===path)return r.fulfill({json:{...expected,version:'r1',
       illustratedMaterial:{status:'approved',caption:'Тестовая карта.',path:['Начало','Путь','Конец']}}});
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
   await p.goto(base+'/#/techbase/master',{waitUntil:'domcontentloaded'});
   const form=p.getByRole('region',{name:'Поиск технических материалов'});
   const year=form.getByLabel('Год выпуска',{exact:true});
   await form.getByLabel('Марка техники').fill('Mercedes-Benz');
   await form.getByLabel('Модель',{exact:true}).fill('Actros MP4');
   await year.fill('2010');
   assert.equal(await p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам'}).count(),0);
   assert.equal(await p.getByRole('link',{name:'Открыть иллюстрацию: '+expected.title,exact:true}).count(),0);
   await year.fill('2013');
   const open=p.getByRole('button',{name:'Открыть отфильтрованный каталог по разделам'});
   // Legacy view remains available unchanged; choose structured navigation with identical filters.
   await open.click();
   const menu=p.locator('.techbase-tree-options');
   await menu.getByRole('button',{name:transmission,exact:true}).waitFor();
   await menu.getByRole('button',{name:brakes,exact:true}).waitFor();
   await menu.getByRole('button',{name:transmission,exact:true}).click();
   await menu.getByRole('button',{name:'Диагностика',exact:true}).click();
   const selected=menu.getByRole('button',{name:expected.title+' Применимость к 2013 году не подтверждена',exact:true});
   await selected.click();
   const reader=p.getByRole('region',{name:'Чтение выбранного материала'});
   await reader.getByRole('heading',{name:expected.title,exact:true}).waitFor();
   await reader.locator('[data-year-applicability="unconfirmed"]').getByText('Применимость к 2013 году не подтверждена.').waitFor();
   await reader.getByRole('button',{name:'Схема',exact:true}).click();
   await reader.getByRole('figure').waitFor();
   assert.ok(reads.includes(path));
   if(process.env.QA_SHOTS&&w===390)await reader.screenshot({path:resolve(process.env.QA_SHOTS,'actros-year-system-390.png')});
   await reader.getByRole('button',{name:'К списку раздела'}).click();
   await selected.waitFor();
   assert.ok(await selected.evaluate(e=>e===document.activeElement));
   await year.fill('2010');
   assert.equal(await p.getByRole('region',{name:'Чтение выбранного материала'}).count(),0);
   assert.equal(await open.count(),0);
   assert.deepEqual(errors,[]);
   console.log(`PASS ${w}×${h}: ${live?'Actros draft runtime data':'synthetic catalog fixture'}, 2013 under real systems, 2010 excluded`);
  }finally{await context.close();}
 }
}finally{await browser?.close();await t.close();}
