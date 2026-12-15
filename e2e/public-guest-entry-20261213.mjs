import {chromium,devices} from 'playwright';
import fs from 'node:fs/promises';
import {resolve,extname} from 'node:path';
import {tmpdir} from 'node:os';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
const base='http://guest-services-regression.invalid',rev='guest-entry-regression';
const root=await fs.mkdtemp(resolve(tmpdir(),'traksos-guest-entry-'));
const shots=process.env.QA_SHOTS;
if(shots)await fs.mkdir(shots,{recursive:true});
await build({entryPoints:['web/src/main.tsx'],bundle:true,format:'esm',target:['es2018','chrome69'],jsx:'automatic',
  outfile:resolve(root,'app.js'),logLevel:'error',define:{'process.env.NODE_ENV':'"production"','__API_URL__':'""','__TRAKSOS_BUILD_REV__':JSON.stringify(rev)},
  external:['/*.webp','/*.png','/*.svg','/vehicles/*','/role-art/*','/feature-art/*'],loader:{'.css':'css','.svg':'dataurl'}});
const html=await fs.readFile('web/index.html','utf8');
await fs.writeFile(resolve(root,'index.html'),html.replaceAll('%BUILD%',rev.slice(0,8)));
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.webp':'image/webp','.jpg':'image/jpeg','.svg':'image/svg+xml','.png':'image/png'};
const b=await chromium.launch({executablePath:process.env.QA_CHROMIUM??process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const viewports=[[320,568,true],[390,844,true],[568,320,true],[390,844,false],[980,800,false],[1280,800,false],[1440,900,false]];
async function run([width,height,mobile,native=false]){
 const ctx=await b.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',
   reducedMotion:width===568?'reduce':'no-preference',...(mobile?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
 const page=await ctx.newPage();page.setDefaultTimeout(7500);
 const writes=[],errors=[],checks=[];
 const id=width+'x'+height+'-'+(native?'native-ui-stub':mobile?'mobile':'desktop');
 page.on('pageerror',e=>errors.push(String(e)));
 try{
  await ctx.addInitScript(native=>{
   localStorage.setItem('traksos.cookie','1');
   if(native)window.TrakSOSNative={isApp:()=>true,setSession:()=>{},pushToken:()=>'',performerOnline:()=>{},appLockEnabled:()=>false,setAppLockEnabled:()=>false};
  },native);
  await ctx.route('**/*',async r=>{
   const req=r.request(),u=new URL(req.url()),p=u.pathname;
   if(u.origin!==base)return r.abort();
   if(req.method()!=='GET'){writes.push(p);return r.abort();}
   if(p==='/api/health')return r.fulfill({json:{ok:true,sandbox:true,buildRevision:rev}});
   if(p==='/api/public/techbase')return r.fulfill({json:{cards:[]}});
   if(p==='/api/me')return r.fulfill({status:401,json:{error:'No login in guest fixture'}});
   if(p.startsWith('/api/'))return r.fulfill({json:[]});
   const file=resolve(root,p==='/'?'index.html':'.'+p);
   if(!file.startsWith(root+'/'))return r.abort();
   try{await fs.access(file);return r.fulfill({path:file,contentType:mime[extname(file)]});}catch{
     for(const dir of ['web/public','web/dist']){
       const asset=resolve(dir,'.'+p);
       if(!asset.startsWith(resolve(dir)+'/'))continue;
       try{await fs.access(asset);return r.fulfill({path:asset,contentType:mime[extname(asset)]});}catch{}
     }
     return r.fulfill({status:404,body:''});
   }
  });
  const start=()=>page.goto(base+'/#/');
  await start();
  if(native){
   const entry=page.locator('.tr-native-welcome-actions');
   await entry.getByRole('link',{name:'Зарегистрироваться',exact:true}).waitFor();
   assert.ok(await entry.getByRole('link',{name:'Войти',exact:true}).isVisible());
   assert.equal(await page.getByRole('button',{name:'Посмотреть услуги',exact:true}).count(),0);
   checks.push('native welcome retains its original entry actions (bridge stub)');
  }else if(width<900){
   const hero=page.locator('.public-brand-hero'), action=hero.getByRole('button',{name:'Посмотреть услуги',exact:true});
   const header=page.locator('.guest-header-actions');
   const services=page.locator('#public-services');
   await action.waitFor();assert.equal(await hero.locator('.public-actions :is(a,button)').count(),1);
   assert.ok(await action.evaluate(e=>e.getBoundingClientRect().width>=e.parentElement.getBoundingClientRect().width-2));
   assert.ok(await header.locator('a[href="#/login"]').isVisible()&&await header.locator('a[href="#/register"]').isVisible());
   assert.equal(await page.getByRole('link',{name:'Помощь на дороге',exact:true}).first().isVisible(),true);
   if(shots)await page.screenshot({path:resolve(shots,'home-'+id+'.png')});
   await action.press('Enter');
   assert.equal(new URL(page.url()).hash,'#/');
   assert.equal(await services.evaluate(e=>document.activeElement===e),true);
   const mainTiles=services.locator('a.public-service-tile');
   await page.keyboard.press('Tab');
   assert.equal(await mainTiles.first().evaluate(e=>e===document.activeElement),true);
   assert.ok(await mainTiles.first().evaluate(e=>{
    const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+r.width/2,(r.top+r.bottom)/2));
   }),'service after reveal is not reachable in viewport');
   if(shots)await page.screenshot({path:resolve(shots,'services-'+id+'.png')});
   checks.push('hero one CTA, header auth, SOS and keyboard focus');
   const frame=hero.locator('.public-hero-visual');
   const next=hero.getByRole('button',{name:'Следующее фото',exact:true});
   const dots=hero.locator('button.public-hero-dot');
   const geom=x=>x.evaluate(e=>[e.offsetLeft,e.offsetTop,e.offsetWidth,e.offsetHeight]);
   const startGeometry=await geom(next);
   const bg=()=>frame.evaluate(e=>getComputedStyle(e).backgroundImage);
   const original=await bg();
   assert.match(original,/tracksos-approved-hero-owner-20261119-retouched/);
   await next.press('Enter');
   await hero.getByRole('heading',{name:/Эвакуация грузовиков/}).waitFor();
   assert.match(await bg(),/traksos-service-scenes-desktop-hq/);
   const towPosition=await frame.evaluate(e=>getComputedStyle(e).backgroundPositionX);
   assert.deepEqual(await geom(next),startGeometry);
   await dots.nth(2).press('Enter');
   const link=hero.getByRole('button',{name:'Узнать о СТО',exact:true});await link.waitFor();
   const stoPosition=await frame.evaluate(e=>getComputedStyle(e).backgroundPositionX);
   assert.notEqual(towPosition,stoPosition);
   assert.deepEqual(await geom(next),startGeometry);
   for(const dot of await dots.all()){const box=await dot.boundingBox();assert.ok(box.width>=24&&box.height>=24);}
   checks.push('approved different slides and controls retain placement');
   await link.press('Enter');
   await page.waitForURL(base+'/#/explore/sto');
   checks.push('specific service context retained');
   await start();
   await header.getByRole('link',{name:'Зарегистрироваться',exact:true}).press('Enter');
   await page.getByRole('heading',{name:'Регистрация в TrakSOS'}).waitFor();
   assert.ok(await page.getByRole('button',{name:'Водитель автопарка',exact:true}).isVisible());
   await start();
   await header.getByRole('link',{name:'Войти',exact:true}).press('Enter');
   await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
   checks.push('browser header opens real registration and login');
  } else {
   const home=page.locator('.owner20-home');await home.waitFor();
   const menu=home.locator('.owner20-services-menu');
   const compact=home.locator('.owner20-compact-menu');
   if(width<=1150){
    await compact.locator('summary').press('Enter');
    const control=compact.getByRole('button',{name:'Сервисы',exact:true});
    await control.waitFor();
    await control.press('Enter');
    const quick=home.getByRole('navigation',{name:'Основные услуги'});
    assert.equal(new URL(page.url()).hash,'#/');
    assert.equal(await quick.evaluate(e=>e===document.activeElement),true);
    assert.equal(await compact.getAttribute('open'),null);
    const first=quick.getByRole('link',{name:/Выездной мастер/});
    await page.keyboard.press('Tab');
    assert.equal(await first.evaluate(e=>e===document.activeElement),true);
    assert.ok(await first.evaluate(e=>{
     const r=e.getBoundingClientRect();return e.contains(document.elementFromPoint(r.left+r.width/2,(r.top+r.bottom)/2));
    }));
    if(shots)await page.screenshot({path:resolve(shots,'compact-services-'+id+'.png')});
    checks.push('compact services does not open a single service');
   }else{
    await menu.locator('summary').press('Enter');
    assert.equal(await menu.getByRole('link',{name:'ТехБаза',exact:true}).getAttribute('href'),'#/explore/tech');
    assert.equal(await menu.getByRole('link',{name:'Техосмотр',exact:true}).getAttribute('href'),'#/explore/inspection');
    assert.equal(await menu.getByRole('link',{name:'Страхование',exact:true}).count(),1);
    if(shots)await page.screenshot({path:resolve(shots,'services-menu-'+id+'.png')});
    await menu.getByRole('link',{name:'Техосмотр',exact:true}).press('Enter');
    await page.waitForURL(base+'/#/explore/inspection');
    await start();await home.waitFor();
    await menu.locator('summary').press('Enter');
    await menu.getByRole('link',{name:'ТехБаза',exact:true}).press('Enter');
    await page.waitForURL(base+'/#/explore/tech');
    await page.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
    await start();await home.waitFor();
    checks.push('full menu routes to TechBase and inspection without duplication');
   }
   const region=home.locator('.owner20-region');
   await region.locator('summary').press('Enter');
   const sign=region.getByRole('link',{name:/Войти для проверки доступности/});
   assert.equal(await sign.getAttribute('href'),'#/login');
   assert.match(await region.textContent(),/укажите адрес заявки/);
   if(shots)await page.screenshot({path:resolve(shots,'region-'+id+'.png')});
   await sign.press('Enter');await page.waitForURL(base+'/#/login');
   await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
   checks.push('availability explicitly tells guest this opens login');
  }
  assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
  console.log('PASS guest service entry',id,checks.join('; '));
 }catch(e){if(shots)await page.screenshot({path:resolve(shots,'fail-'+id+'.png')}).catch(()=>{});throw e;}
 finally{await ctx.close();}
}
try{for(const group of [viewports.slice(0,4),viewports.slice(4),[[390,844,true,true]]])await Promise.all(group.map(run));}
finally{await b.close();await fs.rm(root,{recursive:true,force:true});}
