// Real browser regression: authentication overlays approved public pages.
// This test never sends SMS and never authenticates a production account.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
if (!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Auth overlay smoke must use the local CI server');
await mkdir('e2e/shots/auth-overlay', { recursive: true });
const browser = await chromium.launch();
try {
  for (const width of [390, 1440]) {
    const context = await browser.newContext({ viewport: { width, height: 900 }, locale: 'ru-RU' });
    const page = await context.newPage();
    const errors = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(BASE + '/#/');
    const landing = page.locator('#public-home.owner20-home');
    await landing.waitFor();
    if(await page.locator('main.public-landing').count())throw Error(width + ': retired/native browser landing mounted');
    const entry = landing.locator('.owner20-signin[href="#/login"]');
    await entry.click();
    await page.waitForURL('**/#/login');
    const dialog = page.getByRole('dialog', { name: 'Вход по номеру телефона' });
    await dialog.waitFor();
    if(await page.locator('.trakbot-dock').count())throw Error(width+': interactive TrakBot behind auth modal');
    const reveal = await dialog.evaluate(el => ({
      panel: getComputedStyle(el).animationName,
      trace: getComputedStyle(el, '::before').animationName,
      light: getComputedStyle(el, '::after').animationName,
      button: getComputedStyle(el.querySelector('.btn:not(.ghost)')).animationName
    }));
    if (reveal.panel !== 'tr-auth-sheet-in' || reveal.trace !== 'tr-auth-trace' ||
        reveal.light !== 'tr-auth-glow-arrive' || reveal.button !== 'tr-auth-cta-warmth')
      throw Error(width + ': approved reveal/glow missing ' + JSON.stringify(reveal));
    if (!await landing.isVisible()) throw Error(width + ': landing was replaced by login');
    if (await landing.getAttribute('aria-hidden') !== 'true' || await landing.getAttribute('inert') === null)
      throw Error(width + ': public buttons are still accessible behind login dialog');
    if (await page.locator('.auth-desktop-showcase:visible').count())
      throw Error(width + ': old full-page cinematic login illustration returned');
    if (!await dialog.locator('input[type=password]').isVisible())
      throw Error(width + ': password login missing');
    await page.screenshot({ path: 'e2e/shots/auth-overlay/login-' + width + '.png', animations: 'disabled' });
    // Existing guest support stays behind sign-in for private tickets,
    // but public operator contacts must be reachable without credentials.
    const support=dialog.locator('.guest-auth-support');
    let legalState='error';
    await page.route('**/api/legal',route=>route.fulfill(legalState==='error'
      ? {status:503,json:{error:'unavailable'}}
      : {json:legalState==='empty'?{}:{phone:'+7 (999) 000-00-00',email:'help@example.test'}}));
    try {
      await support.locator('summary').click();
      await support.getByText('Не удалось загрузить контакты.',{exact:true}).waitFor();
      legalState='empty';
      await support.getByRole('button',{name:'Повторить загрузку контактов'}).click();
      await support.getByText('Контакты поддержки пока не опубликованы.',{exact:true}).waitFor();
      await support.locator('summary').click();
      legalState='ready';
      await support.locator('summary').click();
      await support.locator('a[href="mailto:help@example.test"]').waitFor();
      if(await support.locator('a[href="tel:+79990000000"]').count()!==1)
        throw Error(width+': public support phone not available');
      if(await dialog.locator('input[type=password]').count()!==1)
        throw Error(width+': guest assistance replaced the approved login form');
      await support.locator('summary').click();
    } finally { await page.unroute('**/api/legal'); }


    // Switching from login to client registration must not wipe the entered
    // phone, and must not accidentally send an SMS or start partner onboarding.
    await dialog.locator('input[type=tel]').fill('+7 999 111 22 33');
    await dialog.getByRole('button', { name: 'Нет аккаунта? Зарегистрироваться' }).click();
    await page.waitForURL('**/#/register');
    const signup = page.getByRole('dialog', { name: 'Регистрация в TrakSOS' });
    await signup.waitFor();
    const carried = (await signup.locator('input[type=tel]').inputValue()).replace(/\D/g,'');
    if (carried !== '79991112233') throw Error(width + ': phone lost when switching from login to registration: ' + carried);
    if (!await landing.isVisible()) throw Error(width + ': signup replaced public landing');
    // Local validation returns keyboard focus to the invalid registration field.
    let invalidPhoneRequests=0;
    await page.route('**/api/auth/code',route=>{invalidPhoneRequests++;return route.fulfill({status:400,json:{error:'unexpected_request'}});});
    try{
      const phoneField=signup.locator('input[type=tel]');
      await phoneField.fill('+7 99');
      await signup.getByRole('button',{name:'Получить код',exact:true}).click();
      await signup.getByRole('alert').filter({hasText:'Введите номер полностью: +7 и 10 цифр.'}).waitFor();
      if(!await phoneField.evaluate(el=>document.activeElement===el)||await phoneField.getAttribute('aria-invalid')!=='true'||
          await phoneField.getAttribute('aria-describedby')!=='auth-phone-format-error')
        throw Error(width+': invalid registration phone did not receive focus and error association');
      await phoneField.fill('+7 999 111 22 33');
      if(await phoneField.getAttribute('aria-invalid')!=='false'||await phoneField.getAttribute('aria-describedby')!==null||invalidPhoneRequests!==0)
        throw Error(width+': local phone correction retained error or requested SMS');
    }finally{await page.unroute('**/api/auth/code');}
    await page.screenshot({ path: 'e2e/shots/auth-overlay/register-' + width + '.png', animations: 'disabled' });

    await signup.getByRole('button', { name: 'Уже есть аккаунт? Войти по паролю' }).click();
    await page.waitForURL('**/#/login');
    await dialog.waitFor();
    if ((await dialog.locator('input[type=tel]').inputValue()).replace(/\D/g,'') !== '79991112233' ||
        await dialog.locator('input[type=password]').inputValue() !== '')
      throw Error(width + ': reverse registration transition lost phone or restored credentials');
    await dialog.getByRole('button', { name: 'Нет аккаунта? Зарегистрироваться' }).click();
    await page.waitForURL('**/#/register');
    await signup.waitFor();

    await page.getByRole('navigation', { name: 'Тип регистрации' })
      .getByRole('link', { name: 'Зарегистрироваться как партнёр' }).click();
    await page.waitForURL('**/#/join');
    const partner = page.getByRole('dialog', { name: 'Работать с TrakSOS' });
    await partner.waitFor();
    if (await page.locator('.guest-partner-mobile-preview:visible,.auth-desktop-showcase:visible').count())
      throw Error(width + ': redundant cinematic artwork returned in partner dialog');
    await partner.getByRole('button', { name: 'Мастер', exact: true }).click();
    if (!await partner.getByRole('button', { name: 'Автономщик', exact: true }).isVisible())
      throw Error(width + ': master specialties unavailable in partner dialog');
    await page.screenshot({ path: 'e2e/shots/auth-overlay/partner-' + width + '.png', animations: 'disabled' });

    await partner.locator('input[type=tel]').fill('+7 999 222 33 44');
    await partner.getByRole('button', { name: 'Уже есть аккаунт? Войти по паролю' }).click();
    await page.waitForURL('**/#/login');
    await dialog.waitFor();
    if ((await dialog.locator('input[type=tel]').inputValue()).replace(/\D/g,'') !== '79992223344' ||
        await dialog.locator('input[type=password]').inputValue() !== '')
      throw Error(width + ': reverse partner transition lost phone or restored credentials');
    await page.reload();
    await dialog.waitFor();
    if (await dialog.locator('input[type=tel]').inputValue() !== '+7 ')
      throw Error(width + ': one-shot login draft was not consumed');

    // Recovery is a dedicated route; reload must not change it to login.
    await dialog.locator('input[type=tel]').fill('+7 999 111 22 33');
    await dialog.getByRole('button',{name:'Забыли пароль?'}).click();
    await page.waitForURL('**/#/reset');
    const reset=page.getByRole('dialog',{name:'Восстановить пароль'});
    await reset.waitFor();
    if((await reset.locator('input[type=tel]').inputValue()).replace(/\D/g,'')!=='79991112233')throw Error('Recovery lost transition phone');
    await page.reload();
    await reset.waitFor();
    await reset.locator('input[type=tel]').fill('+7 999 111 22 33');
    let smsCalls=0;
    await page.route('**/api/auth/code',route=>{smsCalls++;return route.fulfill(smsCalls===1?{status:502,json:{error:'sms_rejected',message:'SMS.ru отклонил отправку. Проверьте баланс и ограничения SMS.ru; повторить можно после исправления.',requestId:'ci-auth'}}:{json:{sent:true}})});
    await page.route('**/api/auth/verify',route=>route.fulfill({status:400,json:{error:'wrong_code',message:'Неверный код'}}));
    try{
      await reset.getByRole('button',{name:'Получить код',exact:true}).click();
      await reset.getByRole('alert').filter({hasText:'Код обращения: ci-auth'}).waitFor();
      if(await reset.getByText(/Проверьте баланс/).count())throw Error('SMS provider diagnostics exposed to customer');
      await reset.getByRole('button',{name:'Получить код',exact:true}).click();
      const code=reset.locator('input[autocomplete=one-time-code]');
      await code.waitFor();
      if(!await reset.getByRole('button',{name:/Отправить код ещё раз через/}).isDisabled())throw Error('Missing resend cooldown');
      if(await reset.locator('input[type=password]').getAttribute('maxlength')!=='128')throw Error('Password bound missing');
      await code.fill('123456');
      await reset.locator('input[type=password]').fill('Synthetic-password-123');
      await reset.getByRole('button',{name:'Изменить пароль'}).click();
      await reset.locator('#auth-code-field-error').waitFor();
      if(await code.getAttribute('aria-invalid')!=='true'||!await code.evaluate(el=>document.activeElement===el))throw Error('Wrong code not focused and marked');
      if(await code.inputValue()!=='123456')throw Error('Wrong-code input lost');
      if(smsCalls!==2)throw Error('Unexpected SMS retry');
    }finally{await page.unroute('**/api/auth/code');await page.unroute('**/api/auth/verify');}
    await page.keyboard.press('Escape');
    await page.waitForURL('**/#/');
    // A changed hash can be observed before the router has committed its screen.
    await page.getByRole('dialog').waitFor({state:'hidden'});
    if (!await landing.isVisible()) throw Error(width + ': landing missing after closing modal');
    // Never auto-fill an unrelated user's phone on a direct registration visit.
    await page.goto(BASE + '/#/register');
    const direct = page.getByRole('dialog', { name: 'Регистрация в TrakSOS' });
    await direct.waitFor();
    if (await direct.locator('input[type=tel]').inputValue() !== '+7 ')
      throw Error(width + ': direct registration leaked a previous phone');
    await page.goto(BASE + '/#/login');
    await page.getByRole('dialog', { name: 'Вход по номеру телефона' }).waitFor();
    await page.locator('.tr-auth-backdrop').click({ position: {x: 5, y: 5} });
    await page.waitForURL('**/#/');
    await page.getByRole('dialog').waitFor({state:'hidden'});
    if (!await landing.isVisible()) throw Error(width + ': landing missing after backdrop close');
    if (errors.length) throw Error(width + ': JS errors ' + errors.join('; '));
    await context.close();
  }
  // Narrow and short viewport geometry, no credentials or SMS submissions.
  for(const [width,height] of [[320,640],[640,320]]){
    const context=await browser.newContext({viewport:{width,height},reducedMotion:'reduce',locale:'ru-RU'});
    try{
      const page=await context.newPage();
      for(const [path,name] of [['login','Вход по номеру телефона'],['register','Регистрация в TrakSOS'],['join','Работать с TrakSOS']]){
        await page.goto(BASE+'/#/'+path);
        const dialog=page.getByRole('dialog',{name});
        await dialog.waitFor();
        const geometry=await dialog.evaluate(el=>{
          const box=el.getBoundingClientRect(),close=el.querySelector('.tr-auth-close').getBoundingClientRect();
          return {left:box.left,right:box.right,top:box.top,bottom:box.bottom,closeWidth:close.width,closeHeight:close.height,scroll:el.scrollWidth,client:el.clientWidth};
        });
        if(geometry.left<0||geometry.right>width+1||geometry.top<0||geometry.bottom>height+1||geometry.closeWidth<44||geometry.closeHeight<44||geometry.scroll>geometry.client+1)
          throw Error(path+' '+width+'x'+height+' auth dialog overflow '+JSON.stringify(geometry));
        const controls=dialog.locator('form .btn,form .seg,form input.field,.guest-signup-kind a,.auth-entry-options button');
        for(const control of await controls.all()){
          if(!await control.isVisible())continue;
          await control.evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
          const g=await control.evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {h:r.height,l:r.left,r:r.right,hit:hit===el||el.contains(hit)};});
          if(g.h<44||g.l<0||g.r>width+1||!g.hit)throw Error(path+' compact auth control inaccessible '+JSON.stringify(g));
        }
        await dialog.locator('.tr-auth-close').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        await page.screenshot({path:'e2e/shots/auth-overlay/'+path+'-'+width+'x'+height+'.png'});
        await dialog.getByRole('button',{name:'Закрыть окно'}).click();
        await page.waitForURL('**/#/');
      }
    }finally{await context.close();}
  }
  // Accessibility: switching off motion must remove all decorative animation,
  // including the panel trace, flare and primary CTA.
  const reduced = await browser.newContext({viewport:{width:390,height:844},reducedMotion:'reduce',locale:'ru-RU'});
  try {
    const page=await reduced.newPage();
    await page.goto(BASE+'/#/login');
    const dialog=page.getByRole('dialog',{name:'Вход по номеру телефона'});
    await dialog.waitFor();
    const names=await dialog.evaluate(el=>[
      getComputedStyle(el).animationName,
      getComputedStyle(el,'::before').animationName,
      getComputedStyle(el,'::after').animationName,
      getComputedStyle(el.querySelector('.btn:not(.ghost)')).animationName
    ]);
    if(names.some(name=>name!=='none'))
      throw Error('Reduced-motion browser still animates auth: '+names.join(', '));
  } finally { await reduced.close(); }
  console.log('Approved browser guest overlays at 390px and 1440px: login, client, partner, Escape, outside click, glow and reduced motion OK');
} finally { await browser.close(); }
