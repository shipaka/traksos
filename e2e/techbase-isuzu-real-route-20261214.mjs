import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
// Real released Isuzu record and positive/negative authorization reads.
// The only database is an explicitly named disposable PostgreSQL stand.
const d=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(d.hostname,'127.0.0.1');assert.equal(d.pathname,'/traksos_isuzu_stand');assert.equal(process.env.NODE_ENV,'test');
const base='http://isuzu-current-stand.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const id='isuzu-n-4hk1-nox-v1403', list='/api/techbase',mat=list+'/materials/'+id;
const t=await setup();
let browser;
try{
 const master=await t.login('+79995553420','master'),client=await t.login('+79995553421','client');
 const res=await t.api('GET',list+'?audience=master',undefined,master.token);assert.equal(res.status,200);
 const row=res.body.documents.find(d=>d.id===id);assert.deepEqual(row.illustratedRef,{id,version:'r1'});
 assert.equal(row.illustratedMaterial,undefined);
 const store=await t.api('GET','/api/shop',undefined,master.token);
 assert.equal(store.status,200);assert.equal(store.body.enabled,false);
 const detail=await t.api('GET',mat+'/r1?audience=master',undefined,master.token);
 assert.equal(detail.status,200);assert.equal(detail.body.illustratedMaterial.status,'approved');
 assert.deepEqual([detail.body.modelYearFrom,detail.body.modelYearTo],[2011,2011]);
 assert.equal((await t.api('GET',mat+'/r2?audience=master',undefined,master.token)).status,404);
 assert.equal((await t.api('GET',mat+'/r1?audience=master',undefined,client.token)).status,403);
 assert.equal((await t.api('GET',mat+'/r1?audience=master')).status,401);
 const driverRead=await t.api('GET',list+'?audience=driver',undefined,client.token);
 assert.equal(driverRead.status,200);assert.ok(!driverRead.body.documents.some(d=>d.id===id));
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
 for(const [w,h] of [[1440,900],[390,844],[320,568],[568,320]]){
  const c=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
    ...(w<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','stand-session');localStorage.setItem('traksos.mode','master');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   const writes=[],reads=[],errors=[],shopSearch=[];
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:process.env.QA_BUILD_REV??'unknown'}});
    if(a==='/api/me')return r.fulfill({json:{id:master.id,roles:['master'],name:'Учебный мастер'}});
    if(/^\/api\/shop\/(?:catalog\/)?search/.test(a))shopSearch.push(a);
    if(a===list||a.startsWith(list+'/materials/')||a==='/api/shop'){
     const x=await t.api('GET',a+u.search,undefined,master.token);
     reads.push([a,x.status]);return r.fulfill({status:x.status,json:x.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    const p=resolve(root,a==='/'?'index.html':'.'+a);if(!p.startsWith(root+'/'))return r.abort();
    try{return await r.fulfill({path:p,contentType:mime[extname(p)]});}catch{return r.fulfill({status:404});}
   });
   const p=await c.newPage();p.setDefaultTimeout(7500);p.on('pageerror',e=>errors.push(e.message));
   await p.goto(base+'/#/techbase/master');
   const search=p.getByRole('region',{name:'Поиск технических материалов'}),year=search.getByLabel('Год выпуска');
   await search.getByLabel('Марка техники').fill('Isuzu');
   await search.getByLabel('Модель',{exact:true}).fill('N series');
   await year.fill('2012');await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
   const link=p.getByRole('link',{name:'Открыть иллюстрацию: '+row.title,exact:true});
   assert.equal(await link.count(),0);
   await year.fill('2011');
   const group=p.locator('details.techbase-system').filter({has:p.locator('summary.techbase-system-title').filter({hasText:row.system})});
   await group.waitFor({state:'visible'});
   if(await group.getAttribute('open')===null)await group.locator(':scope > summary').press('Enter');
   await link.waitFor();await link.press('Enter');
   const figure=p.getByRole('figure');await figure.waitFor();assert.equal(await figure.locator('li b').count(),3);
   assert.equal(await p.getByRole('link',{name:'Найти в магазине'}).count(),0);
   assert.ok(await p.getByText(/Версия r1/).isVisible());
   assert.ok(reads.some(([path,status])=>path===mat+'/r1'&&status===200));
   assert.deepEqual(detail.body.illustratedMaterial.part,{manufacturer:'Isuzu',article:'8-98231-391-1',fit:'unverified'});
   assert.ok(await p.getByText('Совместимость не подтверждена.',{exact:true}).isVisible());
   await p.getByText('Связь с блоком',{exact:true}).click();
   assert.ok(await p.getByText(/P2201, P2206 или P2207.*P20C9/).isVisible());
   await p.getByText('Коды и что проверить',{exact:true}).click();
   assert.ok(await p.getByText(/Для U029D проверяйте цепь связи/).isVisible());
   const zoom=figure.getByRole('button',{name:'Увеличить схему'});
   await zoom.click();const dialog=p.getByRole('dialog',{name:'Увеличенная схема'});await dialog.waitFor();
   await dialog.getByRole('button',{name:'Назад к схеме'}).click();await dialog.waitFor({state:'hidden'});
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   await p.goBack();await link.waitFor();assert.equal(await year.inputValue(),'2011');
   await p.goto(base+'/#/shop?article=FIXTURE-PART-02');
   await p.getByRole('heading',{name:store.body.closedTitle||'Каталог запчастей пока закрыт'}).waitFor();
   assert.ok(await p.getByText('FIXTURE-PART-02',{exact:true}).isVisible());
   assert.ok(reads.some(([path,status])=>path==='/api/shop'&&status===200));
   assert.deepEqual(shopSearch,[]);assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
   console.log('PASS existing exact Isuzu r1 with actual HTTP, year filtering, zoom and Back',w,h);
  }finally{await c.close();}
 }
}finally{await browser?.close();await t.close();}
