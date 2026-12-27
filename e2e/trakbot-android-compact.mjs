// Compact TrakBot / TrackSalesBot in a real Chromium Android-sized viewport.
// All authentication and chat data in this test are intercepted locally; no real
// user account, message, payment, or external AI service is involved.
import { chromium } from 'playwright';

const BASE = process.env.BASE_URL ?? 'http://localhost:8080';
const browser = await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE});
const screenshots = process.env.TRAKBOT_COMPOSER_SCREENSHOTS;
const assert = (ok, why) => { if (!ok) throw new Error(why); };
const sizes = [
  { width: 320, height: 568 }, { width: 568, height: 320 },
  { width: 320, height: 640 }, { width: 360, height: 720 },
  { width: 390, height: 844 }, { width: 412, height: 915 },
  { width: 640, height: 360 }, { width: 768, height: 850 }, { width: 1440, height: 900 },
];
async function checkComposer(page, label) {
  const box=page.locator('.trakbot-dialog .compose');
  const input=box.getByRole('textbox',{name:'Сообщение TrakBot'});
  const send=box.getByRole('button',{name:'Отправить'});
  const paint=()=>send.evaluate(el=>{
    const css=getComputedStyle(el);
    return {image:css.backgroundImage,fill:css.backgroundColor,text:css.color,opacity:css.opacity,
      focus:el.matches(':focus-visible'),outline:css.outlineColor,style:css.outlineStyle,width:css.outlineWidth};
  });
  assert(await send.isDisabled(),label+': blank composer must not send');
  const off=await paint();
  await input.fill('Есть проблема с тормозами');
  assert(await send.isEnabled(),label+': message must enable Send');
  await input.press('Tab');
  const on=await paint();
  if(screenshots) await page.screenshot({path:screenshots+'/'+label+'.png'});
  assert(off.image==='none'&&off.fill==='rgb(53, 63, 72)'&&off.text==='rgb(198, 208, 216)'&&off.opacity==='1',
    label+': disabled composer is not muted and readable '+JSON.stringify(off));
  assert(on.image==='none'&&on.fill==='rgb(255, 174, 87)'&&on.text==='rgb(25, 30, 35)',
    label+': active composer is not amber '+JSON.stringify(on));
  assert(on.focus&&['rgb(255, 224, 179)','rgb(255, 156, 97)','rgb(255, 154, 79)'].includes(on.outline)&&on.style==='solid'&&on.width==='2px',
    label+': keyboard focus is not visibly outlined '+JSON.stringify(on));
  return input;
}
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
      viewport: { width, height }, isMobile: width<1000, hasTouch: width<1000, deviceScaleFactor: 2,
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
    const fakeNotice=(id,read_at=null)=>({id,read_at,title:'Учебное уведомление '+id,body:'Учебная почта',kind:'general',created_at:'2026-11-25T00:00:00Z'});
    let mailbox=width===390?{unread:1,items:[fakeNotice(101)]}:{unread:0,items:[]};
    let mailboxReads=0;
    await page.route(url=>url.pathname==='/api/me/notifications'&&(!url.search||url.search==='?limit=1'), route => {
      if(new URL(route.request().url()).search==='?limit=1')mailboxReads++;
      return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(mailbox)});
    });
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
    if(width===1440){
      await page.emulateMedia({reducedMotion:'reduce'});
      await page.goto(BASE+'/#/trakbot',{waitUntil:'domcontentloaded'});
      await page.locator('.trakbot-message--bot').filter({hasText:'Это общий код OBD-II'}).waitFor({timeout:15000});
      await checkComposer(page,'full-1440');
      assert(!errors.length,'desktop full chat runtime errors '+errors.join(' | '));
      console.log('OK TrakBot desktop 1440×900 composer (reduced motion)');
      await context.close();
      continue;
    }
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
    assert(geometry.messageHeights?.client>=40,
      width+'×'+height+': history needs room to render, not just scrollHeight overflow');
    assert(geometry.scrollableMessages,
      width+'×'+height+': long messages should scroll inside chat, not enlarge panel '+JSON.stringify(geometry.messageHeights));

    const input=await checkComposer(page,'compact-'+width);
    await input.focus();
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
    if(height<600){
      const reply=page.locator('.trakbot-message--new .b');
      const firstLineVisible=()=>reply.evaluate(text=>{
        const area=text.closest('.msgs'), body=text.closest('.trakbot-compact-body');
        if(!area||!body)return false;
        const range=document.createRange();range.selectNodeContents(text);
        const first=range.getClientRects()[0];
        if(!first)return false;
        const a=area.getBoundingClientRect(),b=body.getBoundingClientRect();
        return first.top>=Math.max(a.top,b.top)-1 && first.bottom<=Math.min(a.bottom,b.bottom)+1;
      });
      assert(await firstLineVisible(),
        width+'×'+height+': first line of the newly received reply is clipped');
      if(screenshots) await page.screenshot({path:screenshots+'/compact-reply-'+width+'.png'});
      const parts=dialog.getByRole('button',{name:'Подобрать запчасть',exact:true});
      await parts.click();
      const lookup=dialog.getByRole('textbox',{name:'Название детали или артикул'});
      await lookup.waitFor({state:'visible'});
      const partRequests=[];
      await page.route('**/api/trakbot/parts/lookup', route=>{
        partRequests.push(route.request().postDataJSON());
        return route.fulfill({status:200,json:{status:'not_found',message:'Учебный результат подбора',items:[]}});
      });
      await dialog.getByText('Уточнить машину (необязательно)',{exact:true}).click();
      await lookup.fill('фильтр');
      const yearInput=dialog.getByRole('textbox',{name:'Год машины для подбора'});
      const submitParts=dialog.getByRole('button',{name:'Найти запчасть',exact:true});
      for(const invalid of ['20240','2024x','2024 9']){
        await yearInput.fill('');await yearInput.focus();await page.keyboard.insertText(invalid);
        assert(await yearInput.inputValue()===invalid,'Pasted year may not be silently corrected');
        await submitParts.click();
        const yearError=dialog.getByRole('alert').getByText('Укажите год выпуска четырьмя цифрами (1980–2100) или оставьте поле пустым.',{exact:true});
        await yearError.waitFor();
        assert(await yearInput.getAttribute('aria-invalid')==='true'&&
          await yearInput.getAttribute('aria-describedby')===await yearError.getAttribute('id')&&
          await yearInput.evaluate(el=>document.activeElement===el),'Invalid year should identify and focus its field');
        assert(partRequests.length===0,'Invalid pasted year must not call parts lookup');
      }
      await yearInput.fill('2024');
      await submitParts.click();
      await dialog.getByText('Учебный результат подбора',{exact:true}).waitFor();
      assert(partRequests.length===1&&partRequests[0].year===2024,'Corrected year should be sent exactly once');
      console.log('PASS TrakBot manual year rejects pasted invalid data',width,height);
      await lookup.press('Escape');
      await parts.waitFor({state:'visible',timeout:5000});
      assert(await lookup.count()===0,'optional parts lookup must close without replacing the chat');
      assert(await reply.count()===1,'opening parts must preserve the reply');
    }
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
    if(width===390){
      await page.emulateMedia({reducedMotion:'reduce'});
      const dock=page.getByRole('complementary',{name:'Помощник TrakBot'});
      const badge=dock.locator('.trakbot-dock-unread');
      const status=dock.getByRole('status', {includeHidden:true});
      await badge.filter({hasText:/^1$/}).waitFor();
      assert(await status.textContent()==='', 'Initial unread notices are not a new delivery');
      const refresh=async()=>{
        const before=mailboxReads;
        await Promise.all([
          page.waitForEvent('response',{predicate:r=>new URL(r.url()).pathname==='/api/me/notifications'&&new URL(r.url()).search==='?limit=1'}),
          page.evaluate(()=>window.dispatchEvent(new Event('focus'))),
        ]);
        assert(mailboxReads===before+1,'One inbox read, shared by launcher and bell');
        await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
      };
      // Another count alone is not proof of a new row on legacy API responses.
      mailbox={unread:3};await refresh();
      assert(await badge.textContent()==='3'&&await status.textContent()==='', 'Counts alone do not announce a delivery');
      mailbox={unread:2,items:[fakeNotice(102),fakeNotice(101)]};
      await refresh();
      await dock.getByText('TrakBot: почту привёз.',{exact:true}).waitFor();
      assert(await dock.getByRole('dialog').count()===0,'Mail must not auto-open TrakBot');
      assert(await page.getByRole('link',{name:'Уведомления: 2 новых'}).count()===1,'Existing bell changes with the same snapshot');
      await refresh(); // Same snapshot: still only one badge/status, no automatic action.
      assert(await status.count()===1 && await page.evaluate(()=>location.hash)==='#/menu','Replayed refresh opened an inbox');
      // The standalone bot (used by the native menu and inline workspaces)
      // has the same existing inbox action, even when no dock is mounted.
      await page.evaluate(()=>location.hash='/trakbot');
      await page.getByRole('main').getByRole('link',{name:/Открыть уведомления/}).waitFor();
      assert(await page.getByRole('main').getByText('Почту привёз!',{exact:true}).isVisible(),
        'Confirmed arrival disappeared when moving to the full bot');
      assert(await page.locator('.trakbot-dock').count()===0,'Full bot must not gain a floating launcher');
      await checkComposer(page,'full-390');
      await page.evaluate(()=>location.hash='/menu');
      await launch.waitFor();
      const oldAnswers=interceptedAnswers;
      const writesBefore=requests.filter(r=>/^POST \/api\/me\/notifications/.test(r)).length;
      await launch.click();
      const openInbox=dock.getByRole('link',{name:/Открыть уведомления/});
      await openInbox.waitFor();
      assert(await dock.getByText('Почту привёз!',{exact:true}).isVisible(),'Fresh mail text is visible inside the bot');
      await openInbox.click();
      await page.waitForURL('**/#/notifications');
      await page.getByRole('button',{name:/Учебное уведомление 102/}).waitFor();
      assert(interceptedAnswers===oldAnswers,'Mail cannot be sent to chat');
      assert(requests.filter(r=>/^POST \/api\/me\/notifications/.test(r)).length===writesBefore,'Opening the inbox did not mark notices read');
      assert(await page.locator('.trakbot-dock').count()===0,'Inbox keeps its existing uncluttered mobile route');
    }
    assert(!errors.length, width+'×'+height+': runtime errors '+errors.join(' | '));
    console.log('OK TrakBot Android compact '+width+'x'+height+
      ', avatar '+Math.round(geometry.avatar.width)+'px, panel '+Math.round(geometry.panel.height)+'px');
    await context.close();
  }
} finally {
  await browser.close();
}
