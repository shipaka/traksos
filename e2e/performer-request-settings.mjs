// #35: request preferences are a page, not an automated "advanced search".
// Runs in the isolated CI browser flow after e2e/flow.mjs.
import assert from 'node:assert/strict';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';

const BASE=process.env.BASE_URL??'http://localhost:8080';
const OUT=process.argv[2]??'e2e/shots';
await mkdir(OUT,{recursive:true});
async function request(path,method='GET',token,body){
  const response=await fetch(BASE+path,{
    method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  if(!response.ok)throw Error(method+' '+path+' returned '+response.status+' '+await response.text());
  return response.json();
}
const auth=await request('/api/auth/login','POST',undefined,{
  phone:'+79992223344',password:'TrakSOS-Test-2026!',
});
assert.ok(auth.token,'the preceding E2E must register a verified master');
const browser=await chromium.launch();
try{
  for(const [width,height,label] of [[390,844,'phone'],[1440,900,'desktop']]){
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    try{
      await context.addInitScript(token=>localStorage.setItem('traksos.token',token),auth.token);
      const page=await context.newPage();
      await page.goto(BASE+'/#/work/filter');
      await page.getByRole('heading',{name:'Настройки заявок'}).waitFor({timeout:15000});
      await page.getByText(/не повышают очередь/).waitFor();
      await page.getByRole('button',{name:'С собой'}).click();
      await page.getByText(/наличие инструмента не меняет очередь/).waitFor();
      const scanner=page.getByRole('button',{name:/Сканер под марку/});
      const save=page.getByRole('button',{name:'Сохранить всё'});
      assert.ok(await save.isDisabled(),'unchanged settings must not write');
      const scannerAlreadySelected=await scanner.getAttribute('aria-pressed')==='true';
      if(!scannerAlreadySelected)await scanner.click();
      else await page.getByRole('button',{name:/Предохранители/}).click();
      assert.ok(await save.isEnabled(),'a real stock change enables save');
      await save.click();
      await page.getByText('Настройки заявок сохранены').waitFor({timeout:12000});
      let p=await request('/api/performer/profile','GET',auth.token);
      assert.equal(p.kind,'master');
      assert.ok(p.extras?.stock?.includes('Сканер под марку'),'server must save stock and profile together');
      await page.screenshot({path:OUT+'/request-settings-'+label+'.png'});
      await page.goto(BASE+'/#/work');
      await page.goto(BASE+'/#/work/filter');
      await page.getByRole('heading',{name:'Настройки заявок'}).waitFor();
      await page.getByRole('button',{name:'С собой'}).click();
      await page.getByRole('button',{name:/Сканер под марку/}).waitFor();
      assert.equal(await page.getByRole('button',{name:/Сканер под марку/}).getAttribute('aria-pressed'),'true',
        'previous selection remains after navigation');
      await page.getByRole('button',{name:'Цены'}).click();
      await page.getByText(/не прибавляются автоматически к цене заявки/).waitFor();
      const waiting=page.getByLabel('Ожидание, ₽/ч');
      const previousWait=p.extras?.waitRate;
      const sample=previousWait===900?901:900;
      const writeSettings=async()=>{
        const response=page.waitForResponse(r=>r.url().endsWith('/api/performer/request-settings')&&r.request().method()==='PUT');
        await page.getByRole('button',{name:'Сохранить всё'}).click();
        const saved=await response;
        assert.ok(saved.ok(),'settings write must succeed');
        await saved.json();
        await page.getByText('Нет изменённых настроек для сохранения.').waitFor();
      };
      await waiting.fill(String(sample));
      await writeSettings();
      p=await request('/api/performer/profile','GET',auth.token);
      assert.equal(p.extras.waitRate,sample);
      await waiting.fill('');
      await writeSettings();
      p=await request('/api/performer/profile','GET',auth.token);
      assert.equal(Object.hasOwn(p.extras,'waitRate'),false,'explicit clearing removes waiting rate');
      assert.ok(p.extras.stock.includes('Сканер под марку'),'clearing must preserve stock');
      await page.reload({waitUntil:'domcontentloaded'});
      await page.getByRole('button',{name:'Цены'}).click();
      assert.equal(await page.getByLabel('Ожидание, ₽/ч').inputValue(),'');
      await page.screenshot({path:OUT+'/request-settings-prices-'+label+'.png'});

      // Owner-approved phone UX: short expandable schedule, gold selected
      // days, real save/restore through the existing performer API.
      await page.goto(BASE+'/#/work/me/schedule');
      await page.getByRole('heading',{name:'Распорядок',exact:true}).waitFor();
      const scheduleToggle=page.locator('.performer-schedule-enabled').first();
      const initiallyOn=await scheduleToggle.getAttribute('aria-pressed');
      if(initiallyOn!=='true') await scheduleToggle.click();
      const sections=page.locator('.performer-schedule-accordion');
      assert.equal(await sections.count(),2,'working days and hours must each be a distinct disclosure');
      if(width<900){
        assert.equal(await sections.nth(0).evaluate(e=>e.open),false,
          'mobile workday list must start collapsed');
        assert.equal(await sections.nth(1).evaluate(e=>e.open),false,
          'mobile hours list must start collapsed');
      }
      if(!await sections.nth(0).evaluate(e=>e.open)) await sections.nth(0).locator('summary').click();
      const saturday=page.getByRole('button',{name:'Сб',exact:true});
      const initialDay=await saturday.getAttribute('aria-pressed');
      await saturday.click();
      const expectedPressed=initialDay==='true'?'false':'true';
      assert.equal(await saturday.getAttribute('aria-pressed'),expectedPressed,
        'tapping a day must change its state');
      // The control animates its background after aria-pressed changes.
      await page.waitForFunction(({button,color})=>getComputedStyle(button).backgroundColor===color,{
        button:await saturday.elementHandle(),
        color:expectedPressed==='true'?'rgb(232, 173, 81)':'rgb(20, 42, 53)',
      },{timeout:3000});
      await page.getByRole('button',{name:'Сохранить',exact:true}).click();
      await page.getByText('Распорядок сохранён').waitFor();
      await page.reload({waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'Распорядок',exact:true}).waitFor();
      const refreshed=page.locator('.performer-schedule-accordion').first();
      if(!await refreshed.evaluate(e=>e.open)) await refreshed.locator('summary').click();
      assert.notEqual(await page.getByRole('button',{name:'Сб',exact:true}).getAttribute('aria-pressed'),initialDay,
        'workday selection must persist after saving/reloading');
      await page.getByRole('button',{name:'Сб',exact:true}).click();
      if(initiallyOn!=='true') await page.locator('.performer-schedule-enabled').first().click();
      await page.getByRole('button',{name:'Сохранить',exact:true}).click();
      await page.getByText('Распорядок сохранён').waitFor();
      await page.screenshot({path:OUT+'/schedule-accordion-'+label+'.png'});
      // A labelled destination is not generic history.back(). Rejecting
      // departure keeps the draft; accepting opens the performer profile.
      await page.goto(BASE+'/#/work');
      await page.goto(BASE+'/#/work/me/schedule');
      await page.getByRole('heading',{name:'Распорядок',exact:true}).waitFor();
      await page.locator('.performer-schedule-enabled').first().click();
      const profileLink=page.locator('main').getByRole('link',{name:'← Профиль',exact:true});
      const reject=page.waitForEvent('dialog').then(async d=>{assert.equal(d.type(),'confirm');await d.dismiss();});
      await Promise.all([reject,profileLink.click()]);
      assert.equal(new URL(page.url()).hash,'#/work/me/schedule');
      await page.getByText('График изменён, но ещё не сохранён.',{exact:false}).waitFor();
      const accept=page.waitForEvent('dialog').then(d=>d.accept());
      await Promise.all([accept,profileLink.click()]);
      await page.waitForURL(u=>u.hash==='#/work/me');

      if(width<900){
        await page.goto(BASE+'/#/menu');
        const menu=page.locator('.tr-mobile-menu-page');
        await menu.waitFor({state:'visible'});
        const groups=menu.locator('details.tr-mobile-menu-section');
        const groupLabels=await groups.locator('summary').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('aria-label')));
        assert.deepEqual(groupLabels,['Быстрый доступ','Разделы кабинета','Финансы','Аккаунт и настройки','История','Помощь','Документы'],
          'master menu must expose seven ordered semantic sections');
        assert.equal(await groups.nth(0).evaluate(e=>e.open),true,
          'quick actions should be visible first');
        for(let i=1;i<groupLabels.length;i++)assert.equal(await groups.nth(i).evaluate(e=>e.open),false,
          'secondary mobile groups must stay collapsed until requested');
        const section=name=>groups.filter({has:page.locator('summary[aria-label="'+name+'"]')});
        const account=section('Аккаунт и настройки');
        await account.locator('summary').click();
        assert.ok(await account.getByRole('link',{name:/Профиль и настройки/}).isVisible(),
          'account settings must open on tap');
        assert.ok(await account.getByRole('button',{name:'Выйти из аккаунта'}).isVisible(),
          'logout must remain accessible inside the account menu');
        const work=section('Разделы кабинета');
        await work.locator('summary').click();
        assert.ok(await work.getByRole('navigation',{name:'Разделы кабинета'}).isVisible(),
          'work sections must expand on tap');
        for(const [name,href] of [['Финансы','#/work/me/money'],['История','#/reviews'],['Помощь','#/help'],['Документы','#/work/docs']]){
          const group=section(name);
          await group.locator('summary').click();
          assert.ok(await group.locator('a[href="'+href+'"]').isVisible(),name+' must reveal the real role destination');
        }
        const destinations=await groups.locator('a[href]').evaluateAll(nodes=>nodes.map(el=>el.getAttribute('href')));
        assert.equal(new Set(destinations).size,destinations.length,'mobile menu destinations must not be duplicated');
        await page.screenshot({path:OUT+'/menu-accordion-phone.png'});
      }
    } finally {await context.close();}
  }
  console.log('PASS: performer request settings save together and remain visible after navigation, phone and desktop.');
} finally {await browser.close();}

// The dedicated browser probe uses only route-fulfilled data and the built app.
await import('./performer-brand-removal-focus-20261212.mjs');
