// Owner-approved 617 PC / 618 mobile browser public entry routing.
// Real Chromium clicks. Do not reintroduce the retired guest bottom tabs,
// duplicate ECU, guest tours, or public access to protected services.
import {chromium} from 'playwright';
import {mkdir} from 'node:fs/promises';

const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['127.0.0.1','localhost'].includes(new URL(BASE).hostname))throw Error('Local CI only');
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE ? {executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE} : {});
const fail=(message)=>{throw new Error(message)};
const check=(condition,message)=>{if(!condition)fail(message)};
const target=(key)=>'#/explore/'+key;
// Compare exact geometry, stops and paint references after renaming each SVG's
// private IDs. First prove every referenced paint server belongs to this SVG
// and is unique in the document (including offscreen/hidden siblings).
const canonicalGlyph=el=>{
  const copy=el.cloneNode(true), map=new Map();
  for(const node of el.querySelectorAll('[id]')){
    const id=node.id;
    if(map.has(id)||document.querySelectorAll('[id="'+CSS.escape(id)+'"]').length!==1)
      throw Error('Duplicate service pictogram paint ID: '+id);
    map.set(id,'paint'+map.size);
  }
  for(const node of copy.querySelectorAll('*')){
    for(const attr of [...node.attributes]){
      if(attr.name==='id'){node.setAttribute('id',map.get(attr.value));continue;}
      node.setAttribute(attr.name,attr.value.replace(/url\(#([^)]*)\)/g,(_,id)=>{
        if(!map.has(id))throw Error('External or missing service pictogram paint reference: '+id);
        return 'url(#'+map.get(id)+')';
      }));
    }
  }
  return copy.innerHTML;
};


async function guestAuth(page,key,selector,landing) {
  await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
  const link=page.locator(selector).first();
  await link.waitFor({state:'visible'});
  await link.click();
  await page.waitForURL('**/'+target(key));
  const modal=page.getByRole('dialog',{name:'Вход по номеру телефона'});
  await modal.waitFor({state:'visible'});
  check(await page.locator(landing).isVisible(),
    key+': approved landing replaced with old guest page');
  check(await page.locator('.guest-explore-hero:visible').count()===0,
    key+': obsolete guest tour appeared');
  check(await modal.getByText('Вы выбрали:',{exact:false}).isVisible(),
    key+': selected service context not preserved');
}

async function guestTechBaseAfterClosingAuth(page,selector,landing) {
  // The preceding inspection test intentionally leaves the real auth dialog
  // open. Close it like a guest before trying another service on the page.
  const modal=page.getByRole('dialog',{name:'Вход по номеру телефона'});
  await modal.getByRole('button',{name:'Закрыть окно'}).click();
  await modal.waitFor({state:'hidden'});
  await page.waitForURL(u=>u.hash==='#/');
  await page.locator(landing).waitFor({state:'visible'});
  await page.locator(selector).click();
  await page.waitForURL(u=>u.hash==='#/explore/tech');
  await page.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
  check(await modal.count()===0,'Public TechBase must open without a login dialog');
  await page.getByRole('link',{name:'На главную',exact:true}).click();
  await page.waitForURL(u=>u.hash==='#/');
  await page.locator(landing).waitFor({state:'visible'});
}

try {
  for(const [width,height] of [[320,568],[390,844]]) {
    const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,locale:'ru-RU'});
    try {
      const page=await ctx.newPage();
      const writes=[];
      page.on('request',req=>{
        if(new URL(req.url()).pathname.startsWith('/api/') && !['GET','HEAD'].includes(req.method())) writes.push(req.url());
      });
      await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
      const sos=page.locator('#public-home.owner20-home .owner20-alert[href="#/explore/sos"]');
      await sos.waitFor();
      check(await sos.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.height>=44 && r.top>=0 && r.bottom<=innerHeight && r.left>=0 && r.right<=innerWidth &&
          el.contains(document.elementFromPoint(r.left+r.width/2,r.top+r.height/2));
      }),width+'px guest SOS is hidden or covered on the first screen');
      await sos.tap();
      await page.waitForURL('**/#/explore/sos');
      const modal=page.getByRole('dialog',{name:'Вход по номеру телефона'});
      await modal.getByText('После входа выберите выездного мастера, эвакуатор или СТО.',{exact:false}).waitFor();
      await modal.getByRole('button',{name:'Закрыть окно'}).click();
      await sos.waitFor();
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')===null);
      check(writes.length===0,'Opening and closing guest SOS unexpectedly wrote to the API');
      console.log(width+'px guest SOS is visible and tappable, explains sign-in, and closes without sending a request');
    } finally {await ctx.close();}
  }

  // The desktop landing uses its own chrome; shared search is on public inner pages.
  for(const [width,height,hasTouch] of [[980,740,true],[1440,900,false]]) {
    const ctx=await browser.newContext({viewport:{width,height},hasTouch,locale:'ru-RU'});
    try {
      const page=await ctx.newPage();
      await page.goto(BASE+'/#/explore/tech',{waitUntil:'domcontentloaded'});
      await page.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
      const query=page.getByRole('combobox',{name:'Поиск разделов и услуг',exact:true});
      await page.locator('.track-site-search-wrap .track-site-search-icon').click({timeout:8000});
      await query.waitFor({state:'visible',timeout:8000});
      const options=page.getByRole('listbox',{name:'Найденные разделы'});
      const tow=options.getByRole('option',{name:/^Эвакуатор/});
      for(const q of ['эвакуатор','эвакуация тягач','тягач эвакуация','эвакуация   тягач','эвакуация, тягач']){
        await query.fill(q);
        await tow.waitFor({state:'visible'});
        check(await tow.count()===1,'Guest query should find one tow section: '+q);
        check(await tow.getAttribute('href')==='#/explore/tow','Guest search must preserve the selected tow service');
        check(await query.getAttribute('aria-activedescendant')===await tow.getAttribute('id'),'Exact tow result must remain first');
      }
      await query.fill('эвакуация страхование');
      await options.getByText(/^Раздел не найден/).waitFor();
      check(await options.getByRole('option').count()===0,'Mixed unrelated sections cannot produce a result');
      await query.fill('техническая база');
      const techResult=options.getByRole('option',{name:/ТехБаза/});
      await techResult.waitFor({state:'visible'});
      check(await techResult.count()===1&&await techResult.getAttribute('href')==='#/explore/tech',
        'Public TechBase exact route and unique entry must remain intact');
      await query.press('Escape');
      await options.waitFor({state:'hidden'});
      console.log(width+'px guest shared search matches synonyms and rejects unrelated sections');
    } finally {await ctx.close();}
  }

  // Search and the service directory must use the same sign-in gate,
  // keep the selected service, and never submit a request on the guest's behalf.
  const guestJourneys=[
    ['помощь в дороге','Помощь в дороге','sos','Помощь SOS','/sos'],
    ['выездной мастер','Выездной мастер','van','Выездной мастер','/sos/master'],
    ['эвакуатор','Эвакуатор','tow','Эвакуация','/new/tow'],
    ['грузовые сто','Грузовые СТО','sto','СТО и ремонт','/services'],
    ['консультация специалиста','Консультация специалиста','consult','Консультация','/new/consult'],
  ];
  for(const [width,height,hasTouch] of [[390,844,true],[980,740,true],[1440,900,false]])
   for(const [phrase,title,action,authLabel,destination] of guestJourneys) {
    if(width===980&&action!=='tow')continue;
    const ctx=await browser.newContext({viewport:{width,height},hasTouch,isMobile:width<500,locale:'ru-RU',serviceWorkers:'block'});
    try {
      const page=await ctx.newPage();
      const writes=[],unexpectedReads=[];
      let signedIn=false;
      const token='CI-TOW-SEARCH-LOGIN';
      const bearer='Bearer '+token;
      const user={id:'ci-search-tow-customer',name:'Учебный клиент',phone:'+79996669900',roles:['client'],owner_id:null,performer:null};
      // The synthetic identity is not a real database session. Every protected
      // read must belong to this exact simulated bearer, never the CI server.
      const privateReads=new Map([
        ['/api/me',user],
        ['/api/me/offers',[]],
        ['/api/me/notifications',{unread:0,items:[],nextBefore:null}],
        ['/api/vehicles',[]],
        ['/api/me/mini-trailers',{items:[]}],
        ['/api/services',[]],
      ]);
      const publicReads=new Set(['/api/health','/api/legal','/api/pricing','/api/public/techbase']);
      await page.route('**/api/**',route=>{
        const request=route.request(),path=new URL(request.url()).pathname;
        const method=request.method(),authorization=request.headers().authorization;
        if(!['GET','HEAD'].includes(method)){
          writes.push([method,path]);
          if(method==='POST'&&path==='/api/auth/login'){
            signedIn=true;
            return route.fulfill({json:{token,user}});
          }
          if(signedIn&&authorization===bearer&&method==='POST'&&path==='/api/auth/realtime-ticket')
            return route.fulfill({status:503,json:{error:'CI_NO_SOCKET'}});
          return route.fulfill({status:400,json:{error:'unexpected_write'}});
        }
        if(privateReads.has(path)){
          return route.fulfill(signedIn&&authorization===bearer?{json:privateReads.get(path)}:{status:401,json:{error:'unauthorized'}});
        }
        if(authorization===bearer){
          if(!publicReads.has(path)){
            unexpectedReads.push(path);
            return route.fulfill({status:503,json:{error:'unmodelled_authenticated_read'}});
          }
          // Preserve the actual public data while removing the fake credential.
          const headers={...request.headers()};
          delete headers.authorization;
          return route.continue({headers});
        }
        return route.continue();
      });
      const openGuestService=async()=>{
        await page.goto(BASE+'/#/explore/tech',{waitUntil:'domcontentloaded'});
        await page.getByRole('heading',{name:'ТехБаза TrakSOS',exact:true}).waitFor();
        const icon=page.locator('.track-site-search-wrap .track-site-search-icon');
        await (hasTouch?icon.tap():icon.click());
        const query=page.getByRole('combobox',{name:'Поиск разделов и услуг'});
        await query.fill(phrase);
        const result=page.getByRole('option').filter({has:page.getByText(title,{exact:true})});
        await result.waitFor();
        if(hasTouch)await result.tap();
        else await query.press('Enter');
        await page.waitForURL(u=>u.hash==='#/explore/'+action);
        const dialog=page.getByRole('dialog',{name:'Вход по номеру телефона'});
        await dialog.getByText('Вы выбрали: '+authLabel,{exact:true}).waitFor();
        await page.waitForFunction(key=>sessionStorage.getItem('traksos.pendingLandingAction')===key,action);
        return dialog;
      };
      const first=await openGuestService();
      await first.getByRole('button',{name:'Закрыть окно'}).click();
      await first.waitFor({state:'hidden'});
      await page.waitForFunction(()=>sessionStorage.getItem('traksos.pendingLandingAction')===null);
      check(writes.length===0,'Selecting and cancelling a service must not write anything');
      const second=await openGuestService();
      await second.locator('input[type=tel]').fill('+79996669900');
      await second.locator('input[type=password]').fill('TestPassword123');
      // Actual authenticated reads must finish with the same simulated
      // identity, not merely flash an authenticated shell before a 401 logout.
      const protectedReadProof=['/api/me/offers','/api/me/notifications'].map(path=>
        page.waitForResponse(response=>new URL(response.url()).pathname===path&&
          response.request().headers().authorization===bearer&&response.status()===200));
      await second.getByRole('button',{name:'Войти',exact:true}).click();
      // The service opens by hash in an already running document. Do not
      // wait for unrelated artwork/network resources to finish the load event:
      // prove the exact route, the authenticated client shell and dismissed login.
      await page.waitForFunction(expected=>location.hash==='#'+expected,destination);
      await Promise.all(protectedReadProof);
      await page.locator('.app.role-client').waitFor({state:'visible'});
      await second.waitFor({state:'hidden'});
      check(await page.evaluate(()=>localStorage.getItem('traksos.token'))===token,
        'Authenticated fixture session was lost after account reads');
      check(unexpectedReads.length===0,'Unmodelled authenticated GET: '+JSON.stringify(unexpectedReads));
      check(new URL(page.url()).hash==='#'+destination,'Authenticated service route changed after rendering');
      check(await page.evaluate(()=>sessionStorage.getItem('traksos.pendingLandingAction'))===null,
        'Successful sign-in must consume the service intent');
      check(writes.filter(([m,p])=>m==='POST'&&p==='/api/auth/login').length===1 &&
        writes.every(([m,p])=>m==='POST'&&['/api/auth/login','/api/auth/realtime-ticket'].includes(p)),
        'Signing in must not create a service request or other write: '+JSON.stringify(writes));
      console.log(width+'px '+action+': guest search preserves selection, cancels cleanly and resumes the intended route after sign-in');
    } finally {await ctx.close();}
  }

  for(const [width,height] of [[390,844],[1440,900]]) {
    const ctx=await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    const page=await ctx.newPage();
    const errors=[];
    page.on('pageerror',error=>errors.push(error.message));
    await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    const desktop=width>=900;
    const landing='.owner20-home';
    await page.locator(landing).waitFor({state:'visible'});
    const publicGlyphs={};
    const glyphSelectors=desktop?[
      ['master','.owner20-quick a[href="#/explore/van"] svg'],
      ['tow','.owner20-quick a[href="#/explore/tow"] svg'],
      ['service','.owner20-quick a[href="#/explore/sto"] svg'],
      ['insurer','.owner20-feature-insurance svg'],
    ]:[
      ['service','.owner20-quick-sto svg'],
      ['insurer','.owner20-feature-insurance svg'],
    ];
    for(const [key,selector] of glyphSelectors){
      publicGlyphs[key]=await page.locator(selector).first().evaluate(canonicalGlyph);
    }

    if(desktop){
      check(await page.locator('.owner20-quick>a').count()===5,
        'PC must retain five quick service tiles');
      check(await page.locator('.owner20-features>a').count()===5,
        'PC must retain five illustrated feature tiles');
      check(await page.locator('.owner20-quick>a').filter({hasText:'ЭБУ'}).count()===0,
        'ECU is duplicated in quick service tiles');
      check(await page.locator('.owner20-feature-ecu').count()===1,
        'Single illustrated specialists ECU card missing');
      check(await page.locator('.owner20-quick-trakbot').count()===1,
        'Fifth TrakBot tile missing');
      // The new fifth tile opens the ONE existing assistant without navigating.
      await page.locator('.owner20-quick-trakbot').click();
      await page.getByRole('dialog',{name:'TrakBot — личный помощник'}).waitFor();
      check(await page.locator('.trakbot-dock-panel').count()===1,
        'Fifth quick tile spawned more than one TrakBot');
      check(page.url().endsWith('/#/'),'TrakBot navigated away from main page');
      await page.locator('.trakbot-dock-close').click();
      check(await page.locator('.trakbot-dock-panel').count()===0,
        'TrakBot did not close');

      await guestAuth(page,'sos','.owner20-alert',landing);
      await page.getByText('После входа выберите выездного мастера, эвакуатор или СТО.',{exact:false}).waitFor();
      for(const key of ['van','tow','sto','consult']){
        await guestAuth(page,key,'.owner20-quick>a[href="'+target(key)+'"]',landing);
      }
      for(const key of ['ecu','parts','insurance','inspection']){
        await guestAuth(page,key,'.owner20-feature-'+key,landing);
      }
      await guestTechBaseAfterClosingAuth(page,'.owner20-feature-tech',landing);
      for(const key of ['air','club']){
        await guestAuth(page,key,'.owner20-bottom-'+key,landing);
      }

      await page.goto(BASE+'/#/');
      const appCard=page.getByRole('link',{name:'Приложение TrakSOS — информация о публикации'});
      check(await appCard.count()===1,'Desktop app card must have one accessible information link');
      await appCard.click();
      await page.waitForURL('**/#/company');
      const appInfo=page.getByRole('region',{name:'Приложение TrakSOS'});
      await appInfo.waitFor({state:'visible'});
      check(await appInfo.getByText('Ссылка на скачивание появится после публикации приложения.',{exact:false}).isVisible(),
        'Public app status must not promise a published download');
      check(await appInfo.locator('a').count()===0,'Unconfirmed app download link exposed');
      await page.goto(BASE+'/#/');
      const top=page.locator('.owner20-topnav');
      const menus=top.locator('details');
      const summary=menus.nth(0).locator('summary');
      await summary.click();
      check(await menus.nth(0).evaluate(el=>el.open),'Platform dropdown failed');
      await page.mouse.move(0,0);
      check(!await menus.nth(0).evaluate(el=>el.open),'Platform dropdown did not close on mouse leave');
      await summary.click();
      const platformLinks=await menus.nth(0).locator('a').allTextContents();
      check(platformLinks.length===1&&platformLinks[0].trim()==='О нас',
        'Platform menu still exposes fees/tours/terms as public actions');
      await menus.nth(1).locator('summary').click();
      check(!await menus.nth(0).evaluate(el=>el.open),
        'Two desktop menus overlap');
      // Physically move the mouse through the disclosure-to-popup gap.
      // A premature mouseleave must not make its own links unreachable.
      const serviceHeader=await menus.nth(1).locator('summary').boundingBox();
      const serviceLink=menus.nth(1).locator('a[href="#/explore/van"]');
      const serviceBox=await serviceLink.boundingBox();
      check(!!serviceHeader&&!!serviceBox,'Services popup has no geometry');
      await page.mouse.move(serviceHeader.x+serviceHeader.width/2,serviceHeader.y+serviceHeader.height/2);
      await page.mouse.move(serviceBox.x+serviceBox.width/2,serviceBox.y+serviceBox.height/2,{steps:20});
      check(await menus.nth(1).evaluate(el=>el.open),'Services dropdown closed while moving to its own link');
      check(await serviceLink.isVisible(),'Services link vanished before mouse could reach it');
      await menus.nth(1).locator('summary').press('Escape');
      check(!await menus.nth(1).evaluate(el=>el.open),
        'Escape did not close the dropdown');
      await page.locator('.owner20-region>summary').click();
      check(await page.locator('.owner20-region-menu').isVisible(),
        'Region disclosure does not open');
      check(await page.locator('.owner20-region-menu').getByText('TrakSOS — вся Россия').count()===1,
        'Region panel wrongly limits TrakSOS to SPb');
      await page.mouse.move(0,0);
      check(!await page.locator('.owner20-region').evaluate(el=>el.open),
        'Region menu did not close on mouse leave');
      check(await page.locator('.owner20-region-menu a[href="#/login"]').count()===1,
        'Region availability should open sign-in');
      // The owner-approved coverage control now expands the live opt-in map
      // rather than taking the guest directly to sign-in.
      const coverage=page.getByRole('button',{name:'Подробнее о покрытии →'});
      check(await coverage.count()===1,'Expanded coverage trigger missing');
      await coverage.click();
      const network=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
      await network.waitFor({state:'visible'});
      check(await network.getByRole('button',{name:'Закрыть карту'}).count()===1,
        'Network modal lacks accessible close action');
      await page.keyboard.press('Escape');
      await network.waitFor({state:'detached'});
      check(await coverage.evaluate(el=>document.activeElement===el),
        'Closing coverage map did not restore keyboard focus to footer trigger');
      check(await top.locator(':scope > a[href="#/join"]').count()===0,
        'Partner action must be inside submenu, not a second top-level link');
      await page.locator('.owner20-topnav details').nth(3).locator('summary').click();
      check(await page.locator('.owner20-topnav details').nth(3).locator('a[href="#/join"]').count()===1,
        'Partner CTA does not lead to partner signup');
      await page.locator('.owner20-topnav details').nth(3).locator('a[href="#/join"]').click();
    } else {
      // Approved mobile 618 already has first-screen auth and a real
      // "Возможности" menu: the old 4-link bottom tabbar is NOT allowed.
      check(await page.locator('.track-guest-tabbar').count()===0,
        'Retired unstyled guest tabbar returned below the legal footer');
      check(await page.locator('.owner20-region-menu').getByText('TrakSOS — вся Россия').count()===1,
        'Mobile landing incorrectly claims SPb-only platform');
      check(await page.locator('.owner20-signin').count()===1,
        'Mobile first-screen sign-in is missing');
      check(await page.locator('.owner20-mobile-register').count()===1,
        'Mobile first-screen registration is missing');
      for(const key of ['sos','air','sto','ecu','parts','insurance']){
        await guestAuth(page,key,({sos:'.owner20-alert',air:'.owner20-broadcast',sto:'.owner20-quick-sto',ecu:'.owner20-feature-ecu',parts:'.owner20-feature-parts',insurance:'.owner20-feature-insurance'})[key],landing);
      }
      // The secondary insurance CTA must use the same contextual login as the main tile.
      await guestAuth(page,'insurance','.owner20-feature-insurance',landing);
      check(await page.getByRole('dialog',{name:'Вход по номеру телефона'}).getByText('Вы выбрали: Страхование',{exact:true}).isVisible(),
        'Secondary mobile insurance CTA lost its selected-service context');
      for(const [key,selector] of [
        ['parts','.owner20-feature-parts'],['inspection','.owner20-feature-inspection']
      ]) {
        await guestAuth(page,key,selector,landing);
      }

      await guestTechBaseAfterClosingAuth(page,'.owner20-feature-tech',landing);

      // Browser entry actions stay on the first screen in the header; the
      // hero leads to services without duplicate auth or an old guest guide.
      await page.goto(BASE+'/#/');
      const hero=page.locator('.owner20-hero-links');
      await page.locator('.owner20-compact-menu summary').click();
      const services=page.locator('.owner20-compact-menu').getByRole('button',{name:'Сервисы',exact:true});
      await services.press('Enter');
      check(new URL(page.url()).hash==='#/' &&
        await page.locator('#public-services').evaluate(el=>document.activeElement===el),
        'Mobile hero must reveal the actual services without unrelated navigation');
      check(await hero.locator('a[href="#/login"], a[href="#/register"], a[href="#/explore/guide"]').count()===0,
        'Mobile hero duplicates header auth or opens an obsolete guest guide');
      const signin=page.locator('.owner20-signin');
      check(await signin.getAttribute('href')==='#/login','First-screen sign-in path changed');
      await signin.click();
      await page.waitForURL('**/#/login');
      await page.getByRole('heading',{name:'Вход по номеру телефона'}).waitFor();
      await page.goto(BASE+'/#/');
      const register=page.locator('.owner20-mobile-register');
      await register.click();
      await page.waitForURL('**/#/register');
      await page.getByRole('heading',{name:'Регистрация в TrakSOS'}).waitFor();

      await page.goto(BASE+'/#/');
      const mobileCoverage=page.getByRole('button',{name:'Подробнее о покрытии →'});
      await mobileCoverage.click();
      const mobileMap=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
      await mobileMap.waitFor({state:'visible'});
      const externalMap=mobileMap.getByRole('link',{name:/Санкт-Петербург в Яндекс Картах.*ориентир, не наличие исполнителей/});
      check(await externalMap.count()===1&&await externalMap.isVisible()&&
        await externalMap.getAttribute('href')==='https://yandex.ru/maps/2/saint-petersburg/?ll=30.314130%2C59.938630&z=10'&&
        await externalMap.getAttribute('target')==='_blank'&&
        await externalMap.getAttribute('rel')==='noopener noreferrer',
        'Shared mobile map lost the explicitly labelled external geographic reference');
      await mobileMap.getByRole('button',{name:'Закрыть карту'}).click();
      await mobileMap.waitFor({state:'detached'});
      check(await mobileCoverage.evaluate(el=>document.activeElement===el),'Mobile map did not restore trigger focus');
      const menu=page.locator('.owner20-compact-menu');
      await menu.locator('summary').click();
      const links=menu.locator('nav');
      for(const key of ['van','tow','sto','ecu','consult','parts','insurance'])
        check(await links.locator('a[href="'+target(key)+'"]').count()===1,
          'Mobile catalogue missing '+key);
      check(await links.locator('a[href="#/company"]').count()===1,
        'Mobile About link missing');
      check(await links.locator('a[href="#/join"]').count()===1,
        'Mobile partner registration missing');
      check(await links.locator('a[href="#/login"]').count()===1,
        'Mobile support must lead to login');
      await links.locator('a[href="#/join"]').click();
    }

    await page.waitForURL('**/#/join');
    await page.getByRole('heading',{name:'Работать с TrakSOS'}).waitFor();
    const roles=page.locator('.guest-partner-role');
    check(await roles.count()===4,'Public signup must show 4 approved partner choices');
    for(const [key,title] of [
      ['master','Мастер'],['tow','Эвакуаторщик'],
      ['service','СТО'],['insurer','Страховой агент']
    ]){
      const role=page.getByRole('button',{name:title,exact:true});
      await role.click();
      check(await role.getAttribute('aria-pressed')==='true',
        'Partner signup role not selectable: '+key);
      const btn=page.locator('.guest-partner-role-'+key);
      const symbol=btn.locator('.guest-partner-role-label svg');
      check(await symbol.count()===1,
        key+': partner choice lacks canonical vector service symbol');
      if(publicGlyphs[key]) {
        const glyph=await symbol.evaluate(canonicalGlyph);
        check(glyph===publicGlyphs[key],
          key+': partner icon no longer matches exact '+(desktop?'PC':'mobile/Android')+' public service pictogram');
      }
      if(width===390) {
        if(key==='tow'){
          const label=await btn.locator('.guest-partner-role-label b').evaluate(el=>({
            text:el.textContent.trim(),whiteSpace:getComputedStyle(el).whiteSpace,
            width:el.clientWidth,scrollWidth:el.scrollWidth,
          }));
          check(label.text==='Эвакуаторщик'&&label.whiteSpace==='nowrap'&&
            label.scrollWidth<=label.width+2,
            'Mobile tow partner label wrapped or clipped: '+JSON.stringify(label));
        }
        const image=await btn.evaluate(el=>({
          before:getComputedStyle(el,'::before').backgroundImage,
          position:getComputedStyle(el,'::before').backgroundPosition,
          after:getComputedStyle(el,'::after').backgroundImage,
        }));
        if(key!=='insurer'){
          check(image.before.includes('traksos-service-scenes-desktop-hq.webp'),
            key+': photography hidden behind obsolete gradient: '+JSON.stringify(image));
          const expected={master:0,tow:33.3333,service:66.6667}[key];
          check(Math.abs(parseFloat(image.position)-expected)<0.5,
            key+': wrong approved photo crop '+image.position);
        }else check(image.after.includes('owner20-artwork-sprite-retouched.webp'),
          'Insurer illustration missing');
      }
    }
    await page.getByRole('button',{name:'Мастер',exact:true}).click();
    for(const name of ['Электрик','Автономщик']){
      const specialty=page.getByRole('button',{name,exact:true});
      await specialty.waitFor();
      await specialty.click();
      check(await specialty.getAttribute('aria-pressed')==='true',
        'Multi-specialty option not retained: '+name);
    }

    // Published legal documents and About remain public. The old guide/help
    // routes must never return old pink/white pages for anonymous visitors.
    const legalShots='e2e/shots/public-documents';
    await mkdir(legalShots,{recursive:true});
    for(const [route,heading] of [
      ['company','Компания TrakSOS'],['offers','Оферты и документы'],
      ['rules','Правила площадки'],['offer/privacy',null],
      ['offer/client',null],['offer/performer',null]
    ]){
      await page.goto(BASE+'/#/'+(route.startsWith('offer/')?'offers':''));
      const links=route.startsWith('offer/')?page.locator('.guest-info-grid'):page.locator('.site-footer');
      const link=links.locator('a[href="#/'+route+'"]');
      const selectedTitle=route.startsWith('offer/')?await link.locator('b').innerText():null;
      await link.click();
      await page.waitForURL('**/#/'+route);
      if(heading) await page.getByRole('heading',{name:heading,exact:true}).waitFor();
      else {
        const document=page.locator('main.public-offer-page');
        await document.locator('.offer-text, .offer-unpublished').waitFor();
        check(!await document.getByRole('alert').count(),route+': legal document request failed');
        const unpublished=document.locator('.offer-unpublished');
        if(await unpublished.count()){
          await document.getByRole('heading',{name:selectedTitle,exact:true}).waitFor();
          const art=await unpublished.evaluate(node=>getComputedStyle(node,'::before').backgroundImage);
          check(art.includes('owner20-artwork-sprite-retouched.webp'),route+': missing approved document illustration');
        }
      }
      if(route==='offers' && width<900){
        // Captured 390px legal page previously had TrakBot covering the note.
        // Use actual glyph-line rectangles, not the note element's entire box.
        const footnote=await page.evaluate(()=>{
          const note=document.querySelector('.guest-info-offers > .guest-info-note');
          const bot=document.querySelector('.trakbot-dock-launcher');
          if(!note||!bot)return {missing:true};
          const range=document.createRange();range.selectNodeContents(note);
          const b=bot.getBoundingClientRect();
          const textRects=[...range.getClientRects()].filter(r=>r.width>0&&r.height>0);
          return {missing:false,lines:textRects.length,
            overlap:textRects.some(r=>r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top),
            noteWidth:note.getBoundingClientRect().width,
            bot:[b.left,b.top,b.right,b.bottom]};
        });
        check(!footnote.missing&&footnote.lines>0&&footnote.noteWidth>170&&!footnote.overlap,
          'Mobile legal footnote hidden under floating TrakBot: '+JSON.stringify(footnote));
      }
      if(width<900){
        // Secondary legal/info pages must use the approved 618 non-floating dock:
        // a fixed mascot covered a Rules accordion, the cookie notice and
        // the Offers footnote despite the old screenshot-only gate passing.
        const legalBot=await page.evaluate(()=>{
          const dock=document.querySelector('.guest-app:not(.guest-home) > .trakbot-dock');
          const launcher=dock?.querySelector('.trakbot-dock-launcher');
          if(!dock||!launcher)return {missing:true};
          const b=launcher.getBoundingClientRect();
          const targets=['.guest-info-note','.site-footer .banner[role="note"] > .note',
            '.tr-rules-public button[aria-expanded]'];
          const overlaps=[];
          for(const selector of targets){
            for(const el of document.querySelectorAll(selector)){
              const range=document.createRange();range.selectNodeContents(el);
              if([...range.getClientRects()].some(r=>r.width>0&&r.height>0&&
                r.left<b.right&&r.right>b.left&&r.top<b.bottom&&r.bottom>b.top))
                overlaps.push(selector);
            }
          }
          return {position:getComputedStyle(dock).position,overlaps,
            hasLauncher:launcher.getBoundingClientRect().width>=44};
        });
        check(!legalBot.missing&&legalBot.position==='relative'&&legalBot.hasLauncher&&
          legalBot.overlaps.length===0,
          route+': TrakBot must follow mobile legal content instead of covering it: '+JSON.stringify(legalBot));
      }
      await page.screenshot({path:legalShots+'/'+route.replace('/','-')+'-'+width+'.png',animations:'disabled'});
      if(route.startsWith('offer/')){
        const back=page.getByRole('link',{name:'← К документам',exact:true});
        check(await back.getAttribute('href')==='#/offers','Guest document return must keep the public catalog');
        await back.click();
        await page.getByRole('heading',{name:'Оферты и документы',exact:true}).waitFor();
      }
    }
    for(const route of ['help','explore/guide','explore/pricing']){
      await page.goto(BASE+'/#/'+route);
      check(await page.locator('.guest-explore-hero:visible').count()===0,
        route+': old public tour leaked');
      check(await page.getByRole('dialog',{name:'Вход по номеру телефона'}).count()===1 ||
        await page.getByRole('heading',{name:'Вход по номеру телефона'}).count()===1,
        route+': protected route did not lead to sign-in');
    }
    check(errors.length===0,
      width+'px: JS errors '+errors.join('; '));
    const widths=await page.evaluate(()=>({
      viewport:document.documentElement.clientWidth,
      scroll:document.documentElement.scrollWidth
    }));
    check(widths.scroll<=widths.viewport+3,
      width+'px: horizontal overflow '+JSON.stringify(widths));
    await ctx.close();
  }
  // The illustration and link to Yandex remain explicitly separate from
  // the public, verified partner feed on a narrow phone.
  for(const [width,height] of [[320,568],[390,844]]) {
    const ctx=await browser.newContext({viewport:{width,height},isMobile:true,hasTouch:true,locale:'ru-RU'});
    try {
      const page=await ctx.newPage();
      const errors=[];
      page.on('pageerror',error=>errors.push(error.message));
      let calls=0;
      // A basemap outage must not reveal broken image placeholders or hide verified STO data.
      let tilesUnavailable=true;
      await page.route('https://tile.openstreetmap.org/**',route=>tilesUnavailable
        ? route.fulfill({status:503,body:''})
        : route.fulfill({contentType:'image/svg+xml',body:'<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256"><rect width="256" height="256" fill="#204757"/></svg>'}));
      await page.route('**/api/public/partner-map',async route=>{
        calls++;
        if(calls===1)return route.fulfill({status:503,json:{error:'unavailable'}});
        if(calls===2)return route.continue(); // Real empty local PostgreSQL.
        return route.fulfill({json:{source:'verified_stationary_opt_in',
          points:[{id:'map-fixture',kind:'service',name:'Тестовая станция',lat:60,lng:93},
             {id:'map-west-fixture',kind:'service',name:'Западная тестовая СТО',lat:59.93,lng:30.3}]}});
      });
      await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
      const trigger=page.getByRole('button',{name:'Развернуть карту партнёров',exact:true});
      await trigger.waitFor();
      const originalMapUrl=page.url();
      // The modal intentionally makes the guest shell inert and aria-hidden.
      // Inspect the same opener's DOM attribute while it is excluded from ARIA.
      const mapToggle=page.locator('#public-home.owner20-home [data-guest-partner-map-primary]');
      check(await mapToggle.count()===1&&await trigger.evaluate(el=>el.matches('[data-guest-partner-map-primary]')),
        'Map opener must be the single canonical shared-home control');
      check(await trigger.getAttribute('aria-expanded')==='false','Closed map trigger must announce collapsed');
      check(calls===0,'The map feed was requested before opening the dialog');
      check(await page.getByText('Пример зоны покрытия (не реальные исполнители)',{exact:true}).isVisible(),
        'Demo map was no longer marked as an illustration');
      check((await trigger.boundingBox()).height>=44,'Map trigger below 44px');
      await trigger.tap();
      const dialog=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
      const close=dialog.getByRole('button',{name:'Закрыть карту'});
      await dialog.getByText('Данные сети временно недоступны.',{exact:false}).waitFor();
      check(await mapToggle.getAttribute('aria-expanded')==='true','Open map trigger must announce expanded');
      check(await mapToggle.evaluate(el=>!!el.closest('[inert][aria-hidden="true"]')),
        'Background map trigger must be inert and hidden from assistive technology while the modal is open');
      check(await trigger.count()===0,'Inert background map trigger remained accessible');
      check(page.url()===originalMapUrl,'Opening map changed the guest route');
      check(await dialog.locator('.tr-network-marker').count()===0,'Error state has fictitious map points');
      await dialog.getByRole('button',{name:'Повторить загрузку'}).tap();
      await dialog.getByText('Пока нет СТО, разрешивших показывать проверенное местоположение',{exact:false}).waitFor();
      check(await dialog.locator('.tr-network-marker').count()===0,'Empty public API rendered fake points');
      await dialog.locator('.tr-network-tile-status').getByText('Подложка карты не загрузилась.',{exact:true}).waitFor();
      check(await dialog.locator('.tr-network-tiles img:visible').count()===0,'Basemap outage showed broken tiles');
      if(width===320) {
        const zoom=await dialog.getByRole('button',{name:'Показать Россию'}).boundingBox();
        const notice=await dialog.locator('.tr-network-notice').boundingBox();
        check(zoom.x+zoom.width<=notice.x,'Map action overlaps the notice');
      }
      check(await dialog.evaluate(el=>{
        const r=el.getBoundingClientRect();
        return r.left>=0 && r.right<=innerWidth && r.top>=0 && r.bottom<=innerHeight;
      }),width+'px map dialog fell outside the viewport');
      await close.tap();
      await dialog.waitFor({state:'hidden'});
      check(await trigger.evaluate(el=>document.activeElement===el),'Mobile map trigger did not regain focus');
      check(await trigger.getAttribute('aria-expanded')==='false','Closing map did not reset expanded state');
      check(page.url()===originalMapUrl,'Closing map changed the guest route');
      await trigger.tap();
      const tileStatus=dialog.locator('.tr-network-tile-status');
      await tileStatus.getByText('Подложка карты не загрузилась. Список СТО доступен.',{exact:true}).waitFor();
      check(await dialog.locator('.tr-network-tiles img:visible').count()===0,'Failed basemap displayed broken tiles');
      const directory=dialog.getByRole('button',{name:'Показать партнёров (2)',exact:true});
      await directory.tap();
      const list=dialog.getByRole('group',{name:'Список подтверждённых СТО'});
      const search=list.getByRole('searchbox',{name:'Поиск по названию'});
      await search.waitFor();
      check(await list.evaluate(el=>{
        const footer=el.closest('.tr-network-viewport')?.querySelector('.tr-network-attribution');
        return !!footer&&el.getBoundingClientRect().bottom<=footer.getBoundingClientRect().top+1;
      }),'Partner directory overlaps the measured map-retry footer');
      await search.fill('несуществующая');
      await list.getByText('СТО с таким названием не найдены.').waitFor();
      await search.fill('Западная-тестовая');
      await list.getByText('Найдено: 1',{exact:true}).waitFor();
      await page.keyboard.press('Escape');
      await list.waitFor({state:'detached'});
      await page.waitForFunction(()=>document.activeElement?.classList.contains('tr-network-list-trigger'));
      await directory.tap();
      // Selecting a western point changes the tile URLs. A recovered provider
      // must clear the old view's failure without losing verified partner data.
      tilesUnavailable=false;
      await list.getByRole('button',{name:'Западная тестовая СТО',exact:true}).tap();
      await dialog.locator('.tr-network-tiles img:visible').first().waitFor();
      await tileStatus.waitFor({state:'detached'});
      await dialog.getByRole('group',{name:'Список подтверждённых СТО'}).waitFor({state:'detached'});
      await dialog.getByText('Западная тестовая СТО',{exact:true}).waitFor();
      const west=dialog.getByRole('button',{name:'СТО Западная тестовая СТО',exact:true});
      check(await west.isVisible(),'Chosen western partner did not move into viewport');
      await dialog.getByRole('button',{name:'Скрыть карточку'}).tap();
      await list.waitFor();
      check(await search.inputValue()==='Западная-тестовая','Partner search lost after card close');
      await page.waitForFunction(()=>document.activeElement?.getAttribute('data-partner-list-id')==='map-west-fixture');
      await page.keyboard.press('Escape');
      await list.waitFor({state:'detached'});
      await dialog.getByRole('button',{name:'Показать Россию'}).tap();
      await dialog.getByRole('button',{name:'СТО Тестовая станция'}).tap();
      await dialog.getByText('Проверенная стационарная СТО · партнёр сети',{exact:true}).waitFor();
      await dialog.getByRole('button',{name:'Скрыть карточку'}).tap();
      await dialog.getByRole('button',{name:'Приблизить карту'}).tap();
      await page.keyboard.press('Escape');
      await dialog.waitFor({state:'hidden'});
      check(await trigger.evaluate(el=>document.activeElement===el),'Escape did not restore trigger focus');
      check(await trigger.getAttribute('aria-expanded')==='false','Escape did not reset expanded state');
      check(page.url()===originalMapUrl,'Escape changed the guest route');
      check(errors.length===0,'Mobile partner map raised JS errors: '+errors.join('; '));
      console.log(width+'px verified partner map: tap, retry, real empty response, fixture pin, zoom and close');
    } finally {await ctx.close();}
  }

  // A real public-map click must keep the station through isolated login,
  // then recheck its opt-in before opening the normal authenticated detail.
  const mapStationId='11111111-2222-4333-8444-555555555555';
  const mapContext=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
  try{
    const page=await mapContext.newPage();
    let authenticated=false, published=true, detailReads=0, publicReads=0;
    const mutations=[];
    await page.route('https://tile.openstreetmap.org/**',r=>r.abort());
    await page.route('**/api/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      const method=route.request().method();
      const user={id:'ci-map-client',name:'Тест',phone:'+79996669900',roles:['client'],owner_id:null,performer:null};
      if(path==='/api/auth/login'&&method==='POST'){
        authenticated=true;return route.fulfill({json:{token:'CI-MAP-LOGIN',user}});
      }
      if(!['GET','HEAD'].includes(method)){mutations.push(path);return route.fulfill({status:400,json:{error:'unexpected_write'}});}
      if(path==='/api/me')return route.fulfill(authenticated?{json:user}:{status:401,json:{error:'unauthorized'}});
      if(path==='/api/public/partner-map'){
        publicReads++;
        return route.fulfill({json:{source:'verified_stationary_opt_in',points:published?
          [{id:mapStationId,kind:'service',name:'СТО для проверки перехода',lat:60,lng:93}]:[]}});
      }
      if(path==='/api/services/'+mapStationId){
        detailReads++;
        return route.fulfill({json:{id:mapStationId,name:'СТО для проверки перехода',address:'Тестовый адрес',
          hours:'',accepts:[],reviews:[],rating:null,paused:false,lat:60,lng:93}});
      }
      return route.fulfill({json:{}});
    });
    await page.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    await page.getByRole('button',{name:'Развернуть карту партнёров',exact:true}).click();
    const dialog=page.getByRole('dialog',{name:'Карта партнёров TrakSOS'});
    await dialog.getByRole('button',{name:'Показать партнёров (1)'}).click();
    await dialog.getByRole('button',{name:'СТО для проверки перехода',exact:true}).click();
    await dialog.getByRole('link',{name:'Войти для выбора сервиса'}).click();
    const auth=page.getByRole('dialog',{name:'Вход по номеру телефона'});
    await auth.getByText('После входа проверим доступность выбранной СТО',{exact:false}).waitFor();
    await page.waitForFunction(id=>sessionStorage.getItem('traksos.pendingCatalogChoice')==='sto/map-'+id,mapStationId);
    await auth.locator('input[type=tel]').fill('+79996669900');
    await auth.locator('input[type=password]').fill('TestPassword123');
    await auth.getByRole('button',{name:'Войти',exact:true}).click();
    await page.waitForFunction(id=>location.hash==='#/services/'+id+'/public-map',mapStationId);
    await page.getByRole('heading',{name:'СТО для проверки перехода'}).waitFor();
    check(publicReads>=2&&detailReads>0,'Selected station was not rechecked after login');
    check(await page.evaluate(()=>sessionStorage.getItem('traksos.pendingCatalogChoice'))===null,'Station hint was not consumed');
    const before=detailReads;
    published=false;
    await page.reload();
    await page.getByText('Выбранная СТО больше не доступна на публичной карте',{exact:true}).waitFor();
    check(detailReads===before,'Revoked public station selection opened private detail');
    check(!mutations.some(p=>p.includes('/book')||p.includes('/orders')||p.includes('/payments')),'Public map handoff created a booking or payment');
  }finally{await mapContext.close();}

  // Signed-in customers following a public service bookmark should open the
  // existing working section immediately, not silently fall back to the desk.
  const signedInContext=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
  try {
    await signedInContext.addInitScript(()=>localStorage.setItem('traksos.token','CI-CUSTOMER-DEEPLINK'));
    const signedInPage=await signedInContext.newPage();
    await signedInPage.route('**/api/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/me')return route.fulfill({status:200,contentType:'application/json',
        body:JSON.stringify({id:'ci-customer',name:null,phone:'',roles:['client'],
          owner_id:null,company_name:null,company_inn:null,rating:null,rating_count:0,performer:null})});
      return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    });
    for(const [service,route] of [
      ['van','#/sos/master'],['tow','#/new/tow'],['sto','#/services'],
      ['consult','#/new/consult'],['insurance','#/insurance/request/new'],
      ['parts','#/shop'],['inspection','#/garage'],['ecu','#/new/ecu'],
      ['sos','#/sos'],['air','#/air'],['club','#/air'],
      ['tech','#/techbase/driver'],['garage','#/garage'],
      ['training','#/training'],['trakbot','#/trakbot']
    ]){
      await signedInPage.goto(BASE+'/#/explore/'+service,{waitUntil:'domcontentloaded'});
      await signedInPage.waitForFunction(expected=>location.hash===expected,route);
      check(signedInPage.url().endsWith(route),
        'Authenticated customer service link '+service+' did not open '+route);
      check(await signedInPage.evaluate(()=>
        sessionStorage.getItem('traksos.pendingLandingAction'))===null,
        'Authenticated shortcut '+service+' left a stale service for the next sign-in');
    }
    // Reuse the isolated authenticated context with a persistent test token.
    // The guest sign-in journey above stays separate and performs no bookings.
    await signedInPage.setViewportSize({width:1440,height:900});
    const searchWrites=[];
    signedInPage.on('request',req=>{
      const path=new URL(req.url()).pathname;
      if(path.startsWith('/api/')&&!['GET','HEAD','OPTIONS'].includes(req.method())&&path!=='/api/auth/realtime-ticket')
        searchWrites.push([req.method(),path]);
    });
    for(const [route,label] of [['client','← К справке'],['unknown-ci-document','К справке']]){
      await signedInPage.goto(BASE+'/#/offer/'+route,{waitUntil:'domcontentloaded'});
      const back=signedInPage.locator('main.public-offer-page').getByRole('link',{name:label,exact:true});
      await back.waitFor();
      check(await back.getAttribute('href')==='#/help','Signed-in document return must open existing role-aware help');
      await back.click();
      await signedInPage.getByRole('heading',{name:'Справка',exact:true}).waitFor();
      await signedInPage.waitForURL(u=>u.hash==='#/help');
      // The isolated API deliberately returns {} for economics. A malformed
      // response must keep Help and its legal navigation available.
      await signedInPage.getByRole('alert').filter({hasText:'Не удалось загрузить актуальные условия.'}).waitFor({state:'visible'});
      await signedInPage.getByRole('button',{name:'Повторить загрузку',exact:true}).waitFor({state:'visible'});
      const contract=signedInPage.getByRole('link',{name:'Оферта для клиентов',exact:true});
      await contract.waitFor({state:'visible'});
      check(await contract.count()===1&&await contract.getAttribute('href')==='#/offer/client','Client help lost its contract link');
    }
    check(searchWrites.length===0,'Document navigation must not create a request: '+JSON.stringify(searchWrites));
    await signedInPage.goto(BASE+'/#/menu',{waitUntil:'domcontentloaded'});
    await signedInPage.waitForURL(u=>u.hash==='#/menu');
    const exactSearch=signedInPage.locator('.app.role-client').getByRole('combobox',{name:'Поиск разделов и услуг'});
    await exactSearch.fill('выездной мастер');
    const mechanic=signedInPage.getByRole('option').filter({has:signedInPage.getByText('Выездной мастер',{exact:true})});
    await mechanic.waitFor();
    check(await mechanic.getAttribute('href')==='#/sos/master','Authenticated search must link to the mobile mechanic form');
    await exactSearch.press('Enter');
    await signedInPage.waitForURL(u=>u.hash==='#/sos/master');
    check(await signedInPage.evaluate(()=>sessionStorage.getItem('traksos.pendingLandingAction'))===null,
      'Authenticated search must not create a pending guest selection');
    check(searchWrites.length===0,'Authenticated search must not create a request: '+JSON.stringify(searchWrites));
    console.log('1440px van: signed-in search opens the dedicated mobile mechanic form');
    await signedInPage.goto(BASE+'/#/explore/unknown-ci-service');
    await signedInPage.waitForFunction(()=>location.hash==='#/');
    check(await signedInPage.evaluate(()=>sessionStorage.getItem('traksos.pendingLandingAction'))===null,
      'Unknown signed-in service left stale booking intent');
    // A sibling tab changing accounts cannot carry this tab's pending
    // vehicle/catalogue selection into the new account's workspace.
    await signedInPage.evaluate(()=>{
      sessionStorage.setItem('traksos.pendingLandingAction','insurance');
      sessionStorage.setItem('traksos.pendingCatalogChoice','insurance/quote');
      window.dispatchEvent(new StorageEvent('storage',{
        key:'traksos.token',oldValue:'CI-CUSTOMER-DEEPLINK',
        newValue:'CI-OTHER-ACCOUNT',storageArea:localStorage
      }));
    });
    await signedInPage.waitForFunction(()=>location.hash==='#/' &&
      sessionStorage.getItem('traksos.pendingLandingAction')===null &&
      sessionStorage.getItem('traksos.pendingCatalogChoice')===null);
  }finally{await signedInContext.close();}
  // A public deep link must not open client-only workspaces for a courier,
  // master, station or other non-customer role.
  const partnerContext=await browser.newContext({viewport:{width:1024,height:900},locale:'ru-RU'});
  try {
    await partnerContext.addInitScript(()=>localStorage.setItem('traksos.token','CI-COURIER-DEEPLINK'));
    const partnerPage=await partnerContext.newPage();
    await partnerPage.route('**/api/**',async route=>{
      const path=new URL(route.request().url()).pathname;
      if(path==='/api/me')return route.fulfill({status:200,contentType:'application/json',
        body:JSON.stringify({id:'ci-courier',name:null,phone:'',roles:['courier'],
          owner_id:null,company_name:null,company_inn:null,rating:null,rating_count:0,performer:null})});
      return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    });
    await partnerPage.goto(BASE+'/#/explore/van',{waitUntil:'domcontentloaded'});
    await partnerPage.waitForFunction(()=>location.hash==='#/');
    check(!partnerPage.url().includes('/sos/master'),
      'Public bookmark must not bypass role checks for a courier');
  }finally{await partnerContext.close();}
  // The public legal footer must recover after its first API request fails;
  // neither a hard reload nor invented legal/contact data is acceptable.
  const legalContext=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
  try {
    const legalPage=await legalContext.newPage();
    let requests=0;
    let firstResolved;
    const firstRequest=new Promise(resolve=>{firstResolved=resolve;});
    await legalPage.route('**/api/legal',async route=>{
      requests++;
      const first=requests===1;
      await route.fulfill({status:first?503:200,contentType:'application/json',
        body:first?JSON.stringify({error:'temporary_unavailable'}):
          JSON.stringify({brand:'TrakSOS',entity:'CI-LEGAL-RESTORED'})});
      if(first)firstResolved();
    });
    await legalPage.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    await legalPage.locator('.site-footer').waitFor();
    await firstRequest;
    await legalPage.evaluate(()=>window.dispatchEvent(new Event('online')));
    await legalPage.locator('.site-footer').getByText('CI-LEGAL-RESTORED').waitFor();
    check(requests>=2,'Legal footer did not retry after offline/online');
    check(await legalPage.locator('.site-footer').getByText('CI-LEGAL-RESTORED').count()===1,
      'Recovered legal details must not be duplicated');
  }finally{await legalContext.close();}
  // A storage read can throw synchronously before React mounts (for example
  // a restricted browser profile). The approved guest page must still paint.
  const restrictedContext=await browser.newContext({viewport:{width:390,height:844},locale:'ru-RU'});
  try {
    await restrictedContext.addInitScript(()=>{
      const realGet=Storage.prototype.getItem;
      Storage.prototype.getItem=function(key){
        if(key==='traksos.reduceMotion' || key==='traksos.sandboxMode')
          throw new DOMException('storage denied','SecurityError');
        return realGet.call(this,key);
      };
    });
    const restrictedPage=await restrictedContext.newPage();
    const failures=[];
    restrictedPage.on('pageerror',e=>failures.push(e.message));
    await restrictedPage.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    await restrictedPage.locator('main.owner20-home').waitFor({state:'visible',timeout:15000});
    check(failures.length===0,'Denied motion or sandbox preference storage blanked the guest app: '+failures.join('; '));
    check(await restrictedPage.getByRole('link',{name:'Войти',exact:true}).count()===1,
      'Login must remain reachable when the motion preference cannot be read');
  }finally{await restrictedContext.close();}
  // The transport may receive a real 401 after React has mounted an account
  // workspace. Mock ONLY this isolated browser network (never a production
  // login): a fake test token is enough to reproduce the stale identity bug.
  const expiredContext=await browser.newContext({viewport:{width:1024,height:900},locale:'ru-RU'});
  try {
    await expiredContext.addInitScript(()=>{
      localStorage.setItem('traksos.token','CI-EXPIRED-FAKE-SESSION');
    });
    const expiredPage=await expiredContext.newPage();
    let release401;
    let sawTicket,sawStaleProfile;
    let profileReads=0,holdStaleProfile=false;
    const staleProfiles=[];
    const ticketRequest=new Promise(resolve=>{sawTicket=resolve;});
    const staleProfileRequest=new Promise(resolve=>{sawStaleProfile=resolve;});
    const profileResponse=JSON.stringify({
      id:'ci-courier-identity',phone:'',name:null,roles:['courier'],
      owner_id:null,company_name:null,company_inn:null,
      rating:null,rating_count:0,performer:null
    });
    await expiredPage.route('**/api/**',async route=>{
      const url=new URL(route.request().url());
      if(url.pathname==='/api/me'){
        profileReads++;
        // Startup can trigger more than one profile read (visibility/online).
        // Do not block initialization while waiting for the workspace to mount.
        if(holdStaleProfile){
          staleProfiles.push(()=>route.fulfill({status:200,
            contentType:'application/json',body:profileResponse}));
          sawStaleProfile();
          return;
        }
        return route.fulfill({status:200,contentType:'application/json',
          body:profileResponse});
      }
      if(url.pathname==='/api/auth/realtime-ticket'){
        release401=()=>route.fulfill({status:401,contentType:'application/json',
          body:JSON.stringify({error:'expired_session',message:'Session expired'})});
        sawTicket();
        return;
      }
      return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    });
    await expiredPage.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    await expiredPage.locator('.app.role-courier').waitFor({state:'visible'}).catch(error=>{
      throw Error(`Expired-session fixture failed to mount (profile reads: ${profileReads})`,{cause:error});
    });
    await Promise.race([ticketRequest,new Promise((_,reject)=>
      setTimeout(()=>reject(Error('Session ticket request did not start')),10000))]);
    check(typeof release401==='function','WebSocket ticket did not reach the protected API');
    // A profile refresh was already in flight when the old ticket expired.
    // Its delayed HTTP 200 must never resurrect the expired courier account.
    holdStaleProfile=true;
    await expiredPage.evaluate(()=>window.dispatchEvent(new Event('online')));
    await Promise.race([staleProfileRequest,new Promise((_,reject)=>
      setTimeout(()=>reject(Error('Stale profile refresh did not start')),10000))]);
    check(staleProfiles.length>0,'Missing delayed profile response');
    await release401();
    await expiredPage.waitForURL('**/#/login');
    await expiredPage.locator('.app.role-courier').waitFor({state:'detached'});
    await expiredPage.getByRole('dialog',{name:'Вход по номеру телефона'}).waitFor();
    check(await expiredPage.evaluate(()=>localStorage.getItem('traksos.token'))===null,
      '401 must clear the obsolete bearer token');
    check(await expiredPage.locator('.tr-approved-route-unavailable').count()===0,
      'Expired account must render sign-in, not a misleading already-signed-in page');
    holdStaleProfile=false;
    await Promise.all(staleProfiles.map(release=>release()));
    await expiredPage.waitForTimeout(200);
    check(await expiredPage.locator('.app.role-courier').count()===0,
      'A delayed previous-session profile re-mounted the expired workspace');
    check(await expiredPage.evaluate(()=>localStorage.getItem('traksos.offlineIdentity'))===null,
      'Stale previous-session profile may not persist an offline account');
  }finally{await expiredContext.close();}
  // Two concurrent profile refreshes with the SAME bearer token may complete
  // out of order; stale old roles/identities must not overwrite newer data.
  const refreshContext=await browser.newContext({viewport:{width:1024,height:900},locale:'ru-RU'});
  try {
    await refreshContext.addInitScript(()=>localStorage.setItem('traksos.token','CI-SAME-TOKEN'));
    const refreshPage=await refreshContext.newPage();
    let profileCount=0,phase='initial',oldSeen,latestSeen;
    const oldProfiles=[],latestProfiles=[];
    const oldStarted=new Promise(resolve=>{oldSeen=resolve;});
    const latestStarted=new Promise(resolve=>{latestSeen=resolve;});
    const profile=(id)=>JSON.stringify({
      id,phone:'',name:null,roles:['courier'],owner_id:null,
      company_name:null,company_inn:null,rating:null,rating_count:0,performer:null
    });
    await refreshPage.route('**/api/**',async route=>{
      const pathname=new URL(route.request().url()).pathname;
      if(pathname==='/api/me'){
        profileCount++;
        // Model the deliberate refresh phases, not absolute request numbers.
        if(phase==='initial')return route.fulfill({status:200,contentType:'application/json',
          body:profile('CI-INITIAL')});
        if(phase==='old'){oldProfiles.push(()=>route.fulfill({status:200,
          contentType:'application/json',body:profile('CI-STALE')}));oldSeen();return;}
        if(phase==='latest'){latestProfiles.push(()=>route.fulfill({status:200,
          contentType:'application/json',body:profile('CI-LATEST')}));latestSeen();return;}
        return route.fulfill({status:200,contentType:'application/json',
          body:profile('CI-LATEST')});
      }
      if(pathname==='/api/auth/realtime-ticket')
        return route.fulfill({status:503,contentType:'application/json',
          body:JSON.stringify({error:'CI_NO_SOCKET'})});
      return route.fulfill({status:200,contentType:'application/json',body:'{}'});
    });
    await refreshPage.goto(BASE+'/#/',{waitUntil:'domcontentloaded'});
    await refreshPage.locator('.app.role-courier').waitFor({state:'visible'}).catch(error=>{
      throw Error(`Refresh fixture failed to mount (profile reads: ${profileCount})`,{cause:error});
    });
    await refreshPage.waitForFunction(()=>{
      try{return JSON.parse(localStorage.getItem('traksos.offlineIdentity'))?.id==='CI-INITIAL';}
      catch{return false;}
    });
    phase='old';
    await refreshPage.evaluate(()=>window.dispatchEvent(new Event('online')));
    await Promise.race([oldStarted,new Promise((_,reject)=>
      setTimeout(()=>reject(Error('first refresh did not start')),10000))]);
    phase='latest';
    await refreshPage.evaluate(()=>window.dispatchEvent(new Event('online')));
    await Promise.race([latestStarted,new Promise((_,reject)=>
      setTimeout(()=>reject(Error('second refresh did not start')),10000))]);
    check(oldProfiles.length>0&&latestProfiles.length>0,'Both refresh phases must reach the API');
    phase='settled';
    await Promise.all(latestProfiles.map(release=>release()));
    await refreshPage.waitForFunction(()=>{
      try{return JSON.parse(localStorage.getItem('traksos.offlineIdentity'))?.id==='CI-LATEST';}
      catch{return false;}
    });
    await Promise.all(oldProfiles.map(release=>release()));
    await refreshPage.waitForTimeout(150);
    check(await refreshPage.evaluate(()=>{
      try{return JSON.parse(localStorage.getItem('traksos.offlineIdentity'))?.id;}
      catch{return null;}
    })==='CI-LATEST',
      'older same-token profile overwrote the latest verified offline identity');
  }finally{await refreshContext.close();}
}finally{await browser.close();}
console.log('PASS: owner-approved 617/618 routes, service auth, offline identity refresh races and session expiry');
