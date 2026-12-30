// Real compiled SPA, synthetic local registration only. No live SMS, orders or payments.
import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://first-client-tour.fixture.invalid';
const root=resolve(process.env.QA_WEB_DIST??'web/dist');
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json','.webp':'image/webp','.jpg':'image/jpeg','.png':'image/png','.svg':'image/svg+xml','.woff2':'font/woff2'};
const id='11111111-2222-4333-8444-000000000057';
const user={id,name:'Учебный клиент',phone:'+79000000011',roles:['client'],owner_id:null};
const token='fixture-first-client';
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
try{
 for(const [width,height] of [[390,844],[1440,900]]){
  const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const page=await ctx.newPage();page.setDefaultTimeout(10000);
  const writes=[],errors=[],unexpected=[];let codeCount=0,verifyCount=0,registered=false,shopReads=0;
  try{
   page.on('pageerror',e=>errors.push(String(e)));
   page.on('console',m=>{if(m.text().includes('Section failed to render'))errors.push(m.text());});
   await ctx.addInitScript(()=>localStorage.setItem('traksos.cookie','1'));
   await ctx.routeWebSocket('**/ws?*',()=>{});
   await ctx.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname,m=q.method(),ok=json=>r.fulfill({json});
    if(u.origin!==base)return r.abort();
    if(m==='POST'&&a==='/api/auth/code'){
     codeCount++;writes.push(a);const p=q.postDataJSON();
     assert.equal(p.purpose,'register');assert.equal(p.accountType,'owner');assert.equal(p.phone.replace(/\D/g,''),'79000000011');
     return ok({sent:true,devCode:'123456'});
    }
    if(m==='POST'&&a==='/api/auth/verify'){
     verifyCount++;writes.push(a);const p=q.postDataJSON();
     assert.equal(codeCount,1);assert.equal(p.code,'123456');assert.equal(p.purpose,'register');assert.equal(p.accountType,'owner');assert.equal(p.acceptOffers,true);assert.equal(p.phone.replace(/\D/g,''),'79000000011');
     registered=true;return ok({token,user:{...user,inserted:true}});
    }
    if(m==='POST'&&a==='/api/auth/realtime-ticket'&&registered)return ok({ticket:'fixture-only'});
    if(m!=='GET'){unexpected.push(m+' '+a);return r.abort();}
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:'fixture'});
    if(a==='/api/me')return registered&&q.headers().authorization==='Bearer '+token?ok(user):r.fulfill({status:401,json:{error:'unauthorized'}});
    if(a==='/api/notifications/unread-count')return ok({count:0});
    if(a==='/api/me/offers')return ok([]);
    if(a==='/api/shop'){shopReads++;return ok({enabled:false,closedTitle:'Каталог запчастей пока закрыт'});}
    if(a==='/api/support/page')return ok({status:u.searchParams.get('status')??'open',page:Number(u.searchParams.get('page')??1),pageSize:30,total:0,items:[],serverNow:'2026-12-27T00:00:00.000Z'});
    if(a.startsWith('/api/'))return ok([]);
    const f=resolve(root,a==='/'?'index.html':'.'+a);if(!f.startsWith(root+'/'))return r.abort();
    return r.fulfill({path:f,contentType:mime[extname(f)]}).catch(()=>r.fulfill({status:404}));
   });
   await page.goto(base+'/#/');
   await page.locator('#public-home.owner20-home .owner20-signin[href="#/login"]').click();
   const login=page.getByRole('dialog',{name:'Вход по номеру телефона'});
   await login.getByRole('button',{name:'Нет аккаунта? Зарегистрироваться'}).click();
   const signup=page.getByRole('dialog',{name:'Регистрация в TrakSOS'});
   await signup.getByRole('button',{name:'Владелец / автопарк'}).click();
   await signup.locator('input[type=tel]').fill('+7 900 000 00 11');
   await signup.getByRole('checkbox').check();
   await signup.getByRole('button',{name:'Получить код',exact:true}).click();
   await signup.locator('input[autocomplete=one-time-code]').fill('123456');
   await signup.locator('input[type=password]').fill('Fixture-Only-2026!');
   await signup.getByRole('button',{name:'Зарегистрироваться',exact:true}).click();
   const tour=page.locator('.trakbot-onboarding'),group=tour.getByRole('group',{name:'Учебные кнопки'});
   await group.waitFor();assert.equal(codeCount,1);assert.equal(verifyCount,1);
   await tour.getByText(/Сам обзор не привязывает машину/).waitFor();
   await tour.getByRole('link',{name:'Нужна срочная помощь'}).click();
   await page.locator('main.client-sos-directions').getByRole('heading',{name:'Помощь в дороге',exact:true}).waitFor();
   await page.locator('main.client-sos-directions .client-sos-choice').first().waitFor();assert.equal(await tour.count(),0);
   const summary=page.locator('header details.account-menu > summary');
   if(await summary.isVisible()){
    await summary.click();const guidance=page.locator('header details.account-menu details[data-group="guidance"]');
    if(!(await guidance.evaluate(e=>e.open)))await guidance.locator(':scope > summary').click();
    await guidance.getByRole('link',{name:'Поддержка',exact:true}).click();
   }else{
    await page.locator('.tabbar a[href="#/menu"]').click();
    const menu=page.locator('main.tr-mobile-menu-page'),help=menu.locator('summary[aria-label="Помощь"]');
    if(!(await help.evaluate(e=>e.parentElement.open)))await help.click();
    await menu.getByRole('link',{name:'Поддержка',exact:true}).click();
   }
   await page.getByRole('heading',{name:'Поддержка',exact:true}).waitFor();assert.equal(await tour.count(),0);
   const tab=page.locator('.tabbar a[href="#/shop"]:visible');
   const side=page.locator('.desktop-sidebar a[href="#/shop"]:visible');
   if(await tab.count())await tab.first().click();else if(await side.count())await side.first().click();else if(await summary.isVisible()){
    await summary.click();
    const link=page.locator('header details.account-menu a[href="#/shop"]');
    const details=link.locator('xpath=ancestor::details[1]');
    if(!(await details.evaluate(e=>e.open)))await details.locator(':scope > summary').click();
    await link.click();
   }else{
    await page.locator('.tabbar a[href="#/menu"]').click();
    const menu=page.locator('main.tr-mobile-menu-page'),sections=menu.locator('summary[aria-label="Разделы кабинета"]');
    if(!(await sections.evaluate(e=>e.parentElement.open)))await sections.click();
    await menu.locator('a[href="#/shop"]').click();
   }
   await group.waitFor();assert.equal(new URL(page.url()).hash,'#/shop');assert.equal(shopReads,0);
   for(const [index,count] of [3,4,3,4].entries()){
    const next=tour.getByRole('button',{name:index===3?'Завершить обзор':'Дальше',exact:true});
    assert.equal(await next.isDisabled(),true);const topics=group.getByRole('button');assert.equal(await topics.count(),count);
    for(let i=0;i<count;i++){
     await topics.nth(i).click();assert.equal(await next.isDisabled(),i<count-1);
     if(index===0&&i===2){const hint=await tour.locator('.trakbot-onboarding-hint').innerText();assert.match(hint,/Водитель автопарка/);assert.match(hint,/приглашению или QR-коду/);}
    }
    await next.click();
   }
   const portal=page.locator('main.shop-entrance a[href="#/shop/parts"]');await portal.waitFor();assert.equal(await tour.count(),0);
   await portal.click();await page.waitForURL('**/#/shop/parts');
   const shop=page.getByRole('heading',{name:'Каталог запчастей пока закрыт',exact:true});await shop.waitFor();assert.ok(shopReads>0);
   const state=()=>page.evaluate(id=>JSON.parse(localStorage.getItem('traksos.first-role-tour.v1:'+id)??'null'),id);
   assert.equal((await state()).completed,true);await page.reload();await shop.waitFor();assert.equal(await tour.count(),0);assert.equal((await state()).completed,true);
   // Continue the same newly-created owner journey after the closed-Shop reload.
   const garageLink=page.locator('.tabbar a[href="#/garage"]:visible,.desktop-sidebar a[href="#/garage"]:visible').first();
   if(await garageLink.count())await garageLink.click();else if(await summary.isVisible()){
    await summary.click();
    const link=page.locator('header details.account-menu a[href="#/garage"]');
    const details=link.locator('xpath=ancestor::details[1]');
    if(!(await details.evaluate(e=>e.open)))await details.locator(':scope > summary').click();
    await link.click();
   }else{
    await page.locator('.tabbar a[href="#/menu"]').click();
    const link=page.locator('main.tr-mobile-menu-page a[href="#/garage"]');
    const details=link.locator('xpath=ancestor::details[1]');
    if(!(await details.evaluate(e=>e.open)))await details.locator(':scope > summary').click();
    await link.click();
   }
   await page.waitForURL('**/#/garage');
   const garage=page.locator('main.client-garage-page');
   await garage.waitFor();
   await garage.getByText('Ваш автопарк пока пуст',{exact:true}).waitFor();
   const compact=garage.getByRole('button',{name:/Добавить машину/});
   await compact.press('Enter');
   const addHeading=garage.locator('#garage-add-form').getByRole('heading',{name:'Добавить машину',exact:true});
   const el=await addHeading.elementHandle();
   try{await page.waitForFunction(e=>{
     const r=e.getBoundingClientRect();
     return document.activeElement===e&&e.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
   },el);}
   finally{await el?.dispose();}
   assert.equal(await tour.count(),0);assert.equal((await state()).completed,true);
   console.log('PASS first-client garage after closed catalogue and completed tour',width);
   assert.deepEqual(writes,['/api/auth/code','/api/auth/verify']);assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
   console.log('PASS actual first-client UI, SOS directions and Support, 14 controls, Shop closed state and reload',width);
  }catch(e){console.error('first-client rehearsal failed',width,String(e),(await page.locator('body').innerText()).slice(0,2000));throw e;}
  finally{await ctx.close();}
 }
}finally{await browser.close();}
