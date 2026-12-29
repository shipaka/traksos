import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const OUT = process.env.SHOTS_DIR ?? 'e2e/public-shots';
await mkdir(OUT, { recursive: true });

const browser = await chromium.launch({ headless: true });
const failures = [];
const results = [];

function check(value, message) {
  if (!value) throw new Error(message);
}

async function verifyPage(page, label) {
  await page.locator('.app').waitFor();
  const layout = await page.evaluate(() => {
    const viewport = document.documentElement.clientWidth;
    const overflow = document.documentElement.scrollWidth - viewport;
    const offending = [...document.querySelectorAll('input,button,a,section,main,header')]
      .filter(el => { const r = el.getBoundingClientRect(); return r.width > 0 && (r.right > viewport + 2 || r.left < -2); })
      .slice(0, 8).map(el => [el.tagName, el.className, Math.round(el.getBoundingClientRect().right)]);
    return { viewport, overflow, offending };
  });
  check(layout.overflow <= 2, label + ': horizontal scroll: ' + JSON.stringify(layout));
  check(layout.offending.length === 0, label + ': offscreen interactive/layout elements: ' + JSON.stringify(layout));
  results.push({ label, ...layout });
}

async function verifyMobileBrowserHome(page,suffix,width,mobile){
  const home=page.locator('#public-home.owner20-home');await home.waitFor();
  await home.getByRole('heading',{name:/Помощь в дороге.*Сервис и поддержка/i}).waitFor();
  check(await page.locator('main.public-landing').count()===0,'Retired browser mobile layout returned');
  const actions=home.locator('.owner20-hero-links');
  check(await actions.locator('a').count()===2 && await actions.locator('.owner20-alert[href="#/explore/sos"]').isVisible() && await actions.locator('.owner20-broadcast[href="#/explore/air"]').isVisible(),suffix+': shared SOS/Air hero missing');
  check(await actions.locator('a[href="#/login"],a[href="#/register"]').count()===0,'Hero duplicates entry actions');
  const header=home.locator('.owner20-top');
  check(await header.locator('.owner20-signin').isVisible()&&await header.locator('.owner20-mobile-register').isVisible(),suffix+': mobile login/registration missing');
  check(await header.locator('.owner20-mobile-search').isVisible(),suffix+': mobile search missing');
  check(await page.evaluate(()=>document.documentElement.classList.contains('traksos-browser')),suffix+': Chrome must use browser styling');
  const geometry=await home.evaluate(async root=>{
    const photo=root.querySelector('.owner20-photo'),lead=root.querySelector('.owner20-lead'),title=lead.querySelector('h1'),paragraph=lead.querySelector('p'),sos=lead.querySelector('.owner20-alert'),air=lead.querySelector('.owner20-broadcast');
    const r=photo.getBoundingClientRect(), l=lead.getBoundingClientRect(), t=title.getBoundingClientRect(), p=paragraph.getBoundingClientRect(), s=sos.getBoundingClientRect(), a=air.getBoundingClientRect();const style=getComputedStyle(photo,'::after');
    const img=new Image();img.src=style.backgroundImage.match(/url\(["']?([^"')]+)["']?\)/)?.[1]??'';await img.decode().catch(()=>{});
    const overlap=(x,y)=>x.left<y.right-1&&x.right>y.left+1&&x.top<y.bottom-1&&x.bottom>y.top+1;
    const contains=(x,y)=>x.left<=y.left+1&&x.right>=y.right-1&&x.top<=y.top+1&&x.bottom>=y.bottom-1;
    return {image:img.src,naturalWidth:img.naturalWidth,naturalHeight:img.naturalHeight,width:parseFloat(style.width),height:parseFloat(style.height),scale:style.backgroundSize,position:style.backgroundPosition,transform:style.transform,underLead:contains(r,l),underControls:contains(r,s)&&contains(r,a),overlap:overlap(t,p)||overlap(t,s)||overlap(t,a)||overlap(p,s)||overlap(p,a)||overlap(s,a),sosBottom:s.bottom,viewport:innerHeight,touch:Math.min(s.height,a.height),sosHit:sos.contains(document.elementFromPoint((s.left+s.right)/2,(s.top+s.bottom)/2))};
  });
  check(geometry.naturalWidth===1536&&geometry.naturalHeight===324&&geometry.image.endsWith('owner20-photo-background-approved-retouched.webp')&&Math.abs(geometry.width/geometry.height-439/324)<.02&&Math.abs(parseFloat(geometry.scale)-349.8861)<.02&&Math.abs(parseFloat(geometry.position)-49.68095)<.02&&geometry.transform==='none',suffix+': approved photo crop distorted or replaced '+JSON.stringify(geometry));
  check(geometry.underLead&&geometry.underControls&&!geometry.overlap&&geometry.touch>=44,suffix+': hero backdrop/text/actions misaligned '+JSON.stringify(geometry));
  if(mobile&&width<=430)check(geometry.sosBottom<=geometry.viewport&&geometry.sosHit,suffix+': SOS not usable in first viewport '+JSON.stringify(geometry));
  check(await page.locator('.track-guest-tabbar').count()===0,'Retired guest tabbar returned');
  const catalogue=header.locator('.owner20-compact-menu');await catalogue.locator('summary').click();
  for(const key of ['van','tow','sto','consult','parts','insurance','ecu','tech','inspection'])
    check(await catalogue.locator('.owner20-mobile-menu-services a[href="#/explore/'+key+'"]').isVisible(),suffix+': service missing '+key);
  await catalogue.getByRole('button',{name:'Сервисы',exact:true}).press('Enter');
  check(new URL(page.url()).hash==='#/'&&await page.locator('#public-services').evaluate(el=>document.activeElement===el),suffix+': services focus/path changed');
  const services=home.locator('.owner20-quick>a');check(await services.count()===5&&await home.locator('.owner20-features>a').count()===5&&await home.locator('.owner20-bottom>.owner20-bottom-card').count()===4,suffix+': shared approved service rows incomplete');
  await verifyPage(page,suffix+':home');
  if(width===320||width===390){
    const opener=page.getByRole('button',{name:'Развернуть карту партнёров',exact:true});const dialog=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
    await page.route('**/api/public/partner-map',route=>route.fulfill({json:{source:'verified_stationary_opt_in',points:[]}}));
    await page.route('https://tile.openstreetmap.org/**',route=>route.abort());
    try{for(const escape of [false,true]){await opener.click();await dialog.getByText(/Пока нет СТО, разрешивших/).waitFor();if(escape)await page.keyboard.press('Escape');else await dialog.getByRole('button',{name:'Закрыть карту',exact:true}).click();await dialog.waitFor({state:'detached'});await verifyPage(page,suffix+(escape?':map-escape-return':':map-return'));}}finally{await page.unroute('**/api/public/partner-map');await page.unroute('https://tile.openstreetmap.org/**');}
  }
  const phone=await home.locator('.owner20-bottom-app').evaluate(card=>{const box=card.getBoundingClientRect(),phone=card.querySelector('.traksos-app-phone').getBoundingClientRect();return {within:phone.left>=box.left-1&&phone.right<=box.right+1&&phone.bottom<=box.bottom+1,visible:phone.width>=178};});
  check(phone.within&&phone.visible,suffix+': approved app phone not contained');
  const legibility=await home.evaluate(root=>{
    const issues=[];for(const [i,card] of [...root.querySelectorAll('.owner20-quick>a,.owner20-feature')].entries()){
      const box=card.getBoundingClientRect();for(const el of card.querySelectorAll('b,small,p,.owner20-feature-cta')){const r=el.getBoundingClientRect();if(r.width&&r.height&&(r.left<box.left-2||r.right>box.right+2||r.top<box.top-2||r.bottom>box.bottom+2))issues.push(i+':'+el.tagName+' overflows');}
    }const map=root.querySelector('.owner20-map-source'),tag=root.querySelector('.owner20-map-demo-tag');if(!map||!getComputedStyle(map).backgroundImage.includes('owner20-artwork-sprite-retouched')||!tag||!tag.textContent.includes('ДЕМО'))issues.push('missing honest demo map');return issues;
  });check(!legibility.length,suffix+': mobile card/map text geometry '+JSON.stringify(legibility));
  const bot=await page.evaluate(()=>{const home=document.querySelector('#public-home'),dock=document.querySelector('.trakbot-dock');return {homeBottom:home.getBoundingClientRect().bottom,dockTop:dock.getBoundingClientRect().top,position:getComputedStyle(dock).position};});
  check(bot.position!=='fixed'&&bot.dockTop>bot.homeBottom-1,suffix+': TrakBot covers browser guest content');
  const launcher=page.getByRole('button',{name:'Открыть TrakBot'});await launcher.click();await page.getByRole('dialog',{name:'TrakBot — личный помощник'}).waitFor();await page.getByRole('button',{name:'Закрыть TrakBot'}).last().click();
}

// Keep the focus-visible keyboard submenu open despite unrelated pointer
// movement; pointer-only visitors retain the existing hover dismissal.
async function verifyGuestDesktopMenuFocus(page,suffix){
  const menu=await page.locator('.owner20-topnav').isVisible()
    ? page.locator('.owner20-topnav details').first()
    : page.locator('.owner20-compact-menu');
  for(const disclosure of [menu,page.locator('.owner20-region')]){
    const summary=disclosure.locator('summary');
    const first=disclosure.locator('a').first();
    await summary.hover();
    await summary.focus();
    await summary.press('Enter');
    await first.waitFor();
    await page.keyboard.press('Tab');
    check(await first.evaluate(el=>document.activeElement===el&&el.matches(':focus-visible')),
      suffix+': keyboard did not reach the first menu option');
    await page.mouse.move(2,2);
    check(await disclosure.evaluate(el=>el.open),suffix+': pointer leave hid keyboard-open menu');
    check(await first.evaluate(el=>document.activeElement===el),suffix+': pointer leave lost keyboard focus');
    await page.keyboard.press('Escape');
    check(await disclosure.evaluate(el=>!el.open),suffix+': Escape did not dismiss menu');
    check(await summary.evaluate(el=>document.activeElement===el),suffix+': Escape did not restore summary');
    await summary.click();
    await first.waitFor();
    await page.mouse.move(2,2);
    check(await disclosure.evaluate(el=>!el.open),suffix+': mouse-only leave no longer closes menu');
  }
  console.log('PASS guest desktop keyboard menus keep keyboard focus on pointer leave',suffix);
}

async function run(width, height, mobile, nativePreview = false) {
  const context = await browser.newContext({
    viewport: { width, height }, deviceScaleFactor: 1, isMobile: mobile,
    hasTouch: mobile, locale: 'ru-RU'
  });
  const page = await context.newPage();
  if (nativePreview) await page.addInitScript(() => {
    window.TrakSOSNative = {
      isApp: () => true, setSession: () => {}, pushToken: () => '',
      performerOnline: () => {}, appLockEnabled: () => false,
      setAppLockEnabled: () => false
    };
  });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  const suffix = width + 'x' + height + (nativePreview ? '-android-webview' : '');
  try {
    await page.goto(BASE + '/#/', { waitUntil: 'domcontentloaded' });
    if(width>=900 && !nativePreview){
      await page.locator('.owner20-home').waitFor();
      check(await page.locator('.owner20-quick>a').count()===5,suffix+': Nov20 PC primary row missing');
      check(await page.locator('.owner20-features>a').count()===5,suffix+': Nov20 PC feature row missing');
      check(await page.locator('.owner20-bottom>.owner20-bottom-card').count()===4,suffix+': Nov20 PC lower cards missing');
      await verifyPage(page,suffix+':new-desktop-home');
      await page.screenshot({path:OUT+'/home-'+suffix+'.png',fullPage:true});
      await verifyGuestDesktopMenuFocus(page,suffix);
      await page.goto(BASE+'/#/register');
      await page.getByRole('heading',{name:'Регистрация в TrakSOS'}).waitFor();
      await verifyPage(page,suffix+':register');
      await page.goto(BASE+'/#/join');
      await page.getByRole('heading',{name:'Работать с TrakSOS'}).waitFor();
      await verifyPage(page,suffix+':join');
      check(!errors.length,suffix+': JS errors '+errors.join('; '));
      return;
    }
    if(nativePreview){
      await page.locator('#tr-native-welcome-title').waitFor();
      await verifyPage(page,suffix+':native-home');
    } else {
      await verifyMobileBrowserHome(page,suffix,width,mobile);
    }
    await page.screenshot({ path: OUT + '/home-' + suffix + '.png', fullPage: true });

    await page.goto(BASE + '/#/register');
    await page.getByRole('heading', { name: /Регистрация в TrakSOS/ }).waitFor();
    check(await page.getByRole('button', { name: 'Владелец / автопарк' }).isVisible(), 'Owner option missing');
    const driver = page.getByRole('button', { name: 'Водитель автопарка' });
    check(await driver.isVisible(), 'Driver option missing');
    await driver.click();
    check(await driver.getAttribute('aria-pressed') === 'true', 'Driver option not selected');
    check(await page.getByText(/владелец сможет привязать/).isVisible(), 'Driver invite text missing');
    await verifyPage(page, suffix + ':register');
    await page.screenshot({ path: OUT + '/register-' + suffix + '.png', fullPage: true });

    // Realistic mocked SMS request: failure must remain visible; success
    // must open the code field. Never send a real message from CI.
    if (width === 390 && !nativePreview) {
      await page.getByRole('button', { name: 'Получить код' }).click();
      await page.getByRole('alert').getByText(/Введите номер полностью/).waitFor();
      let smsRejected = true;
      await page.route('**/api/auth/code', async route => {
        const response = smsRejected
          ? { error: 'sms_rejected', message: 'SMS.ru отклонил отправку.', requestId: 'e2e-sms-502' }
          : { phone: '+79990001234', sent: true };
        await route.fulfill({ status: smsRejected ? 502 : 200, contentType: 'application/json', body: JSON.stringify(response) });
      });
      await page.locator('.auth-desktop-form input[type=tel]').fill('+79990001234');
      await page.locator('.auth-desktop-form input[type=checkbox]').check();
      await page.getByRole('button', { name: 'Получить код' }).click();
      await page.getByRole('alert').getByText(/Код обращения: e2e-sms-502/).waitFor();
      check(await page.locator('input[autocomplete="one-time-code"]').count() === 0,
        suffix + ': SMS rejection must not pretend the code was sent');
      smsRejected = false;
      await page.getByRole('button', { name: 'Получить код' }).click();
      await page.locator('input[autocomplete="one-time-code"]').waitFor();
      await page.unroute('**/api/auth/code');
    }

    await page.goto(BASE + '/#/join');
    await page.getByRole('heading', { name: 'Работать с TrakSOS' }).waitFor();
    for (const name of ['Мастер', 'Эвакуаторщик', 'СТО', 'Страховой агент']) {
      check(await page.getByRole('button', { name: new RegExp('^'+name) }).isVisible(), 'Missing partner category: ' + name);
    }
    check(await page.locator('.auth-desktop-form .opt').count() === 4,
      suffix + ': partner registration must offer exactly 4 roles');
    check(await page.locator('.guest-partner-role').count() === 4,
      suffix + ': all four partner role options remain accessible');
    check(await page.getByRole('navigation',{name:'Тип регистрации'}).count() === 0,
      suffix + ': partner page repeats client registration tab');
    if (nativePreview) {
      const partnerImage = page.locator(mobile ? '.guest-partner-mobile-preview' : '.auth-desktop-showcase-photo');
      if (await partnerImage.isVisible())
        check((await partnerImage.evaluate(el => getComputedStyle(el).backgroundImage)).includes('tracksos-approved-hero-owner-20261119'),
          suffix + ': native signup must keep its approved truck artwork');
    } else {
      check(await page.locator('.tr-auth-panel[role="dialog"][aria-modal="true"]').isVisible(),
        suffix + ': browser signup must be an accessible overlay');
      check(await page.locator('.auth-desktop-showcase:visible,.guest-partner-mobile-preview:visible').count() === 0,
        suffix + ': duplicate cinematic illustration returned inside registration');
      check(await page.locator('.owner20-home').isVisible(),
        suffix + ': opening signup must preserve the approved guest page beneath');
    }
    check(await page.locator('.guest-partner-role[aria-pressed="true"]').count()===0,
      suffix + ': default partner role must not be preselected');
    await page.getByRole('button',{name:'Мастер',exact:true}).click();
    check(await page.getByRole('button',{name:'Автономщик',exact:true}).isVisible(),
      suffix + ': specializations not visible after selecting master');
    await verifyPage(page, suffix + ':join');
    await page.screenshot({ path: OUT + '/join-' + suffix + '.png', fullPage: true });

    await page.goto(BASE + '/#/login');
    await page.getByRole('heading', { name: 'Вход по номеру телефона' }).waitFor();
    check(await page.locator('input[type=password]').isVisible(), 'Password login unavailable');
    if (width === 390 && !nativePreview) {
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.getByRole('alert').getByText(/Введите номер телефона полностью/).waitFor();
      await page.locator('.auth-desktop-form input[type=tel]').fill('+79990001234');
      await page.locator('.auth-desktop-form input[type=password]').fill('Incorrect-E2E-Password');
      await page.route('**/api/auth/login', route => route.fulfill({
        status: 401, contentType: 'application/json',
        body: JSON.stringify({ error: 'invalid_login', message: 'Неверный пароль', requestId: 'e2e-login-401' })
      }));
      await page.getByRole('button', { name: 'Войти', exact: true }).click();
      await page.getByRole('alert').getByText(/Код обращения: e2e-login-401/).waitFor();
      await page.unroute('**/api/auth/login');
    }
    await verifyPage(page, suffix + ':login');
    await page.screenshot({ path: OUT + '/login-' + suffix + '.png', fullPage: true });

    // Guest auth return/re-entry regression for the approved final design.
    const entryActions = page.locator(nativePreview ? '.tr-native-welcome-actions' : '.owner20-top');
    const mainTitle = nativePreview ? page.locator('#tr-native-welcome-title') : page.getByRole('heading', { name: /Помощь в дороге.*Сервис и поддержка/i });
    const returnedHome = async (context) => {
      await mainTitle.waitFor();
      check(new URL(page.url()).hash === '#/', context + ': stale auth URL after Back');
    };
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await returnedHome('login');
    await entryActions.getByRole('link', { name: 'Войти', exact: true }).click();
    await page.locator('input[type=password]').waitFor();
    await page.getByRole('button', { name: 'Забыли пароль?' }).click();
    await page.getByRole('heading', { name: 'Восстановить пароль' }).waitFor();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await returnedHome('reset');
    await entryActions.getByRole('link', { name: 'Войти', exact: true }).click();
    await page.locator('input[type=password]').waitFor();
    await page.goto(BASE + '/#/');
    await entryActions.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
    await page.getByRole('heading', { name: 'Регистрация в TrakSOS' }).waitFor();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await returnedHome('register');
    await page.getByRole('link', { name: 'Зарегистрироваться', exact: true }).click();
    await page.getByRole('heading', { name: 'Регистрация в TrakSOS' }).waitFor();
    check(await page.getByRole('button', { name: 'Мастер', exact: true }).count()===0,
      suffix + ': partner registration must be separate from clients');
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await returnedHome('register-without-partners');

    await page.goto(BASE + '/#/join');
    await page.getByRole('heading', { name: 'Работать с TrakSOS' }).waitFor();
    await page.getByRole('button', { name: 'Назад', exact: true }).click();
    await returnedHome('join');
    await entryActions.getByRole('link', { name: 'Войти', exact: true }).click();
    await page.locator('input[type=password]').waitFor();

    await page.goto(BASE + '/#/');
    if(nativePreview){
      const services=page.locator('.tr-native-welcome-services');
      await services.locator('summary').click();
      check(await services.locator('nav a:visible').count()===6,suffix+': native service list incomplete');
      await verifyPage(page,suffix+':native-services');
    }else{
      await page.locator('.owner20-compact-menu > summary').click();
      await page.locator('.owner20-compact-menu nav').getByRole('link',{name:'О платформе'}).click();
      await page.getByRole('heading',{name:'Компания TrakSOS'}).waitFor();
      await verifyPage(page, suffix + ':company');
    }
    check(errors.length === 0, 'JS exceptions: ' + errors.join(' | '));
  } catch (e) {
    failures.push({ viewport: suffix, error: e.message });
  } finally {
    await context.close();
  }
}
try {
  for (const [w, h, mobile] of [
    [320, 720, true], [360, 780, true], [390, 844, true], [430, 932, true],
    [768, 1024, true], [1024, 768, false], [1440, 900, false]
  ]) await run(w, h, mobile);
  // Exercise authentication and Back from the distinct native welcome screen.
  await run(390, 844, true, true);
} finally {
  await browser.close();
}
console.log(JSON.stringify({ pagesChecked: results.length, failures, results }, null, 2));
if (failures.length) process.exitCode = 1;

// Independent exact-revision guest navigation and mobile control regression.
await import('./public-guest-entry-20261213.mjs');
