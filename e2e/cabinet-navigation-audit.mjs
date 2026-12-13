import { revealHeaderAccountLink } from './role-menu-interaction-20261207.mjs';
// Full non-destructive navigation audit for every staff, customer and performer cabinet.
// Runs after role-matrix.mjs and admin-master-switch.mjs on synthetic local accounts.
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
if (!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Cabinet navigation audit is restricted to local CI');

const accounts = [
  ['owner', '+79990000141', 'Test-Role-Only-2026!', '#/'],
  ['driver', '+79990000142', 'Test-Role-Only-2026!', '#/'],
  ['master', '+79992223344', 'TrakSOS-Test-2026!', '#/work'],
  ['moderator_master', '+79990000147', 'Test-Role-Only-2026!', '#/moderation'],
  ['tow', '+79990000143', 'Test-Role-Only-2026!', '#/work'],
  ['service', '+79990000144', 'Test-Role-Only-2026!', '#/base'],
  ['master_service', '+79990000146', 'Test-Role-Only-2026!', '#/base'],
  ['insurer', '+79990000145', 'Test-Role-Only-2026!', '#/insurance'],
  ['admin', '+79990000001', 'TrakSOS-Test-2026!', '#/admin'],
];
const browser = await chromium.launch();
const report = [];
try {
  for (const [kind, phone, password, initial] of accounts) {
    const response = await fetch(BASE+'/api/auth/login',{method:'POST',
      headers:{'content-type':'application/json'},body:JSON.stringify({phone,password})});
    if(!response.ok) throw Error(kind+': login fixture failed '+response.status);
    const {token}=await response.json();
    const ctx=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror', e=>errors.push(e.message));
    await page.addInitScript(t=>localStorage.setItem('traksos.token',t),token);
    // Persist the intended, already permitted workspace on the synthetic local account.
    // Route-specific effective mode alone does not survive navigation to shared pages.
    const modeByCabinet={owner:'client',driver:'client',master:'performer',tow:'performer',
      service:'service',master_service:'service',insurer:'insurer',admin:'admin',moderator_master:'moderator'};
    await page.addInitScript(mode=>localStorage.setItem('traksos.mode',mode),modeByCabinet[kind]);
    await page.goto(BASE+'/'+initial,{waitUntil:'domcontentloaded'});
    await page.locator('.account-menu > summary').waitFor();
    // Previous tests may publish a client offer. A user can have multiple
    // roles, but only the active cabinet's terms may cover its navigation.
    const offersResponse = await fetch(BASE+'/api/me/offers',{
      headers:{authorization:'Bearer '+token}});
    if(!offersResponse.ok)throw Error(kind+': failed loading required offer status');
    const offers = await offersResponse.json();
    const audienceByCabinet={
      owner:['client'],driver:['client'],master:['performer'],tow:['performer'],
      service:['performer'],master_service:['performer'],
      insurer:['insurer'],admin:[],moderator_master:[]
    };
    const activeAudiences=audienceByCabinet[kind]??[];
    const pendingOffers=offers.filter(item=>item.current && !item.accepted &&
      (item.audience==='privacy'||activeAudiences.includes(item.audience)));
    for(const item of pendingOffers){
      const modal=page.getByRole('dialog',{name:item.name});
      await modal.waitFor({state:'visible',timeout:12000});
      await modal.locator('input[type=checkbox]').check();
      await modal.getByRole('button',{name:'Принимаю'}).click();
      await modal.waitFor({state:'detached',timeout:12000});
    }
    // Catch stale PC and narrow-phone layouts in each real role, not only at 390px.
    for (const width of [320, 390, 1440]) {
      await page.setViewportSize({width, height: width === 1440 ? 900 : 844});
      const size = await page.evaluate(() => ({
        actual: document.documentElement.scrollWidth,
        available: document.documentElement.clientWidth,
      }));
      if (size.actual > size.available + 3)
        throw Error(kind + ': role layout overflows at ' + width + 'px');
    }

    if (kind === 'moderator_master') {
      // The primary moderator action must open the work queue, not personal support.
      for (const width of [320, 390, 1440]) {
        await page.setViewportSize({width,height:width===1440?900:844});
        const nav = page.locator(width===1440 ? '.desktop-sidebar .desktop-nav' : '.tabbar');
        const queue = nav.getByRole('link',{name:'Очередь поддержки',exact:true});
        if(await queue.count()!==1 || await queue.getAttribute('href')!=='#/moderation/support')
          throw Error('Moderator: missing or misdirected primary support queue at '+width);
        await queue.click();
        await page.waitForURL('**/#/moderation/support');
        await page.getByRole('button',{name:'Открытые',exact:true}).waitFor();
        await page.getByRole('button',{name:'Закрытые',exact:true}).waitFor();
        await page.goto(BASE+'/'+initial,{waitUntil:'domcontentloaded'});
        await page.locator('.account-menu > summary').waitFor();
      }
    }
    await page.setViewportSize({width:390,height:844});
    await page.locator('.account-menu > summary').click();
    const links=await page.locator('.account-menu nav a[href^="#/"]').evaluateAll(
      els=>els.map(el=>({href:el.getAttribute('href'),text:(el.textContent??'').trim()}))
    );
    if(links.length < 6)throw Error(kind+': almost empty cabinet menu');
    if(kind==='moderator_master'){
      const personal=links.filter(l=>l.href==='#/support');
      const queue=links.filter(l=>l.href==='#/moderation/support');
      if(personal.length!==1||personal[0].text!=='Моя поддержка'||
         queue.length!==1||queue[0].text!=='Очередь поддержки')
        throw Error('Moderator: personal support and work queue must be distinct');
    }
    // Every live role uses the same quick-report destination; it must carry
    // only the coarse screen label, never a user/order/vehicle identifier.
    const expectedOrigin={owner:'client_home',driver:'client_home',master:'master_workspace',
      moderator_master:'moderation',tow:'tow_workspace',service:'service_workspace',
      master_service:'service_workspace',insurer:'insurance',admin:'admin_workspace'}[kind];
    const expectedReport='#/support/new?diagnosticOrigin='+expectedOrigin;
    const quickReport=links.filter(l=>l.text==='Сообщить о проблеме');
    if(quickReport.length!==1||quickReport[0].href!==expectedReport)
      throw Error(kind+': incorrect quick report origin '+JSON.stringify(quickReport));
    const writes=[];
    const watch=request=>{
      if(request.method()==='POST'&&new URL(request.url()).pathname.startsWith('/api/support'))writes.push(request.url());
    };
    page.on('request',watch);
    const reportForm=async()=>{
      await page.getByRole('heading',{name:'Написать в поддержку',exact:true}).waitFor();
      const selected=page.getByRole('button',{name:'Не работает приложение',exact:true});
      await selected.waitFor();
      if(await selected.getAttribute('aria-pressed')!=='true')
        throw Error(kind+': quick report did not select technical topic');
      if(new URL(page.url()).hash!==expectedReport)
        throw Error(kind+': quick report route changed or exposed unexpected metadata');
      if(await page.getByRole('textbox',{name:'Описание проблемы'}).inputValue()!=='')
        throw Error(kind+': quick report unexpectedly populated private text');
    };
    const mobileHeaderReport=page.locator('.account-menu nav').getByRole('link',{name:'Сообщить о проблеме',exact:true,includeHidden:true});
    await revealHeaderAccountLink(mobileHeaderReport);await mobileHeaderReport.click();
    await reportForm();
    await page.goto(BASE+'/'+initial,{waitUntil:'domcontentloaded'});
    await page.locator('.account-menu > summary').waitFor();
    await page.setViewportSize({width:1440,height:900});
    await page.locator('.account-menu > summary').click();
    const desktopReport=page.locator('.account-menu nav').getByRole('link',{name:'Сообщить о проблеме',exact:true,includeHidden:true});
    await revealHeaderAccountLink(desktopReport);
    if(await desktopReport.getAttribute('href')!==expectedReport)throw Error(kind+': desktop quick report origin mismatch');
    await desktopReport.click();
    await reportForm();
    await page.goto(BASE+'/'+initial,{waitUntil:'domcontentloaded'});
    await page.setViewportSize({width:390,height:844});
    await page.locator('.account-menu > summary').waitFor();
    const menu=page.locator('.tabbar a[href="#/menu"]');
    if(await menu.count()){
      await menu.click();
      // Native details summary is an accessible disclosure, not a new button.
      const summary=page.locator('main.tr-mobile-menu-page summary[aria-label="Помощь"]');
      await summary.waitFor();
      await summary.click();
      const mobileReport=page.locator('main.tr-mobile-menu-page').getByRole('link',{name:'Сообщить о проблеме',exact:true});
      if(await mobileReport.getAttribute('href')!==expectedReport)throw Error(kind+': mobile Menu lost source screen');
      await mobileReport.click();
      await reportForm();
    }
    page.off('request',watch);
    if(writes.length)throw Error(kind+': opening quick report performed a support write');
    // Each account has its own direct economic explanation, not a generic
    // performer pricing page or unapproved commission in the customer menu.
    const financeMenu=links.find(l=>l.href==='#/economics');
    if(!financeMenu || !financeMenu.text.includes('Комиссии, баллы и рефералы'))
      throw Error(kind+': financial conditions and referral terms are missing from cabinet menu');
    await page.goto(BASE+'/#/economics',{waitUntil:'domcontentloaded'});
    await page.getByRole('heading',{name:'Комиссии, баллы и рефералы',exact:true}).waitFor();
    const guide=page.locator('section.economics-guide');
    await guide.waitFor({timeout:12000});
    const financeText=(await guide.innerText()).replace(/\s+/g,' ');
    if(!financeText.includes('Математика на примерах') &&
      !['admin','insurer'].includes(kind) && kind!=='moderator_master')
      throw Error(kind+': economics guide has no example math');
    if(kind==='owner'||kind==='driver') {
      if(!financeText.includes('10 500') || financeText.includes('исполнителю'))
        throw Error(kind+': owner financial example or role privacy incorrect');
    }
    if(kind==='master'||kind==='tow') {
      if(!financeText.includes('9 500') || financeText.includes('клиент оплачивает'))
        throw Error(kind+': performer financial example or role privacy incorrect');
    }
    if(kind==='insurer' && !financeText.includes('Универсальная комиссия'))
      throw Error(kind+': insurer must not inherit the master commission');


    // Invite bonuses are calculated with different role-specific caps.
    // This check also guards the registration welcome gift against stale FAQ text.
    const inviteLinks=links.filter(link=>link.href==='#/invite');
    if(inviteLinks.length!==1)throw Error(kind+': expected exactly one invitation menu link');
    {
      await page.locator('.account-menu > summary').click();
      const invite=page.locator('.account-menu nav a[href="#/invite"]');
      await revealHeaderAccountLink(invite);await invite.click();
      await page.waitForURL('**/#/invite');
      // The approved 617 hero renders before the referral API response.
      // Wait for the REAL points and share-link form, not the static hero title.
      await page.locator('.desktop-content > main input[readonly]').waitFor({state:'visible',timeout:12000});
      await page.locator('.desktop-content > main').getByText('Ваши баллы',{exact:true}).waitFor();
      const invitation=(await page.locator('main').textContent()??'').replace(/\s+/g,' ');
      if((kind==='owner'||kind==='driver') && !invitation.includes('не более 10% стоимости услуги'))
        throw Error(kind+': the invitation page shows the wrong client points cap');
      if(['master','tow','service','master_service'].includes(kind) &&
         (!invitation.includes('не более 50% фактически начисленной комиссии TrakSOS') ||
          !invitation.includes('акцией 0% списание баллов исполнителя равно нулю')))
        throw Error(kind+': the invitation page shows the wrong performer points cap');
      if(!invitation.includes('Приветственные баллы новому клиенту начисляются при регистрации'))
        throw Error(kind+': welcome reward timing contradicts actual referral logic');
    }
    const paths=[...new Set(links.map(l=>l.href))];
    if(kind!=='admin' && paths.some(path=>path.startsWith('#/admin/section')))
      throw Error(kind+': sees administrator menu routes');
    if(kind==='admin' && !paths.includes('#/admin/section/queue'))
      throw Error('Admin moderation shortcut missing');
    for(const href of paths){
      console.log('Navigating:',kind,href);
      await page.goto(BASE+'/'+href,{waitUntil:'domcontentloaded'});
      try {
        await page.locator('.app').waitFor({timeout:12000});
      } catch {
        throw Error(kind+': app shell did not render for '+href+
          ' (actual URL '+page.url()+', JS errors: '+errors.join('; ')+')');
      }
      const state=await page.evaluate(()=>({
        missing:document.querySelector('main')?.textContent?.includes('Такой страницы нет'),
        overflow:document.documentElement.scrollWidth>document.documentElement.clientWidth+3,
      }));
      if(state.missing)throw Error(kind+': dead link '+href);
      if(state.overflow)throw Error(kind+': horizontal overflow on '+href);
      if(errors.length)throw Error(kind+': script error at '+href+': '+errors.join('; '));
    }
    report.push({role:kind,visited:paths.length});
    await ctx.close();
  }
} finally {await browser.close();}
console.log('Validated all menu routes in local browser:',JSON.stringify(report));
