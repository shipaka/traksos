import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
import {setup} from '../server/test/helpers.ts';
import {dtcRevision} from '../server/src/domain/sharedDtcCatalog.ts';

const database=new URL(process.env.TEST_DATABASE_URL||'postgres://invalid/');
assert.equal(process.env.NODE_ENV,'test');
assert.equal(database.hostname,'127.0.0.1');
assert.equal(database.pathname,'/traksos_reader_directory_stand','disposable DB only');
const base='http://techbase-folders-stand.invalid',root=resolve('web/dist'),assets=resolve('web/public');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.webp':'image/webp','.webmanifest':'application/manifest+json'};
const t=await setup();let browser;
try{
 const master=await t.login('+79997623388','master');
 const owner=await t.login('+79997623389','client');
 browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
 for(const [width,height] of [[1440,900],[390,844],[320,568]])for(const audience of ['driver','master']){
  const actor=audience==='driver'?owner:master;
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',
   ...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  try{
   await c.addInitScript(mode=>{localStorage.setItem('traksos.token','fixture');localStorage.setItem('traksos.mode',mode);localStorage.setItem('traksos.cookie','1');},audience==='driver'?'client':'master');
   await c.routeWebSocket('**/ws?*',()=>{});
   const reads=[],errors=[];
   await c.route('**/*',async r=>{
    const req=r.request(),u=new URL(req.url()),a=u.pathname;
    if(u.origin!==base)return r.abort();
    if(a==='/api/auth/realtime-ticket'&&req.method()==='POST')return r.fulfill({json:{ticket:'fixture-only'}});
    if(req.method()!=='GET')return r.abort();
    if(a==='/api/me')return r.fulfill({json:{id:'qa-master',name:'Учебный мастер',roles:audience==='driver'?['client']:['master']}});
    if(a==='/api/health')return r.fulfill({json:{ok:true,sandbox:true}});
    if(a==='/api/techbase'||a.startsWith('/api/techbase/')){
     const res=await t.api('GET',a+u.search,undefined,actor.token);reads.push([a,res.status,u.searchParams]);
     return r.fulfill({status:res.status,json:res.body});
    }
    if(a.startsWith('/api/'))return r.fulfill({json:[]});
    for(const dir of [root,assets]){
      const f=resolve(dir,a==='/'?'index.html':'.'+a);if(!f.startsWith(dir+'/'))continue;
      try{return await r.fulfill({path:f,contentType:mime[extname(f)]});}catch{}
    }
    return r.fulfill({status:404,body:''});
   });
   const p=await c.newPage();p.on('pageerror',e=>errors.push(e.message));p.setDefaultTimeout(8000);
   await p.goto(base+'/#/techbase/'+audience);
   await p.getByRole('heading',{name:audience==='driver'?'ТехБаза водителя':'ТехБаза мастера'}).waitFor();
   if(audience==='driver'){
     await p.getByRole('heading',{name:'Материалы',exact:true}).waitFor();
     await p.getByText('0 найдено',{exact:true}).waitFor();
     assert.equal(await p.locator('.techbase-document').count(),0);
     await p.getByRole('button',{name:'Перейти к поиску кодов'}).click();
     const catalog=p.getByRole('region',{name:'Коды неисправностей'});
     await catalog.getByRole('checkbox',{name:'Поиск по модели техники'}).check();
     await catalog.getByRole('combobox',{name:'Марка',exact:true}).fill('Scania');
     assert.ok(await p.locator('#techbase-code-makes option[value="Scania"]').count()===1);
   }else{
     await p.goto(base+'/#/techbase/master/material/maz-5440-s-battery-pair/r1');
     await p.getByRole('heading',{name:/Стартерные батареи/}).first().waitFor();
     assert.ok(reads.some(([path,status])=>path==='/api/techbase/materials/maz-5440-s-battery-pair/r1'&&status===200));
   }
   assert.equal(await p.locator('main a[href^="http"],main a[href^="//"]').count(),0);
   assert.ok(await p.evaluate(()=>document.documentElement.scrollWidth<=document.documentElement.clientWidth+1));
   assert.deepEqual(errors,[]);
   console.log('PASS',width,audience,'internal material link and readonly vehicle selector, no external URLs');
  }finally{await c.close();}
 }
}finally{await browser?.close();await t.close();}
