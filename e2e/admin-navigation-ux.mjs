// Full administration UX: every section is reachable, readable and responsive.
// Operates ONLY against the synthetic local CI server. Never touches production.
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';

const BASE = process.env.BASE_URL ?? 'http://127.0.0.1:8080';
if (!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Admin visual/navigation audit is LOCAL ONLY');

const sections = [
  ['queue','Модерация'],['summary','Сводка'],['cases','Заявки и мультизаявки'],['orders','Все заказы'],
  ['dispatch','Распределение'],['demand','Проблемные заявки'],
  ['support','Обращения'],['registry','Единая база'],['search','Поиск'],['people','Все люди'],
  ['access','Регистрация и доступы'],
  ['verify','Проверка'],['bases','Рембазы'],['ecu','Стационарные ЭБУ'],['vehicleServices','Страхование и ТО'],
  ['serviceFinance','Счета и выплаты СТО'],['payments','Деньги'],['offers','Оферты'],
  ['announcements','Объявления и комиссии'],['stats','Статистика'],
  ['flagged','Подозрительное'],['diagnostics','Журнал ошибок'],['settings','Настройки'],
];
const login = await fetch(BASE+'/api/auth/login',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({phone:'+79990000001',password:'TrakSOS-Test-2026!'})
});
if (!login.ok) throw Error('Synthetic local administrator fixture is missing: '+login.status);
const {token} = await login.json();
await mkdir('e2e/shots/admin-ux',{recursive:true});
const browser = await chromium.launch();
try {
  for(const width of [390,1440]) {
    const context = await browser.newContext({viewport:{width,height:900},locale:'ru-RU'});
    const page = await context.newPage();
    const jsErrors = [];
    page.on('pageerror',error=>jsErrors.push(error.message));
    await page.addInitScript(value=>{
      localStorage.setItem('traksos.token',value);
      localStorage.setItem('traksos.mode','admin');
    },token);
    await page.goto(BASE+'/#/admin/section/summary',{waitUntil:'domcontentloaded'});
    await page.locator('.admin-stage-head h2').getByText('Сводка',{exact:true}).waitFor();
    const navigation = page.getByRole('navigation',{name:'Разделы администрации'});
    const mobile = width < 951;
    const openNav = async () => {
      if(mobile) {
        const toggle = page.getByRole('button',{name:/Разделы управления/});
        if(await toggle.getAttribute('aria-expanded')==='false') await toggle.click();
      }
      await navigation.waitFor({state:'visible'});
    };
    const checkLayout = async label => {
      const geometry=await page.evaluate(()=>({
        viewport:document.documentElement.clientWidth,
        width:document.documentElement.scrollWidth,
        mainWidth:document.querySelector('.admin-stage')?.getBoundingClientRect().width ?? 0,
        bodyWidth:document.body.scrollWidth,
      }));
      if(geometry.width > geometry.viewport+3 || geometry.bodyWidth > geometry.viewport+3)
        throw Error(width+'px, '+label+': horizontal overflow '+JSON.stringify(geometry));
      if(geometry.mainWidth < 200)throw Error(width+'px, '+label+': inaccessible workspace '+JSON.stringify(geometry));
      if(jsErrors.length)throw Error(width+'px, '+label+': JavaScript error '+jsErrors.join('; '));
    };
    // A normal admin navigation must never silently enter a client sandbox.
    if(await page.locator('.desktop-nav a[href*="/admin/test-center/client"], .admin-navigation a[href*="/admin/test-center"]').count())
      throw Error('Duplicate or implicit sandbox link in ordinary admin navigation');
    await checkLayout('dashboard');
    await page.screenshot({path:'e2e/shots/admin-ux/initial-'+width+'.png',fullPage:true});
    await openNav();
    if(await navigation.locator('.admin-nav-item').count()!==sections.length)
      throw Error(width+'px: missing navigation section(s)');
    const search = navigation.getByRole('searchbox',{name:'Поиск раздела администрации'});
    // Work vocabulary must find the canonical section, not create new routes.
    for (const [query,label] of [['  ОСАГО  ','Страхование и ТО'],['КАСКО','Страхование и ТО'],['техосмотр','Страхование и ТО'],['выдать   права','Регистрация и доступы'],['назначение ролей','Регистрация и доступы']]) {
      await search.fill(query);
      if(await navigation.locator('.admin-nav-item').count()!==1 || !await navigation.getByRole('button',{name:label,exact:true}).isVisible())
        throw Error(width+'px: incorrect admin section alias '+query);
    }
    // Exact abbreviations and everyday work vocabulary should rank the intended route first.
    for(const [query,label] of [['ТО','Страхование и ТО'],['страховка','Страхование и ТО'],['права выдать','Регистрация и доступы'],['ошибки','Журнал ошибок'],['тикеты','Обращения'],['диспетчер','Распределение']]){
      await search.fill(query);
      const first=navigation.locator('.admin-nav-item').first();
      if(await first.getAttribute('aria-label')!==label)
        throw Error(width+'px: incorrect top-ranked admin section '+query);
    }
    await search.fill('ТО');
    if(await navigation.locator('.admin-nav-item').count()!==1)
      throw Error(width+'px: short abbreviation must not match unrelated word fragments');
    await search.fill('несуществующий раздел 123');
    if(await navigation.locator('.admin-nav-item').count()!==0 || !await navigation.getByText('Ничего не найдено. Попробуйте другое слово.',{exact:true}).isVisible())
      throw Error(width+'px: unknown query should show no results');
    await search.fill('');
    if(await navigation.locator('.admin-nav-item').count()!==sections.length)
      throw Error(width+'px: clearing search must restore all sections');
    // Keyboard selection focuses the destination, Back restores the source filter.
    await search.fill('настройки');
    await search.focus();
    await page.keyboard.press('Tab');
    const settings= navigation.getByRole('button',{name:'Настройки',exact:true});
    if(!await settings.evaluate(el=>document.activeElement===el))
      throw Error(width+'px: keyboard cannot reach filtered section');
    await page.keyboard.press('Enter');
    await page.waitForURL(/#\/admin\/section\/settings$/);
    await page.waitForFunction(()=>document.activeElement===document.querySelector('.admin-stage-head h2')
      && document.activeElement?.textContent==='Настройки');
    await page.goBack();
    await page.waitForURL(/#\/admin\/section\/summary$/);
    await page.waitForFunction(()=>document.activeElement===document.querySelector('.admin-nav-search input')
      && document.activeElement?.value==='настройки');
    if(await navigation.locator('.admin-nav-item').count()!==1)
      throw Error(width+'px: Back did not restore filtered navigation');
    await search.fill('');
    if(await navigation.locator('.admin-nav-item').count()!==sections.length)
      throw Error(width+'px: restored search cannot be cleared');
    await search.fill('страхование');
    if(await navigation.locator('.admin-nav-item').count()!==1)
      throw Error(width+'px: section filtering does not work');
    await navigation.getByRole('button',{name:'Страхование и ТО',exact:true}).click();
    await page.waitForURL(/#\/admin\/section\/vehicleServices$/);
    await page.locator('.admin-stage-head h2').getByText('Страхование и ТО',{exact:true}).waitFor();
    await page.getByRole('link',{name:'Управлять регистрацией страховых агентов'}).click();
    await page.waitForURL(/#\/admin\/section\/access$/);
    await page.getByRole('heading',{name:'Зарегистрировать человека вручную'}).waitFor();
    await page.getByRole('region',{name:'Допуск страховых агентов'}).waitFor();
    await page.goBack();
    await page.waitForURL(/#\/admin\/section\/vehicleServices$/);
    await checkLayout('insurance after search');
    await page.screenshot({path:'e2e/shots/admin-ux/insurance-'+width+'.png',fullPage:true});
    // Every control must navigate to its own deep-linkable section, not a single text strip.
    for(const [id,name] of sections) {
      await openNav();
      await navigation.getByRole('button',{name,exact:true}).click();
      await page.waitForURL(new RegExp('#/admin/section/'+id+'$'));
      // 617 uses one canonical section title for support and statistics.
      // Keep the actual admin stage mounted; only its redundant heading is hidden.
      if(['support','stats'].includes(id)){
        await page.locator('.desktop-content > .tr-inner-hero h1')
          .getByText(name,{exact:true}).waitFor();
        await page.locator('.admin-stage-content').waitFor({state:'visible'});
      }else{
        await page.locator('.admin-stage-head h2').getByText(name,{exact:true}).waitFor();
      }
      if (await page.locator('.admin-command-hero').count() !== 0)
        throw Error(id + ': obsolete admin landing hero repeated above the actual section');
      if(id==='diagnostics') {
        // Existing journal navigation stays intact. Observe only synthetic
        // local traffic, and exercise the new optional panel on demand.
        let overviewCalls=0;
        const endpoint='**/api/admin/technical-overview';
        await page.route(endpoint,route=>{
          overviewCalls++;
          return route.fulfill({status:200,json:{
            coverage:'partial_sources_only',overallHealth:'unknown',evaluatedAtMs:10000,
            alerts:{coverage:'registered_series_only',truncated:false,items:[]},
            http:{state:'not_configured',value:null},
            httpHistoryWriter:{state:'not_configured',value:null},
            providers:['sms_send','push_batch','payment_lookup','refund_lookup','invoice_lookup']
              .map(operation=>({operation,state:'not_configured',value:null})),
            otherSources:{queues:'unknown',backups:'unknown',certificates:'unknown',externalObserver:'unknown',hostResourceLimits:'unknown'}
          }});
        });
        await page.getByText('Техническое состояние платформы',{exact:true}).click();
        const overview=page.getByRole('region',{name:'Технический мониторинг'});
        const refresh=overview.getByRole('button',{name:'Обновить технический обзор'});
        await refresh.waitFor();
        if(overviewCalls!==0)throw Error('Technical overview loaded without explicit action');
        await refresh.click();
        await overview.getByText('Нет зарегистрированных серий в выборке.',{exact:true}).waitFor();
        if(overviewCalls!==1)throw Error('Technical overview did not perform exactly one GET');
        await page.getByRole('button',{name:'Показать ошибки'}).waitFor();
        await checkLayout('technical overview inside diagnostics');
        await page.unroute(endpoint);
      }
      if(id==='dispatch') {
        await page.getByRole('heading',{name:'Диспетчерская'}).waitFor();
        await page.getByRole('button',{name:'Обновить данные'}).waitFor();
        await page.getByText('Настройки распределения и торгов').waitFor();
        const search = page.getByRole('searchbox',{name:'Найти заявку по номеру, имени или месту'});
        await search.fill('Тестовый поиск');
        if(await search.inputValue() !== 'Тестовый поиск') throw Error('Dispatcher search cannot be edited');
      }
      if(id==='ecu') {
        await page.getByText('Проверка стационарных точек ЭБУ',{exact:true}).waitFor();
        await page.getByText('Это не выездная услуга и не тариф по километрам.',{exact:false}).waitFor();
      }
      if(id==='cases') {
        await page.getByRole('heading',{name:'Заявки и мультизаявки'}).first().waitFor();
        await page.getByRole('searchbox',{name:'Найти заявку, мультизаявку или автомобиль'}).waitFor();
        await page.getByRole('button',{name:'Модерировались'}).waitFor();
        // Isolated synthetic data: exercise clickable relation links without any production writes.
        const root='00000000-0000-4000-8000-000000000001';
        const vehicleId='00000000-0000-4000-8000-000000000002';
        const clientId='00000000-0000-4000-8000-000000000003';
        const performerId='00000000-0000-4000-8000-000000000004';
        const caseRow={id:root,number:301,case_number:'М-000011',client_name:'Учебный клиент',
          vehicle_brand:'R',vehicle_plate:'Т101ТТ',order_count:1,workshop_count:1,
          has_active:true,moderated:true,opened_at:'2026-11-18T11:00:00Z'};
        const stage={id:root,number:301,stage_no:1,vehicle_id:vehicleId,client_id:clientId,
          client_name:'Учебный клиент',performer_id:performerId,performer_name:'Учебный мастер',
          service:'diag',status:'accepted',created_at:'2026-11-18T11:00:00Z',problem:'Диагностика двигателя'};
        const booking={id:'00000000-0000-4000-8000-000000000005',number:304,stage_no:2,
          status:'expected',center_name:'Учебная СТО',need:'Диагностика',when_day:'2026-11-18'};
        const caseDetail={root_id:root,case_number:'М-000011',multi:true,stages:[stage],
          bookings:[booking],vehicle:{id:vehicleId,owner_id:clientId,brand:'R',model:'Грузовик',
          plate:'Т101ТТ',year:2010},vehicle_history:[],vehicle_history_bookings:[],
          events:[{order_id:root,type:'created',created_at:'2026-11-18T11:00:00Z'}],
          chat:[{id:'msg-one',order_id:root,kind:'text',body:'Проверка связи',
          sender_name:'Учебный клиент',created_at:'2026-11-18T11:03:00Z'}],
          payments:[],payouts:[],moderation:[],notes:[],document_status:'Демо без реального чека'};
        await page.route('**/api/admin/cases?**',route=>route.fulfill({status:200,json:{items:[{...caseRow,is_multi:true}],hasMore:false,nextBefore:null}}));
        await page.route('**/api/admin/cases/'+root,route=>route.fulfill({status:200,json:caseDetail}));
        await page.route('**/api/admin/cases/'+root+'/history?**',route=>{
          const kind=new URL(route.request().url()).searchParams.get('kind');
          const items=kind==='events'?caseDetail.events.map((e,i)=>({...e,id:'event-'+i})):
            kind==='chat'?caseDetail.chat:kind==='vehicle_orders'?caseDetail.vehicle_history:kind==='vehicle_bookings'?caseDetail.vehicle_history_bookings:null;
          if(!items)throw Error('Unexpected history kind '+kind);
          return route.fulfill({status:200,json:{rootId:root,kind,items,hasMore:false,nextBefore:null}});
        });
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('button',{name:'Открыть М-000011'}).click();
        const modal=page.getByRole('dialog',{name:'Подробности заявки'});
        await modal.getByRole('button',{name:/Этап 1 · заказ №301/}).click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await modal.getByRole('button',{name:/Автомобиль и история ТС/}).click();
        await modal.getByRole('heading',{name:'Карточка автомобиля'}).waitFor();
        const ownerProfile=modal.getByRole('link',{name:/Владелец · открыть профиль/});
        await ownerProfile.waitFor();
        if(await ownerProfile.getAttribute('href')!=='#/admin/user/'+clientId)throw Error('Vehicle owner link is not navigable');
        const back=modal.getByRole('button',{name:/Вернуться назад/});
        await back.click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        const vehicleButton=modal.getByRole('button',{name:/Автомобиль и история ТС/});
        if(!await vehicleButton.evaluate(el=>document.activeElement===el))throw Error('Nested Back must restore vehicle link focus');
        await modal.getByRole('button',{name:/Клиент · профиль/}).click();
        await modal.getByRole('heading',{name:/карточка пользователя/}).waitFor();
        const fullProfile=modal.locator('a[href="#/admin/user/'+clientId+'"]');
        if(await fullProfile.count()!==1)throw Error('Admin person link is not navigable');
        await back.click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await back.click();
        await modal.getByRole('button',{name:/СТО · запись №304/}).click();
        await modal.getByRole('heading',{name:'Запись СТО №304'}).waitFor();
        if(await modal.locator('a[href="#/booking/'+booking.id+'"]').count()!==1)
          throw Error('Booking link is not navigable');
        await back.click();
        await modal.getByRole('button',{name:'Ход работ'}).click();
        await modal.getByRole('button',{name:'Заказ №301 ↗'}).click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await back.click();
        await modal.getByRole('button',{name:'Чат'}).click();
        await modal.getByText('Проверка связи').waitFor();
        await modal.getByRole('button',{name:'Заказ №301 ↗'}).click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await modal.getByRole('button',{name:'Закрыть окно'}).click();
        await checkLayout('case links and drilldowns');
      }
      if(id==='access') {
        await page.getByRole('heading',{name:'Зарегистрировать человека вручную'}).waitFor();
        await page.getByRole('button',{name:'Создать учётную запись'}).waitFor();
        await page.getByRole('button',{name:'Создать обращение разработчику'}).waitFor();
      }
      await checkLayout(id);
      if(['queue','summary','payments','vehicleServices','stats','settings'].includes(id))
        await page.screenshot({path:'e2e/shots/admin-ux/'+id+'-'+width+'.png',fullPage:true});
    }
    // Refresh must retain the selected section. Going back to a section should work too.
    await page.reload({waitUntil:'domcontentloaded'});
    await page.locator('.admin-stage-head h2').getByText('Настройки',{exact:true}).waitFor();
    if(await page.getByText('Страховые агенты',{exact:true}).count() || await page.getByRole('region',{name:'Допуск страховых агентов'}).count())
      throw Error('Partner registration controls duplicated inside settings');
    // The empty API response must render a branded, actionable state, not a blank panel.
    await page.route('**/api/admin/orders',route=>route.fulfill({status:200,json:[]}));
    await page.goto(BASE+'/#/admin/section/orders');
    await page.locator('.admin-stage-head h2').getByText('Все заказы',{exact:true}).waitFor();
    await page.getByRole('status',{name:'Нет заказов'}).waitFor();
    await page.locator('.admin-orders-zero .tr-approved-empty-scene img').waitFor();
    await page.locator('.admin-orders-zero a[href="#/admin/section/cases"]').waitFor();
    await page.screenshot({path:'e2e/shots/admin-ux/orders-empty-'+width+'.png',fullPage:true});
    await checkLayout('deep link');
    await context.close();
  }
  // Direct support deep links must expose the real queue without a preliminary
  // manual scroll, even when the approved visual chrome has little vertical space.
  for(const [width,height] of [[1024,600],[320,568],[568,320]]){
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    try{
      const page=await context.newPage();
      await page.addInitScript(value=>{
        localStorage.setItem('traksos.token',value);
        localStorage.setItem('traksos.mode','admin');
      },token);
      await page.goto(BASE+'/#/admin/section/support',{waitUntil:'domcontentloaded'});
      await page.locator('.tr-inner-hero h1').getByText('Обращения',{exact:true}).waitFor();
      const stage=page.getByRole('region',{name:'Рабочий раздел: Обращения'});
      const open=stage.getByRole('button',{name:'Открытые',exact:true});
      const closed=stage.getByRole('button',{name:'Закрытые',exact:true});
      await open.waitFor();
      await closed.waitFor();
      await page.evaluate(()=>document.fonts.ready);
      await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'||a.effect?.getTiming().iterations===Infinity));
      const geometry=await open.evaluate(el=>{
        const r=el.getBoundingClientRect();
        const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);
        return {top:r.top,bottom:r.bottom,viewport:innerHeight,
          clickable:!!hit&&(hit===el||el.contains(hit)),hit:hit?{tag:hit.tagName,classes:String(hit.className),text:hit.textContent?.trim().slice(0,100)}:null,scrollY:scrollY,
          pageWidth:document.documentElement.scrollWidth,viewportWidth:document.documentElement.clientWidth};
      });
      if(geometry.top<0||geometry.bottom>geometry.viewport||!geometry.clickable||geometry.scrollY>2||geometry.pageWidth>geometry.viewportWidth+3)
        throw Error(width+'x'+height+': direct support queue not accessible on first screen '+JSON.stringify(geometry));
      const nav=page.getByRole('navigation',{name:'Разделы администрации'});
      if(width<=950)await page.getByRole('button',{name:/Разделы управления/}).click();
      await nav.getByRole('button',{name:'Настройки',exact:true}).waitFor();
      await page.screenshot({path:'e2e/shots/admin-ux/support-direct-'+width+'x'+height+'.png',fullPage:true});
    }finally{await context.close();}
  }
  console.log('Admin: all '+sections.length+' sections, search, real deep links, responsive layout and screenshots OK');
}finally{await browser.close();}
