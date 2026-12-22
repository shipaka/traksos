import { chromium, devices } from 'playwright';
const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const OUT = process.argv[2] ?? 'e2e/shots';
await (await import('node:fs/promises')).mkdir(OUT, { recursive: true });
const shot = async (page, name) => page.screenshot({ path: `${OUT}/${name}.png`, fullPage: false });
const errors = [];
import { revealHeaderAccountLink } from './role-menu-interaction-20261207.mjs';
// Mobile secondary links belong to the header drawer, not to a hidden desktop sidebar.
async function clickCabinetLink(page, name) {
  await page.locator('.account-menu > summary').click();
  const link=page.locator('.account-menu nav').getByRole('link', { name, exact: true, includeHidden: true });
  await revealHeaderAccountLink(link);await link.click();
}
async function checkCabinetMenu(page, expectedLinks, { shopTab = true } = {}) {
  const summary = page.locator('.account-menu > summary');
  await summary.waitFor();
  if (!(await summary.isVisible())) throw new Error('Cabinet menu is not visible');
  await summary.click();
  for (const label of expectedLinks) {
    const link = page.locator('.account-menu nav').getByRole('link', { name: label, exact: true, includeHidden: true });
    await revealHeaderAccountLink(link);
    if (!(await link.isVisible())) throw new Error('Missing accessible cabinet section: ' + label);
    const href = await link.getAttribute('href');
    if (!href || !href.startsWith('#/')) throw new Error('Invalid cabinet route for ' + label);
  }
  await summary.click();
  if (!shopTab) return; // Only client and masters have the parts catalog entry.
  const shop = page.locator('.account-menu nav a[href="#/shop"]');
  if(await shop.count() !== 1) throw Error('Parts catalogue must remain accessible in the account menu');
  if(await page.locator('.tabbar a[href="#/shop"]').count())
    throw Error('Android bottom tabs must not be overloaded by the closed parts catalog');
}
async function assertDashboardTheme(page, role) {
  const result = await page.evaluate(role => {
    const app = document.querySelector('.app');
    const client = role === 'client' ? app?.querySelector('.and19-workspace.and19-client') : null;
    // The client workspace is usable while orders load or await owner approval.
    // These states have no order panel, and its approved heading has no background.
    const card = role === 'client' ? client?.querySelector('.and19-services > a[href="#/sos"]')
      : document.querySelector('.and19-panel') ?? document.querySelector('.and19-cover') ?? document.querySelector('.card');
    const heading = client?.querySelector(':scope > .and19-cover');
    if (!app || !card || (role === 'client' && !heading)) return null;
    const css = getComputedStyle(app);
    return {
      theme: css.getPropertyValue('--accent').trim(),
      gradient: getComputedStyle(card).backgroundImage,
      heading: heading ? getComputedStyle(heading).backgroundImage : null,
      overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      widths: [document.documentElement.clientWidth, document.documentElement.scrollWidth],
      offenders: [...document.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > innerWidth + 2).slice(0, 6).map(e => [e.tagName, e.className, Math.round(e.getBoundingClientRect().right)]),
    };
  }, role);
  if (!result || result.theme.toLowerCase() !== '#ff7627' || !result.gradient.includes('gradient') || result.overflow ||
      (role === 'client' && result.heading !== 'none'))
    throw new Error('Dashboard theme regression (' + role + '): ' + JSON.stringify(result));
}


async function api(method, path, body, token) {
  const r = await fetch(BASE + path, { method, headers: { 'content-type': 'application/json', ...(token ? { authorization: 'Bearer ' + token } : {}) }, body: body ? JSON.stringify(body) : undefined });
  return r.json();
}

// «Фото с камеры»: PNG с шумом, чтобы после сжатия оставалось похоже на настоящий снимок
import { deflateSync } from 'node:zlib';
function noisePng(w = 480, h = 360) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type, data) => { const len = Buffer.alloc(4); len.writeUInt32BE(data.length); const td = Buffer.concat([Buffer.from(type), data]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([len, td, c]); };
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w * 3; x++) raw[y * (w * 3 + 1) + 1 + x] = Math.random() * 255;
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const browser = await chromium.launch();
const phone = { ...devices['Pixel 7'], deviceScaleFactor: 1 };
const mk = async () => {
  const ctx = await browser.newContext({ ...phone, locale: 'ru-RU', geolocation: { latitude: 59.93, longitude: 30.31 }, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  page.on('pageerror', (e) => errors.push('pageerror: ' + e.message));
  // Keep the original error gate and record failing response paths without
  // query strings, credentials, headers, bodies or tokens.
  const safePath = value => {
    try {const u=new URL(value);return u.origin+u.pathname;}
    catch {return '(unknown resource)';}
  };
  page.on('response', r => {
    if(r.status()>=400) console.error('HTTP '+r.status()+' '+r.request().method()+' '+r.request().resourceType()+' '+safePath(r.url())+' at '+safePath(page.url())+(page.url().includes('#/')?' route '+page.url().split('#')[1].split('?')[0]:''));
  });
  page.on('console', (m) => {
    if(m.type()!=='error'||m.text().includes('fonts.g')||m.text().includes('ERR_'))return;
    errors.push('console: '+m.text()+' ['+safePath(m.location().url)+':'+m.location().lineNumber+']');
  });
  return page;
};

// Exercise the three public flows without restoring removed registration roles.
async function login(page, phoneNum, how) {
  const password = 'TrakSOS-Test-2026!';
  if (how === 'hybrid') {
    // Legacy combined role is still valid in backend, but is not a fifth public choice.
    const c = await api('POST', '/api/auth/code', { phone: phoneNum, accountType: 'master_service' });
    if (!c.devCode) throw Error('Test code unavailable for combined role');
    const v = await api('POST', '/api/auth/verify', {
      phone: phoneNum, code: c.devCode, password, role:'master', accountType:'master_service'
    });
    if (!v.token) throw Error('Combined role registration rejected: '+JSON.stringify(v));
    await page.goto(BASE + '/#/login');
  } else if (how === 'client') {
    await page.goto(BASE + '/#/explore/van');
    const selected=page.getByRole('dialog',{name:'Вход по номеру телефона'});
    await selected.waitFor();
    await selected.getByRole('button',{name:'Нет аккаунта? Зарегистрироваться'}).click();
    await page.waitForURL('**/#/register');
    await page.getByRole('dialog',{name:'Регистрация в TrakSOS'}).waitFor();
  } else if (how === 'login') {
    await page.goto(BASE + '/#/login');
  } else {
    await page.goto(BASE + '/#/join');
    await page.getByRole('button', { name: how, exact: true }).click();
    if (how === 'Мастер') await page.getByRole('button', { name: 'Электрик', exact:true }).click();
  }
  await page.locator('input[type=tel]').fill(phoneNum);
  if (how === 'login' || how === 'hybrid') {
    await page.locator('input[type=password]').fill(password);
    await page.getByRole('button', { name: 'Войти', exact: true }).click();
    return;
  }
  // Partner forms offer an independent master+STO checkbox. Only the
  // explicitly labelled terms/privacy consent authorizes registration.
  await page.getByRole('checkbox', { name: /Согласен с (агентским договором|офертой).*обработку персональных данных/ }).check();
  await page.getByRole('button', { name: 'Получить код' }).click();
  const codeHint = page.getByText(/Тестовый режим: код/);
  const error = page.locator('form [role=alert]');
  await codeHint.or(error).first().waitFor();
  if (await error.isVisible()) throw Error('Registration rejected: '+await error.innerText());
  const hint = await codeHint.textContent();
  await page.locator('input[autocomplete=one-time-code]').fill(hint.match(/\d{4}/)[0]);
  await page.locator('input[type=password]').fill(password);
  await page.getByRole('button', { name: 'Зарегистрироваться' }).click();
}

// Админ — через API
const c = await api('POST', '/api/auth/code', { phone: '+79990000001' });
const admin = await api('POST', '/api/auth/verify', { phone: '+79990000001', code: c.devCode, password: 'TrakSOS-Test-2026!' });

// Мастер
const m = await mk();
await login(m, '+79992223344', 'Мастер');
await m.waitForURL(/work\/profile/);
await m.locator('input[placeholder="Имя, как увидят клиенты"]').fill('Иван');
await m.getByRole('button', { name: 'Самозанятый' }).click();
await m.locator('input[placeholder="ИНН, 12 цифр"]').fill('780000000001');
await m.locator('input[placeholder="Марка: Lada Largus"]').fill('Lada Largus');
await m.locator('input[placeholder="Госномер"]').fill('а123вс78');
await shot(m, '01-master-profile');
await m.getByRole('button', { name: 'Дальше — добровольная проверка' }).click();
// Опциональная фото-проверка остаётся доступной после сохранения профиля
await m.waitForURL(/work\/docs/);
await m.getByText(/^0 из \d$/).waitFor();
const n = await m.locator('input[type=file]').count();
for (let i = 0; i < n; i++) {
  await m.locator('input[type=file]').nth(i).setInputFiles({ name: 'photo.png', mimeType: 'image/png', buffer: noisePng() });
  await m.getByText(`${i + 1} из ${n}`).waitFor({ timeout: 10000 });
}
await shot(m, '01b-master-docs');
await m.getByRole('button', { name: 'Отправить на проверку' }).click();
await m.getByText('На проверке у модератора').waitFor();

// Модератор принимает фото и одобряет мастера в своей очереди
const a = await mk();
await login(a, '+79990000001', 'login');
// Админ входит по номеру — сразу в админку, без выбора роли
try {
  await a.waitForURL(/#\/admin(?:\/|$)/, { timeout: 15000 });
} catch (error) {
  const diagnostics = {
    url: a.url(),
    loginError: await a.locator('[role="alert"], .error, .banner.bad').allTextContents(),
    visibleText: (await a.locator('body').innerText()).slice(0, 1800),
    pageErrors: errors.slice(-10),
  };
  throw new Error('Admin login did not reach the dashboard: ' + JSON.stringify(diagnostics), { cause: error });
}
// Approved admin verification is a protected work section, not the retired homepage tab.
await a.goto(BASE + '/#/admin/section/verify');
try {
  await a.getByRole('heading', { name: 'Проверка', exact: true }).waitFor();
} catch (error) {
  const route = new URL(a.url()).hash.split('?')[0];
  const section = await a.locator('.admin-stage').getAttribute('aria-label').catch(() => null);
  throw new Error('Admin verification navigation failed: ' + JSON.stringify({route, section}), {cause:error});
}
await a.getByText('Отправил').waitFor();
for (let i = 0; i < n; i++) {
  await a.getByRole('button', { name: 'Принять' }).first().click();
  await a.waitForTimeout(400);
}
await shot(a, '01c-admin-verify');
const reviewFlags=a.getByRole('checkbox',{name:'Я проверил указанные замечания'});
if(await reviewFlags.count())await reviewFlags.check();
await a.getByRole('button', { name: 'Одобрить' }).click();
await a.getByText('Нет документов, ожидающих проверки',{exact:true}).waitFor();
// Arm the response listener before opening the work screen or enabling the
// line. The browser permission alone is not proof of server acceptance.
const gpsReceipt=m.waitForResponse(async response=>{
  if(new URL(response.url()).pathname!=='/api/performer/location'||
    response.request().method()!=='POST'||!response.ok())return false;
  const body=await response.json().catch(()=>null);
  return body?.ok===true&&body.accepted!==false;
},{timeout:30_000});
await m.goto(BASE + '/#/work');
// The shared availability control uses the approved status picker, not the retired binary switch.
const availabilityPicker = m.getByRole('button', { name: /^Статус ·/ });
await availabilityPicker.waitFor({ timeout: 10000 });
if (!/^Статус · На линии(?:\s|$)/.test(await availabilityPicker.innerText())) {
  await availabilityPicker.click();
  await m.getByRole('button', { name: 'На линии', exact: true }).click();
}
await m.getByRole('button', { name: /^Статус · На линии(?:\s|$)/ }).waitFor();
await m.getByRole('searchbox', { name: /Поиск по своим заявкам/ }).waitFor();
await gpsReceipt;
await m.getByText(/Геолокация получена сервером/).waitFor();
await assertDashboardTheme(m, 'master');
await checkCabinetMenu(m, ['Профиль исполнителя', 'Финансы и выплаты', 'Проверка и документы', 'История заявок', 'Оферта'], { shopTab: false });
// Mobile search is role-scoped and offers honest empty results before any jobs.
// It must not route to the global user/partner registry.
const masterSearch=m.getByRole('searchbox',{name:/Поиск по своим заявкам/});
await masterSearch.waitFor();
await masterSearch.fill('НЕСУЩЕСТВУЮЩАЯ-ЗАЯВКА-00991');
await m.getByText('Ничего не найдено. Проверьте номер или переключите фильтр.').waitFor();
await m.getByRole('button',{name:'Входящие',exact:true}).click();
await m.getByRole('region',{name:'Найденные заявки'}).waitFor();
await masterSearch.fill('');
await m.getByRole('button',{name:'Мои',exact:true}).click();
await m.getByRole('button',{name:'Свернуть поиск'}).click();
await shot(m, '02-master-online');

// Клиент
const k = await mk();
await login(k, '+79991112233', 'client');
// Регистрация после выбора выездной помощи открывает нужный раздел SOS.
await k.waitForURL(/#\/sos/);
await k.getByRole('button', { name: /Выездной мастер/ }).waitFor();
// A new customer must still reach SOS, then complete the actual first tour
// before returning to regular home. Do not seed or bypass the tour flag.
await k.goto(BASE + '/#/');
const firstTour = k.locator('.trakbot-onboarding');
await firstTour.waitFor();
if(await firstTour.getByRole('link',{name:'Нужна срочная помощь'}).getAttribute('href')!=='#/sos')
  throw Error('First tour hid the SOS entry');
const onboardingWrites=[];
const trackOnboardingWrites=request=>{
  const {pathname}=new URL(request.url());
  if(request.method()!=='GET'&&/^\/api\/(?:orders|bookings|shop\/orders)(?:\/|$)/.test(pathname))onboardingWrites.push(pathname);
};
k.on('request',trackOnboardingWrites);
try{
  for(const [i,count] of [3,4,3,4].entries()){
    const advance=firstTour.getByRole('button',{name:i===3?'Завершить обзор':'Дальше',exact:true});
    const buttons=firstTour.getByRole('group',{name:'Учебные кнопки'}).getByRole('button');
    if(await buttons.count()!==count||!await advance.isDisabled())throw Error('Incorrect first-tour step '+(i+1));
    for(let n=0;n<count;n++)await buttons.nth(n).click();
    await advance.click();
  }
  await firstTour.waitFor({state:'detached'});
  if(onboardingWrites.length)throw Error('First tour submitted an order: '+onboardingWrites.join(', '));
}finally{k.off('request',trackOnboardingWrites);}
await k.locator('.and19-client .and19-services > a[href="#/sos"]').first().waitFor();
await assertDashboardTheme(k, 'client');
await checkCabinetMenu(k, ['История заявок', 'Мой гараж', 'Мой автопарк', 'Оферта', 'Профиль и настройки']);
await shot(k, '03-client-home');
// Mobile browser and Android APK both use the approved responsive .and19-client workspace.
// Home and SOS share the direction-first flow.
await k.locator('.and19-client .and19-services > a[href="#/sos"]').first().click();
await k.getByRole('button', { name: /Выездной мастер/ }).click();
await k.getByRole('link', { name: /Электрик/ }).first().click();
await k.getByRole('button', { name: /Вызвать мастера/ }).click(); // рано: подсветит, чего не хватает
await k.getByText('Осталось:').waitFor();
await k.locator('textarea').first().fill('Требуется диагностика электрики');
await k.locator('select[aria-label="Марка"]').selectOption('Scania');
await k.locator('select[aria-label="Модель"]').selectOption('R-серия');
await k.locator('select[aria-label="Год выпуска"]').selectOption('2012');
await k.locator('input[placeholder^="Адрес"]').fill('Тосно, М-11, стоянка у АЗС');
await k.getByRole('button', { name: 'Ленинградская область' }).click();
await k.getByRole('button', { name: /Тосно/ }).click();
const nearSort=k.getByRole('button',{name:'Ближе',exact:true});
const fastSort=k.getByRole('button',{name:'Быстрее приедет',exact:true});
await nearSort.waitFor();
if(!await nearSort.isDisabled()||!await fastSort.isDisabled())
  throw Error('Geographic sorting enabled without vehicle GPS');
const cheapSort=k.getByRole('button',{name:'Дешевле',exact:true});
await cheapSort.click();
if(await cheapSort.getAttribute('aria-pressed')!=='true')
  throw Error('Price sorting did not activate');
await k.getByRole('button',{name:'Рекомендуем',exact:true}).click();
await k.getByText('Проверьте перед вызовом').waitFor();
await k.locator('.agree input').check();
await shot(k, '04-client-new-order');
await k.getByRole('button', { name: 'Вызвать мастера' }).click();
await k.waitForURL(/order\//);
await k.getByRole('button', { name: 'Отменить заявку' }).waitFor({ timeout: 10000 });
await k.locator('.radar').waitFor();
await k.waitForTimeout(1500);
await shot(k, '05-client-searching');

// Мастеру заявка приходит как звонок — откликается по обычной цене
await m.getByRole('alertdialog').waitFor({ timeout: 10000 });
const callStyle = await m.locator('[role="alertdialog"]').evaluate((el) => ({
  accent: getComputedStyle(el).getPropertyValue('--accent').trim().toLowerCase(),
  bg: getComputedStyle(el).backgroundImage,
  overflow: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
}));
if (callStyle.accent !== '#f77c24' || !callStyle.bg.includes('radial-gradient') || callStyle.overflow)
  throw new Error('Incoming SOS visual regression: ' + JSON.stringify(callStyle));
await shot(m, '06-master-incoming-call');
await m.getByRole('alertdialog').getByRole('button', { name: /Беру за/ }).click();
await m.getByRole('alertdialog').waitFor({ state: 'detached' });

// Клиент видит отклик и выбирает
await k.getByRole('button', { name: 'Посмотреть условия' }).waitFor({ timeout: 15000 });
await k.waitForTimeout(600);
await shot(k, '06b-client-offers');
await k.getByRole('button', { name: 'Посмотреть условия' }).click();
await k.getByRole('dialog',{name:'Условия отклика'}).getByRole('button',{name:'Подтвердить выбор'}).click();
await m.waitForURL(/order\//, { timeout: 10000 });
const acceptedOrderPath=new URL(m.url()).hash;
await k.getByText('Иван').first().waitFor({ timeout: 10000 });
await shot(k, '07-client-accepted');
// Tap the actual truck photo, not a dummy image: it opens this order's
// server-authorized vehicle history, without another customer's prices.
await m.locator('.trak-vehicle-photo-link').first().click();
await m.waitForURL(/\/order\/[^/]+\/vehicle$/, {timeout: 10000});
await m.getByRole('heading', {name:'История автомобиля'}).waitFor();
await m.getByText('История обслуживания · без сумм').waitFor();
await m.getByRole('link',{name:'Вернуться к заявке'}).click();
await m.getByRole('tab',{name:'Работа'}).waitFor();

// Чат
// Чат свёрнут, пока не нажали
await k.getByRole('button', { name: /Чат по заявке/ }).click();
await k.locator('.compose input').fill('Позвоните мне 8 921 111-22-33');
await k.locator('.compose button').click();
await m.getByRole('tab', { name: 'Чат' }).click();
await m.getByRole('button', { name: /Чат по заявке/ }).click();
await m.getByText('[номер скрыт]').first().waitFor({ timeout: 10000 });

// Статусы: возврат на вкладку работы после переписки.
await m.getByRole('tab', { name: 'Работа' }).click();
await m.locator('button.btn', { hasText: 'Выехал' }).click();
await m.locator('button.btn:not([disabled])', { hasText: 'Я на месте' }).waitFor();
await m.locator('button.btn', { hasText: 'Я на месте' }).click();
await m.getByRole('button', { name: 'Начать работу' }).click();
// Сумму за работу считает таймер; мастер добавляет только расходники строкой
await m.getByText(/Работа · 1 ч ×/).waitFor();
await m.getByRole('button', { name: '+ Расходники' }).click();
await m.locator('.card:has-text("Закрыть выезд") input[inputmode=numeric]').fill('350');
await m.locator('input[placeholder^="Что сделали"]').fill('Зачистил массу, заменил клемму');
await shot(m, '08-master-close');
await m.getByRole('button', { name: 'Отправить клиенту' }).click();
await k.getByText(/Предложено к согласованию:/).waitFor({ timeout: 10000 });
// A proposal is not a confirmed amount or proof of payment.
if(await k.getByText(/К оплате:/).count())throw Error('Unconfirmed proposal presented as payable');
await shot(k, '09-client-confirm');
await k.getByRole('button', { name: /Подтверждаю/ }).click();
await k.getByText('Как отработал мастер?').waitFor({ timeout: 10000 });
await k.getByRole('button', { name: '5 из 5' }).click();
await k.getByRole('button', { name: 'Приехал быстро' }).click();
await k.getByRole('button', { name: 'Оставить отзыв' }).click();
await k.getByText('Спасибо за отзыв').waitFor();
await shot(k, '10-client-done');
await m.getByText('Как прошло с клиентом?').waitFor({ timeout: 10000 });
await m.getByRole('button', { name: '4 из 5' }).click();
await m.getByRole('button', { name: 'Оставить отзыв' }).click();
await m.goto(BASE + '/#/work');
// Finance reports actual confirmed payout and only displays historical debt when present.
await m.locator('.work-mobile-balance').getByText(/К выплате:/).waitFor();
await shot(m, '11-master-balance');

// Админ в браузере
await a.goto(BASE + '/#/admin/section/dispatch');
await a.getByRole('heading', { name: 'Распределение', exact: true }).waitFor();
await a.getByText('Настройки распределения и торгов', { exact: true }).click();
await a.getByText('Сначала заявки нам').waitFor();
await assertDashboardTheme(a, 'admin');
await checkCabinetMenu(a, ['Все заявки', 'Деньги и выплаты', 'Настройки площадки', 'Модерация — очередь'], { shopTab: false });
await shot(a, '12-admin-dispatch');
await a.goto(BASE + '/#/admin/section/payments');
await a.getByText('Способы оплаты').waitFor();
await shot(a, '13-admin-payments');

// The admin's explicit workspace entry opens the isolated test center.
// The ordinary account menu must not contain a direct sandbox role shortcut.
if (await a.locator('.account-menu nav a[href*="/admin/test-center"], .desktop-nav a[href*="/admin/test-center/client"]').count())
  throw new Error('Duplicate sandbox shortcut remains in ordinary navigation');
await a.goto(BASE + '/#/admin');
const adminDesk = a.locator((await a.evaluate(() => window.innerWidth)) < 900
  ? 'main.admin-workspace' : 'main.approved-pc-admin');
await adminDesk.getByRole('link', { name: /Тестирование кабинетов ролей|Открыть тест-центр/ }).click();
await a.waitForURL(/#\/admin\/test-center$/);
await a.getByRole('heading', { name: 'Тестирование кабинетов' }).waitFor();
await a.locator('main.sandbox-root a.sandbox-role-card[href="#/admin/test-center/client"]').click();
await a.waitForURL(/#\/admin\/test-center\/client$/);
await a.getByRole('heading', { name: 'Клиент', exact: true }).waitFor();
if (await a.evaluate(() => localStorage.getItem('traksos.mode')) !== 'admin')
  throw new Error('Admin sandbox entry changed the active staff mode');
if (await a.locator('.and19-client .and19-services').count())
  throw new Error('Admin sandbox entry exposed the live client dashboard');
await a.getByRole('link', { name: '← Выбор кабинета' }).click();
await a.getByRole('heading', { name: 'Тестирование кабинетов' }).waitFor();
await a.getByRole('link', { name: 'Вернуться в админку' }).click();
// Returning from test center must mount the approved 618 mobile admin
// workspace at phone width; approved 617 PC is used only at >=900px.
await a.locator((await a.evaluate(() => window.innerWidth)) < 900
  ? 'main.admin-workspace' : 'main.approved-pc-admin').waitFor();
await m.goto(BASE + '/#/work/jobs');
await m.getByRole('group',{name:'Раздел заявок'}).getByRole('button',{name:'История',exact:true}).click();
const completedOrderLink=m.locator('a.list-item').filter({hasText:/№/});
await completedOrderLink.first().waitFor();
const completedHref=await completedOrderLink.evaluateAll((links,hash)=>links.find(link=>link.getAttribute('href')===hash)?.getAttribute('href')??null,acceptedOrderPath);
if(!completedHref)throw Error('Completed fixture order missing from history');
await m.locator('a.list-item[href="'+completedHref+'"]').click();
await m.getByText('← Назад').click();
await m.waitForURL(/#\/work\/jobs$/);
await clickCabinetLink(m, 'Профиль исполнителя');
await m.getByRole('button', { name: /Финансы/ }).click();
await m.getByText('Операции', { exact: true }).waitFor();
await shot(m, '16b-master-money');
await m.getByText('← Профиль').click();
await m.getByRole('button', { name: /Аккаунт/ }).click();
await m.waitForURL(/#\/profile$/);
// The approved 617/618 secondary-page chrome is the one visible title.
// The old page heading is deliberately hidden, but working account forms stay mounted.
await m.locator('.desktop-content > .tr-inner-hero h1').waitFor({state:'visible'});
await m.locator('main.account-profile-page').waitFor({state:'visible'});
// Master/client isolation is checked after route state has settled.
await m.waitForTimeout(250);
if (await m.getByRole('button', { name: 'Кабинет клиента', exact: true }).isVisible()) {
  const roles = await m.evaluate(async () => {
    const token = localStorage.getItem('traksos.token');
    const response = await fetch('/api/me', { headers: { authorization: 'Bearer ' + token } });
    const user = await response.json();
    return { roles: user.roles, accountType: user.registration_kind };
  });
  const buttons = await m.getByRole('button', { name: 'Кабинет клиента' }).allTextContents();
  throw new Error('Provider account incorrectly exposes client mode: ' + JSON.stringify({roles, buttons, url:m.url()}));
}
await m.goto(BASE + '/#/sos');
await m.getByText('Для вызова SOS нужен клиентский аккаунт').waitFor();
await m.goto(BASE + '/#/work');

// Админ: поиск → карточка клиента → бонусы; клиент видит их в профиле
await a.goto(BASE + '/#/admin/section/search');
await a.locator('input[placeholder^="Телефон, имя"]').fill('1112233');
await a.getByRole('button', { name: 'Найти' }).click();
await a.locator('a.list-item').first().click();
await a.waitForURL(/admin\/user\//);
for (const tab of ['Заявки', 'Машины', 'Отзывы', 'Платежи', 'Журнал', 'Профиль и цена']) {
  await a.getByRole('button', { name: tab, exact: true }).click();
  await a.waitForTimeout(150);
}
await a.locator('input[placeholder="Сумма, ₽"]').fill('300');
await a.locator('input[placeholder^="За что"]').fill('Подарок за первый заказ');
// The real admin form deliberately requires explicit confirmation of a financial mutation.
// Playwright otherwise auto-dismisses native confirm dialogs.
let bonusConfirmation;
a.once('dialog', async dialog => {
  bonusConfirmation = { type: dialog.type(), message: dialog.message() };
  if (dialog.type() === 'confirm' && dialog.message() === 'Подтвердить изменение баллов пользователя на 300 ₽?')
    await dialog.accept();
  else await dialog.dismiss();
});
const bonusResponse = a.waitForResponse(r => r.request().method() === 'POST' &&
  /\/api\/admin\/users\/[^/]+\/bonus$/.test(new URL(r.url()).pathname));
await a.getByRole('button', { name: 'Начислить' }).click();
if (bonusConfirmation?.type !== 'confirm' || bonusConfirmation.message !== 'Подтвердить изменение баллов пользователя на 300 ₽?')
  throw Error('Expected explicit bonus confirmation: ' + JSON.stringify(bonusConfirmation));
const credited = await bonusResponse;
if (!credited.ok()) throw Error('Bonus API rejected confirmed credit: HTTP ' + credited.status() + ' ' + await credited.text());
const bonusPayload = credited.request().postDataJSON();
if (bonusPayload.amount !== 30000 || typeof bonusPayload.requestId !== 'string' || !bonusPayload.requestId) {
  // RubInput submits minor units; preserve the exact amount and operation key.
  throw Error('Expected confirmed 300 ruble credit with operation key');
}
const bonusReceipt = await credited.json();
if (bonusReceipt.ok !== true || !Number.isSafeInteger(bonusReceipt.balance)) throw Error('Expected confirmed server bonus receipt');
await a.getByText('Операция подтверждена сервером.', {exact:true}).waitFor();
await shot(a, '14-admin-user-card');
await k.goto(BASE + '/#/profile');
await k.getByText(/спишутся сами/).waitFor({ timeout: 10000 });

// Админ: карточка мастера → начисление; мастер видит в балансе
await a.goto(BASE + '/#/admin/section/search');
await a.locator('input[placeholder^="Телефон, имя"]').fill('2223344');
await a.getByRole('button', { name: 'Найти' }).click();
await a.locator('a.list-item').first().click();
await a.getByRole('button', { name: 'Исполнитель', exact: true }).click();
await a.locator('input[placeholder="Сумма, ₽"]').fill('100');
await a.locator('input[placeholder^="Причина: компенсация"]').fill('Компенсация за простой');
await a.getByRole('button', { name: 'Начислить' }).click();
await a.getByText('Начислено').first().waitFor();
await shot(a, '15-admin-performer');

// Админ: новая редакция оферты → клиенту окно с галочкой → принял
await a.goto(BASE + '/#/admin/section/offers');
await a.getByRole('heading', { name: 'Оферты', exact: true }).waitFor();
await a.getByRole('button', { name: 'Оферта для клиентов' }).click();
await a.locator('textarea').fill('# Оферта для клиентов\n\nТестовая редакция для проверки окна согласия. Здесь будет текст от юриста.\n\n1. Пункт первый');
await a.locator('input[placeholder^="Что изменилось"]').fill('Новая шкала отмены');
await a.getByRole('button', { name: 'Опубликовать' }).click();
await a.getByText(/Опубликовано/).waitFor();
// Mixed-role admin must NOT be blocked by client terms in the admin cabinet.
// When switched to the client workspace, the server still enforces that offer.
await a.waitForTimeout(300);
if (await a.getByRole('dialog').count())
  throw new Error('Admin cabinet is blocked by inactive client offer');
await k.goto(BASE + '/#/');
await k.getByRole('dialog').waitFor({ timeout: 10000 });
await shot(k, '16-client-offer-gate');
await k.getByRole('dialog').locator('input[type=checkbox]').check();
await k.getByRole('button', { name: 'Принимаю' }).click();
await k.getByRole('dialog').waitFor({ state: 'detached' });

// Поддержка: клиент зовёт из заявки → админ отвечает из очереди → клиент видит ответ
await k.goto(BASE + '/#/orders');
await k.getByRole('tab', { name: 'История' }).click();
await shot(k, '17b-client-history');
await k.locator('a.list-item').first().click();
await k.getByRole('link', { name: 'Позвать поддержку' }).click();
await k.getByRole('button', { name: 'Не согласен с суммой' }).click();
await k.locator('textarea').fill('Хочу уточнить итоговую сумму');
await k.getByRole('button', { name: 'Отправить' }).click();
await k.waitForURL(/#\/support\//);
await a.goto(BASE + '/#/admin/section/support');
await a.getByRole('heading', { name: 'Обращения', exact: true }).waitFor();
await a.getByText('Ждёт ответа').click();
await a.locator('.compose input').fill('Здравствуйте! Сейчас проверим');
await a.locator('.compose button').click();
await k.getByText('Сейчас проверим').waitFor({ timeout: 10000 });
await shot(k, '17-client-support');
await a.getByRole('button', { name: 'Закрыть обращение' }).click();
await k.getByText(/Поддержка закрыла обращение/).waitFor({ timeout: 10000 });
await a.goto(BASE + '/#/admin/section/stats');
await a.getByRole('heading', { name: 'Статистика', exact: true }).waitFor();
await a.getByText('Заявок в день').waitFor();
await shot(a, '18-admin-stats');
// CRM smoke: admin can open unified participant database, filter and see actual cards.
await a.goto(BASE + '/#/admin/section/registry');
await a.getByRole('heading', { name: 'Единая база клиентов и партнёров' }).waitFor();
await a.locator('input[placeholder^="Имя, компания, телефон"]').fill('79991112233');
await a.getByRole('button', { name: 'Найти участников' }).click();
await a.getByText(/Найдено участников:/).waitFor();
await shot(a, '18b-admin-registry');
await k.goto(BASE + '/#/notifications');
await k.getByText('Поддержка ответила', { exact: false }).first().waitFor();

// СТО: реальный вход и проверка доступности разделов без прокрутки главного экрана.
const sto = await mk();
await login(sto, '+79993334455', 'СТО');
await sto.waitForURL(/#\/base/);
await checkCabinetMenu(sto, ['Заявки и история ремонтов', 'Карточка СТО', 'Финансы', 'Оферта'], {shopTab:false});
await shot(sto, '19-service-cabinet');
await clickCabinetLink(sto, 'Карточка СТО');
await sto.waitForURL(/#\/base\/me/);
await shot(sto, '20-service-setup');
await sto.close();

// Совмещённый аккаунт: оба кабинета назначаются без модератора и открываются через меню.
const both = await mk();
await login(both, '+79993334456', 'hybrid');
await both.waitForURL(new RegExp('work'));
await both.goto(BASE + '/#/work');
await checkCabinetMenu(both, ['Моя СТО — стационарный ремонт', 'Профиль исполнителя'], { shopTab: false });
await shot(both, '21-hybrid-master');
await clickCabinetLink(both, 'Моя СТО — стационарный ремонт');
await both.waitForURL(/#\/base$/);
await checkCabinetMenu(both, ['Выездной мастер — заявки', 'Карточка СТО'], {shopTab:false});
await shot(both, '22-hybrid-service');
await clickCabinetLink(both, 'Выездной мастер — заявки');
await both.waitForURL(/#\/work$/);
await both.close();

await browser.close();
if (errors.length) { console.error('ОШИБКИ:\n' + errors.join('\n')); process.exit(1); }
console.log('Сквозной сценарий пройден, ошибок в консоли нет');
