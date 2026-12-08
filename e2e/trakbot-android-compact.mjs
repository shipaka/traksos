// Compact TrakBot / TrackSalesBot in a real Chromium Android-sized viewport.
// All authentication and chat data in this test are intercepted locally; no real
// user account, message, payment, or external AI service is involved.
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const browser = await chromium.launch();
const assert = (ok, why) => { if (!ok) throw new Error(why); };
const sizes = [
  { width: 320, height: 640 }, { width: 360, height: 720 },
  { width: 390, height: 844 }, { width: 412, height: 915 },
  { width: 640, height: 360 }, { width: 768, height: 850 },
];
const sample = [
  { id:'b-1', role:'bot', body:'Привет! Помогу разобраться с неисправностью грузовика.', created_at:'2026-11-19T10:00:00Z' },
  { id:'u-1', role:'user', body:'Подскажи, пожалуйста, что означает P0420?', created_at:'2026-11-19T10:01:00Z' },
  // The fixture must exceed the *largest* 768x850 chat viewport, not merely
  // 320x640. Four sentences fit on taller phones, producing a false failure
  // when the test asserts that the message list is actually scrollable.
  { id:'b-2', role:'bot', body:'Это общий код OBD-II. Для грузовика важны модель, год и блок управления. Не путайте универсальный код с заводской диагностикой. '.repeat(20), created_at:'2026-11-19T10:02:00Z' },
];

try {
  for (const { width, height } of sizes) {
    const context = await browser.newContext({
      viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2,
      locale: 'ru-RU',
    });
    const page = await context.newPage();
    const errors = [];
    const requests = [];
    const unauthorized = [];
    let interceptedAnswers = 0;
    page.on('pageerror', (e) => errors.push(e.message));
    page.on('request', (req) => {
      if (req.url().includes('/api/')) requests.push(req.method()+' '+new URL(req.url()).pathname);
    });
    page.on('response', (res) => {
      if (res.status() === 401) unauthorized.push(new URL(res.url()).pathname);
    });
    await page.addInitScript(() => {
      // Test-only mocked account; server never receives it as a valid token.
      localStorage.setItem('traksos.token','playwright-mock-trakbot');
      localStorage.setItem('traksos.cookie','1');
    });
    await page.route('**/api/me', route => route.fulfill({
      status:200, contentType:'application/json',
      body:JSON.stringify({
        id:'mock-layout-user',phone:'+70000000000',name:'Тестовый клиент',
        roles:['client'], owner_id:null,company_name:null,company_inn:null,
        rating:null,rating_count:0,performer:null,
      }),
    }));
    // Keep the synthetic session isolated. Ordinary Shell widgets request
    // notifications and WebSocket tickets; real 401s would correctly log out
    // the fake user before the mobile-chat interaction can be tested.
    await page.route('**/api/me/offers', route => route.fulfill({
      status:200,contentType:'application/json',body:JSON.stringify([]),
    }));
    await page.route('**/api/me/notifications/read', route => route.fulfill({
      status:200,contentType:'application/json',body:JSON.stringify({ok:true}),
    }));
    await page.route(url=>url.pathname==='/api/me/notifications'&&(!url.search||url.search==='?limit=1'), route => route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({unread:0,items:[]}),
    }));
    await page.route('**/api/auth/realtime-ticket', route => route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({ticket:'mock-ephemeral-websocket-ticket'}),
    }));
    await page.route('**/api/trakbot/messages', route => route.fulfill({
      status:200,contentType:'application/json',
      body:JSON.stringify({ messages:sample,freePilot:true,aiAvailable:false }),
    }));
    await page.route('**/api/trakbot/answer', async route => {
      interceptedAnswers++;
      // Keep the API reply pending long enough to observe the genuine typing state.
      await new Promise(resolve => setTimeout(resolve, 1800));
      await route.fulfill({
        status:200,contentType:'application/json',
        body:JSON.stringify({
          userMessage:{id:'u-2',role:'user',body:'Есть проблема с тормозами',created_at:'2026-11-19T10:03:00Z'},
          message:{id:'b-3',role:'bot',body:'Не продолжай движение при неисправности тормозов. Обратись к специалисту.',created_at:'2026-11-19T10:03:01Z'},
          freePilot:true,
        }),
      });
    });
    // On authenticated secondary routes the approved mobile browser keeps
    // TrakBot in Menu rather than covering real input fields with a dock.
    await page.goto(BASE+'/#/notifications',{waitUntil:'domcontentloaded'});
    await page.locator('.account-menu > summary').waitFor({timeout:15000});
    assert(await page.locator('.trakbot-dock').count()===0,
      'The floating bot must not overlay a signed-in secondary page');
    // Menu is a lightweight real entry surface that avoids unrelated
    // order/pricing traffic; the independent compact-chat test stays opt-in.
    await page.goto(BASE+'/#/menu',{waitUntil:'domcontentloaded'});
    const launch = page.getByRole('button',{name:'Открыть TrakBot'});
    await page.locator('.account-menu > summary').waitFor({timeout:15000});
    assert(!unauthorized.length,'Synthetic session received 401 before compact chat: '+JSON.stringify(unauthorized));
    await launch.waitFor({timeout:15000});
    await launch.click();
    const dialog=page.getByRole('dialog',{name:'TrakBot — личный помощник'});
    await dialog.waitFor();
    // The panel renders a temporary INITIAL greeting before its history GET.
    // Waiting for any bot bubble incorrectly accepts that placeholder and
    // measures an empty 150px list on faster 768px/tablet renders. Wait for
    // the actual long test message, then still demand real internal scrolling.
    const longHistory=page.locator('.trakbot-message--bot').filter({hasText:'Это общий код OBD-II'});
    await longHistory.waitFor({timeout:15000});
    assert((await longHistory.locator('.b').textContent())?.length>2000,
      width+'×'+height+': long synthetic history not fully rendered');

    const geometry=await page.evaluate(() => {
      const rect = (s) => { const el=document.querySelector(s);return el?el.getBoundingClientRect():null; };
      return {
        vw:document.documentElement.clientWidth,scrollWidth:document.documentElement.scrollWidth,
        visualWidth:window.visualViewport?.width,innerWidth:window.innerWidth,
        dock:rect('.trakbot-dock'),
        panel:rect('.trakbot-dock-panel'),avatar:rect('.trakbot-dialog .trakbot-message--bot .trakbot-mascot'),
        input:rect('.trakbot-dialog .compose input'),send:rect('.trakbot-dialog .compose button[type=submit]'),
        messages:rect('.trakbot-dialog .msgs'),galleryCount:document.querySelectorAll('.trakbot-reactions-gallery').length,
        scrollableMessages:document.querySelector('.trakbot-dialog .msgs')?.scrollHeight > document.querySelector('.trakbot-dialog .msgs')?.clientHeight,
         messageHeights:(()=>{const node=document.querySelector('.trakbot-dialog .msgs');return node?{scroll:node.scrollHeight,client:node.clientHeight}:null;})(),
        overflowingNodes:[...document.querySelectorAll('body *')].filter(e=>{
          const r=e.getBoundingClientRect();
          return r.width>0 && r.height>0 && (r.right> (window.visualViewport?.width??window.innerWidth)+3 || r.left< -3);
        }).slice(0,12).map(e=>({tag:e.tagName,cls:typeof e.className==='string'?e.className.slice(0,80):'',right:Math.round(e.getBoundingClientRect().right)})),
      };
    });
    const wiggle = 3;
    assert(geometry.panel && geometry.avatar && geometry.input && geometry.send,
      width+'×'+height+': missing mini-chat parts');
    assert(geometry.avatar.width<=37, width+'×'+height+': mascot too large: '+geometry.avatar.width);
    assert(geometry.panel.width<=width+wiggle && geometry.panel.left>=-wiggle && geometry.panel.right<=width+wiggle,
      width+'×'+height+': mini-chat overflows horizontal viewport '+JSON.stringify({
        viewport:geometry.vw,innerWidth:geometry.innerWidth,visualWidth:geometry.visualWidth,
        documentScrollWidth:geometry.scrollWidth,overflowingNodes:geometry.overflowingNodes,
        dock:geometry.dock && {left:geometry.dock.left,right:geometry.dock.right,width:geometry.dock.width},
        panel:geometry.panel && {left:geometry.panel.left,right:geometry.panel.right,width:geometry.panel.width},
      }));
    assert(geometry.panel.height<height*.87, width+'×'+height+': mini-chat monopolizes the screen');
    assert(geometry.input.bottom<=geometry.panel.bottom+wiggle && geometry.input.top>=geometry.panel.top-wiggle,
      width+'×'+height+': message input outside mini-chat');
    assert(geometry.send.bottom<=geometry.panel.bottom+wiggle && geometry.send.top>=geometry.panel.top-wiggle,
      width+'×'+height+': send button outside mini-chat');
    assert(geometry.galleryCount===0, width+'×'+height+': large 30-sticker gallery visible in mini-chat');
    assert(geometry.scrollWidth<=geometry.vw+wiggle,
      width+'×'+height+': page horizontal overflow '+geometry.scrollWidth+'/'+geometry.vw+' offenders '+JSON.stringify(geometry.overflowingNodes));
    assert(geometry.scrollableMessages,
      width+'×'+height+': long messages should scroll inside chat, not enlarge panel '+JSON.stringify(geometry.messageHeights));

    const input=page.getByRole('textbox',{name:'Сообщение TrakBot'});
    await input.fill('Есть проблема с тормозами');
    assert(await page.locator('.trakbot-dialog .compose button[type=submit]').isEnabled(),
      width+'×'+height+': composer button not enabled after typing');
    // Subscribe before clicking: a fast network roundtrip can otherwise hide the
    // transient typing state before Playwright starts waiting.
    try {
      await Promise.all([
        page.locator('.trakbot-typing[role="status"]').waitFor({state:'attached',timeout:4000}),
        page.locator('.trakbot-dialog .compose button[type=submit]').click(),
      ]);
    } catch (failure) {
      const ui = await page.evaluate(() => ({
        hash:location.hash,
        chatMounted:!!document.querySelector('.trakbot-dialog'),
        hasTyping:!!document.querySelector('.trakbot-typing'),
        sendDisabled:document.querySelector('.trakbot-dialog .compose button[type=submit]')?.disabled,
        errorText:document.querySelector('.trakbot-dialog [role=alert]')?.textContent || '',
        inputValue:document.querySelector('.trakbot-dialog .compose input')?.value || '',
      }));
      console.error('TrakBot mobile diagnostics', JSON.stringify({
        width,height,interceptedAnswers,unauthorized,requests:requests.slice(-25),ui,errors,
      }));
      throw failure;
    }
    await page.locator('.trakbot-message--bot').filter({hasText:'Не продолжай движение'}).waitFor({timeout:5000});
    const safety = await page.locator('.trakbot-message--bot').last().locator('.trakbot-mascot--stop').count();
    assert(safety===1,width+'×'+height+': brake advice must show stop/safety expression');
    const last = await page.evaluate(() => {
      const box=document.querySelector('.trakbot-dock-panel')?.getBoundingClientRect();
      const field=document.querySelector('.trakbot-dialog .compose input')?.getBoundingClientRect();
      return box && field && field.bottom<=box.bottom+3 && field.top>=box.top-3;
    });
    assert(last, width+'×'+height+': keyboard-focused input left the mini-chat');
    // Closing with the launcher while the composer is focused used to leave
    // inputFocused=true. Reopening then incorrectly jumped straight into the
    // keyboard-editing geometry although the keyboard/input was no longer active.
    await page.locator('.trakbot-dock-launcher').focus();
    await input.focus();
    await page.locator('.trakbot-dock.trakbot-dock--editing').waitFor({timeout:3000});
    await page.locator('.trakbot-dock-launcher').click();
    assert(await page.locator('.trakbot-dock-panel').count()===0,
      width+'×'+height+': launcher did not close the only bot panel');
    await page.locator('.trakbot-dock-launcher').click();
    await page.locator('.trakbot-dock-panel').waitFor({state:'visible'});
    assert(!await page.locator('.trakbot-dock--editing').count(),
      width+'×'+height+': reopened bot retained stale keyboard-editing state');
    const closeButton=page.locator('.trakbot-dock-close');
    const closeGeometry=await closeButton.evaluate(el=>{
      const box=el.getBoundingClientRect(),head=el.closest('.trakbot-dock-head').getBoundingClientRect();
      const hit=document.elementFromPoint(box.left+box.width/2,box.top+box.height/2);
      return {width:box.width,height:box.height,inside:box.left>=head.left-.5&&box.right<=head.right+.5&&box.top>=head.top-.5&&box.bottom<=head.bottom+.5,hit:hit===el||el.contains(hit)};
    });
    assert(closeGeometry.width>=44&&closeGeometry.height>=44&&closeGeometry.inside&&closeGeometry.hit,
      width+'×'+height+': close touch target inaccessible '+JSON.stringify(closeGeometry));
    await closeButton.click();
    assert(await page.locator('.trakbot-dock-panel').count()===0,
      width+'×'+height+': close blocked');
    assert(!errors.length, width+'×'+height+': runtime errors '+errors.join(' | '));
    console.log('OK TrakBot Android compact '+width+'x'+height+
      ', avatar '+Math.round(geometry.avatar.width)+'px, panel '+Math.round(geometry.panel.height)+'px');
    await context.close();
  }
} finally {
  await browser.close();
}
