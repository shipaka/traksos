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
  ['flagged','Подозрительное'],['diagnostics','Журнал ошибок'],['shop','Магазин'],['settings','Настройки'],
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
      const statsReads=[],statsWrites=[];
      const statsEndpoint=url=>url.pathname==='/api/admin/stats'&&['?days=30','?days=7'].includes(url.search);
      const statsWatch=request=>{if(request.method()!=='GET'&&new URL(request.url()).pathname.startsWith('/api/admin/'))statsWrites.push(request.url());};
      if(id==='stats'){
        page.on('request',statsWatch);
        await page.route(statsEndpoint,route=>{
          const request=route.request(),days=Number(new URL(request.url()).searchParams.get('days'));
          if(request.method()!=='GET')return route.abort();
          statsReads.push(days);
          const asOf='2026-12-30T12:00:00Z',since=new Date(Date.parse(asOf)-days*86400000).toISOString();
          return route.fulfill({status:200,json:{days,since,asOf,
            totals:{created:3,completed:2,cancelled:1,no_performer:0,active:0,sos:0,night:0},
            rates:{completion:2/3,noPerformer:0,accepted5min:1,repeat:0},
            speed:{acceptMedianMin:2,arriveMedianMin:10},
            money:{platform_income:days===30?123400:432100,platform_costs:-5000,online_turnover:654300,refunds:days===30?25000:0},
            people:{performers_approved:1,performers_online:1,verification_queue:0,companies:1,new_users:1,support_open:0},
            incidents:{total:3,multistage:0,stages:3,multistageShare:0},
            byDay:[],byService:[],zones:[],brands:[],cancels:[],
            top:[{id:'00000000-0000-4000-8000-000000000001',name:'Учебный исполнитель',rating:null,completed:2,turnover:987600}]}});});
      }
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
      if(id==='stats'){
        const stage=page.locator('.admin-stage-content');
        const ledger=stage.locator('.tile').filter({has:page.getByText('Итог по реестру платформы',{exact:true})});
        const performers=stage.locator('.card').filter({has:page.getByText('Исполнители по завершённым заявкам',{exact:true})});
        await ledger.getByText(/^1\s+234\s+₽$/).waitFor();
        await ledger.getByText('Не банковские поступления. Возвраты клиентам: 250 ₽',{exact:true}).waitFor();
        await performers.getByRole('columnheader',{name:'Завершённых заявок',exact:true}).waitFor();
        await performers.getByRole('columnheader',{name:'Выезд + работы',exact:true}).waitFor();
        const row=performers.getByRole('row').filter({hasText:'Учебный исполнитель'});
        await row.getByRole('cell',{name:'2',exact:true}).waitFor();
        await row.getByRole('cell',{name:/^9\s+876\s+₽$/}).waitFor();
        await stage.getByRole('button',{name:'7 дней',exact:true}).click();
        await ledger.getByText(/^4\s+321\s+₽$/).waitFor();
        await ledger.getByText('Не банковские поступления. Возвраты клиентам: 0 ₽',{exact:true}).waitFor();
        if(await stage.getByText('Доход площадки',{exact:true}).count()||await stage.getByText('возвратов нет',{exact:true}).count()||
          await performers.getByRole('columnheader',{name:'Оборот',exact:true}).count()||await performers.getByRole('columnheader',{name:'Выездов',exact:true}).count())
          throw Error('Old ambiguous stats labels remain');
        if(!statsReads.includes(30)||!statsReads.includes(7)||statsWrites.length)throw Error('Missing read or unexpected write in stats: '+JSON.stringify({statsReads,statsWrites}));
        page.off('request',statsWatch);await page.unroute(statsEndpoint);
        console.log('PASS admin stats ledger and performer amounts are distinct',width);
      }
      if(id==='shop') {
        const tabs=page.locator('.admin-stage-content .shop-team [role=tab]');
        await tabs.first().waitFor();
        if(await tabs.count()!==5)throw Error('Missing shop management tabs');
        await page.getByRole('tab',{name:'Товары',exact:true}).click();
        await page.getByText('Наполнение разделов',{exact:true}).waitFor();
      }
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
        const settings = page.getByText('Настройки распределения и торгов',{exact:true});
        await settings.waitFor();
        const search = page.getByRole('searchbox',{name:'Поиск заявки',exact:true});
        await search.fill('Тестовый поиск');
        if(await search.inputValue() !== 'Тестовый поиск') throw Error('Dispatcher search cannot be edited');
        const disclosure = settings.locator('..');
        if(await disclosure.getAttribute('open')!==null) throw Error('Dispatcher settings unexpectedly open');
        await page.getByRole('button',{name:'Настройки распределения',exact:true}).press('Enter');
        if(await disclosure.getAttribute('open')===null || !await settings.evaluate(el=>el===document.activeElement))
          throw Error('Dispatcher settings did not open and receive keyboard focus');
        // Isolated fixture: no settings writes reach even the local backend.
        const configPath='**/api/admin/settings/dispatch/compare',writePath='**/api/admin/settings/dispatch',livePath='**/api/admin/live';
        let mode='malformed',writes=0,priorityFirst=false;
        const config=()=>({dispatch:{priorityFirst,ringSeconds:30,auctionMinutes:5,sosAuctionSeconds:60,offerFloor:.8,offerCeil:1.2}});
        await page.route(configPath,route=>mode==='malformed'?route.fulfill({status:200,json:[]}):
          mode==='failed'?route.fulfill({status:503,json:{error:'Учебный отказ чтения'}}):route.fulfill({status:200,json:config()}));
        await page.route(writePath,route=>{
          if(route.request().method()!=='PUT')throw Error('Unexpected settings operation');
          writes++;priorityFirst=route.request().postDataJSON().priorityFirst;
          mode='failed';return route.fulfill({status:503,json:{error:'Учебный потерянный ответ'}});
        });
        await page.route(livePath,route=>route.fulfill({status:200,json:[
          {id:'dispatch-test-a',number:820,status:'searching',service:'electric',created_at:'2026-12-12T10:00:00Z',address:'Москва, учебный адрес',is_sos:false,active_total:2},
          {id:'dispatch-test-b',number:821,status:'accepted',service:'electric',created_at:'2026-12-12T10:00:00Z',address:'Тверь',is_sos:false,active_total:2}
        ]}));
        await page.reload({waitUntil:'domcontentloaded'});
        await page.getByRole('heading',{name:'Диспетчерская'}).waitFor();
        const orderA=page.getByRole('link',{name:'Открыть заявку №820'});
        const orderB=page.getByRole('link',{name:'Открыть заявку №821'});
        await orderA.waitFor();await orderB.waitFor();
        const query=page.getByRole('searchbox',{name:'Поиск заявки',exact:true});
        await query.fill('№820');await orderA.waitFor();await orderB.waitFor({state:'hidden'});
        await query.fill('Москва учебный');await orderA.waitFor();
        if(await orderB.count())throw Error('Address punctuation normalization failed');
        await page.getByRole('button',{name:'Сбросить поиск'}).click();await orderB.waitFor();
        await page.getByRole('button',{name:'Настройки распределения',exact:true}).click();
        const settingsPanel=page.getByText('Настройки распределения и торгов',{exact:true}).locator('..');
        await settingsPanel.getByText('Некорректный ответ настроек распределения',{exact:true}).waitFor();
        await orderA.waitFor();
        mode='valid';
        await settingsPanel.getByRole('button',{name:'Повторить загрузку настроек'}).click();
        const toggle=settingsPanel.getByRole('button',{name:/Сначала заявки нам/});
        await toggle.waitFor();
        await settingsPanel.getByText(/Окончание времени сбора предложений не означает автоназначение/).waitFor();
        if(await toggle.getAttribute('aria-pressed')!=='false')throw Error('Initial setting wrong');
        const minutes=settingsPanel.getByRole('textbox',{name:'Обычная заявка, мин'});
        await minutes.fill('7');
        await toggle.click();
        await settingsPanel.getByRole('button',{name:'Повторить загрузку настроек'}).waitFor();
        if(await toggle.count())throw Error('Failed read exposed stale writable settings');
        if(writes!==1)throw Error('Settings write repeated unexpectedly');
        mode='valid';
        await settingsPanel.getByRole('button',{name:'Повторить загрузку настроек'}).click();
        await toggle.waitFor();
        if(await toggle.getAttribute('aria-pressed')!=='true'||!await toggle.isDisabled())throw Error('Lost ACK must show readback and block a new change');
        const allow=settingsPanel.getByRole('button',{name:'Разрешить новое изменение'});
        page.once('dialog',dialog=>dialog.accept());await allow.click();
        if(!await toggle.isEnabled()||await minutes.inputValue()!=='7'||writes!==1)throw Error('Readback lost draft or repeated write');
        await page.unroute(configPath);await page.unroute(writePath);await page.unroute(livePath);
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
        if(await ownerProfile.getAttribute('href')!=='#/admin/user/'+clientId)throw Error('Vehicle owner must link directly to the authorized profile');
        await modal.getByRole('button',{name:/Вернуться к обращению/}).click();
        await modal.getByRole('button',{name:/СТО · запись №304/}).click();
        await modal.getByRole('heading',{name:'Запись СТО №304'}).waitFor();
        if(await modal.locator('a[href="#/booking/'+booking.id+'"]').count()!==1)
          throw Error('Booking link is not navigable');
        await modal.getByRole('button',{name:/Вернуться к обращению/}).click();
        await modal.getByRole('button',{name:'Ход работ'}).click();
        await modal.getByRole('button',{name:'Заказ №301 ↗'}).click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await modal.getByRole('button',{name:/Вернуться к обращению/}).click();
        await modal.getByRole('button',{name:'Чат'}).click();
        await modal.getByText('Проверка связи').waitFor();
        await modal.getByRole('button',{name:'Заказ №301 ↗'}).click();
        await modal.getByRole('heading',{name:'Рабочая заявка №301'}).waitFor();
        await modal.getByRole('button',{name:'Закрыть окно'}).click();
        await checkLayout('case links and drilldowns');
        await page.getByRole('button',{name:'Открыть М-000011'}).click();
        await modal.getByRole('button',{name:/Автомобиль ·/}).click();
        await modal.getByRole('link',{name:/Владелец · открыть профиль/}).click();
        await page.waitForURL(url=>url.hash==='#/admin/user/'+clientId);
        await modal.waitFor({state:'hidden'});
        await page.goto(BASE+'/#/admin/section/cases');
        await page.locator('.admin-stage-head h2').getByText('Заявки и мультизаявки',{exact:true}).waitFor();
        await modal.waitFor({state:'hidden'});
        await page.getByRole('button',{name:'Открыть М-000011'}).waitFor();
      }
      if(id==='registry'){
        // QA24H-39-01..04: synthetic registry rows, metadata writes intercepted.
        const meResponse=await fetch(BASE+'/api/me',{headers:{authorization:'Bearer '+token}});
        if(!meResponse.ok)throw Error('Missing local admin fixture');
        const me=await meResponse.json();
        if(!me.id)throw Error('Missing admin fixture id');
        const row={id:me.id,name:'Учебный участник',phone:'+79990000001',roles:['admin'],status:'active',tags:[],note:'Исходная заметка',vehicles_count:0,orders_client_count:0,orders_performer_count:0};
        let failPage2=true, writes=0, failWrite=false;
        const endpoint='**/api/admin/registry?*',metadata='**/api/admin/registry/'+row.id+'/metadata';
        await page.route(endpoint,route=>{
          const p=new URL(route.request().url()).searchParams;
          if(p.get('page')==='2'&&failPage2){failPage2=false;return route.fulfill({status:503,json:{error:'Учебный сбой'}});}
          return route.fulfill({json:{page:Number(p.get('page')),pageSize:30,total:31,items:[row]}});
        });
        await page.route(metadata,async route=>{
          writes++;
          if(failWrite)return route.fulfill({status:503,json:{error:'Учебный сбой записи'}});
          row.note=route.request().postDataJSON().note;
          return route.fulfill({json:{ok:true}});
        });
        const registry=page.locator('.tr-registry');
        const searchField=registry.getByRole('searchbox',{name:'Поиск',exact:true});
        await searchField.fill('Учебный участник');
        await registry.getByRole('button',{name:'Найти участников'}).click();
        await registry.getByText('Найдено участников: 31').waitFor();
        await registry.getByRole('button',{name:'Следующая →'}).press('Enter');
        const retry=registry.getByRole('button',{name:'Повторить загрузку реестра'});
        await retry.waitFor();
        if(!await registry.getByRole('button',{name:'← Предыдущая'}).isEnabled())throw Error('Page 2 error lost previous page');
        await retry.press('Enter');
        await registry.getByText('Страница 2 из 2').waitFor();
        await page.waitForFunction(()=>document.activeElement?.textContent?.trim()==='Найдено участников: 31');
        const edit=registry.getByRole('button',{name:/Регион, теги и заметки:/});
        const note=registry.getByRole('textbox',{name:'Внутренняя заметка'});
        const card=registry.getByRole('link',{name:'Полная карточка и история'});
        await edit.click();await note.fill('Несохранённая заметка');
        page.once('dialog',d=>d.dismiss());
        await card.click();
        if(await note.inputValue()!=='Несохранённая заметка'||writes!==0)throw Error('Rejected navigation lost draft');
        page.once('dialog',d=>d.accept());
        await card.click();
        await page.waitForURL('**/#/admin/user/'+row.id);
        await page.goBack();
        await page.waitForURL('**/#/admin/section/registry');
        await registry.getByText('Страница 2 из 2').waitFor();
        if(await searchField.inputValue()!=='Учебный участник')throw Error('Return lost applied search');
        await page.waitForFunction(id=>document.activeElement?.id==='registry-card-'+id,row.id);
        await edit.click();await note.fill('Сохранено A');
        await registry.getByRole('button',{name:'Сохранить карточку'}).click();
        await registry.getByText('Внутренние данные сохранены.',{exact:true}).waitFor();
        await edit.click();await note.fill('Черновик B');
        failWrite=true;
        await registry.getByRole('button',{name:'Сохранить карточку'}).click();
        await registry.getByRole('alert').waitFor();
        if(await registry.getByText('Внутренние данные сохранены.',{exact:true}).count()||await note.inputValue()!=='Черновик B'||writes!==2)
          throw Error('New failed write incorrectly retained previous receipt or lost draft');
        page.once('dialog',d=>d.accept());
        await registry.getByRole('button',{name:'Отмена',exact:true}).click();
        await page.unroute(endpoint);await page.unroute(metadata);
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
    // QA24H-04-18/19: intercepted fee mutations, never real pricing changes.
    const feeMe=await fetch(BASE+'/api/me',{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
    const feePath='/api/admin/users/'+feeMe.id;
    const fixture=await fetch(BASE+feePath,{headers:{authorization:'Bearer '+token}}).then(r=>r.json());
    if(fixture.user?.id!==feeMe.id||!fixture.pricing||!Array.isArray(fixture.audit))throw Error('Missing local user fee fixture');
    let pct=5,readFails=false,loseAck=true;
    const posted=[];
    await page.route('**'+feePath,route=>readFails?
      route.fulfill({status:503,json:{error:'Учебный отказ чтения сбора'}}):
      route.fulfill({status:200,json:{...fixture,pricing:{...fixture.pricing,feePctOverride:pct}}}));
    await page.route('**'+feePath+'/fee',route=>{
      if(route.request().method()!=='POST')throw Error('Unexpected fee mutation method');
      const body=route.request().postDataJSON();posted.push(body);pct=body.pct;
      if(loseAck){readFails=true;return route.fulfill({status:503,json:{error:'Учебная потеря ответа'}});}
      return route.fulfill({status:200,json:{ok:true,feePct:pct}});
    });
    await page.goto(BASE+'/#/admin/user/'+feeMe.id);
    const input=page.getByRole('textbox',{name:'Персональный сбор, %'});
    const reason=page.getByPlaceholder('Причина: свой клиент, компания с парком…');
    const saveFee=page.getByRole('button',{name:'Сохранить сбор',exact:true});
    await input.waitFor();await reason.fill('Учебная проверка');
    for(const invalid of ['-5','abc5','5abc','','3.255','31']){
      await input.fill(invalid);
      if(await input.inputValue()!==invalid||!await saveFee.isDisabled())throw Error('Invalid fee transformed or accepted: '+invalid);
    }
    await input.fill('3,25');
    if(!await saveFee.isEnabled())throw Error('Valid comma decimal was rejected');
    page.once('dialog',d=>d.accept());await saveFee.click();
    await page.getByRole('button',{name:'Перечитать текущий сбор'}).waitFor();
    if(posted.length!==1||posted[0].pct!==3.25||!await saveFee.isDisabled())throw Error('Lost fee ACK did not block repeat');
    await page.getByRole('button',{name:'Журнал',exact:true}).click();
    await page.getByRole('button',{name:'Профиль и цена',exact:true}).click();
    if(!await saveFee.isDisabled())throw Error('Tab change released uncertain fee guard');
    readFails=false;
    await page.getByRole('button',{name:'Перечитать текущий сбор'}).click();
    const release=page.getByRole('button',{name:'Разрешить новое изменение сбора'});
    await release.waitFor();
    await page.getByText('Текущий сбор: 3.25%',{exact:true}).waitFor();
    if(posted.length!==1||!await saveFee.isDisabled())throw Error('Readback reissued mutation or released guard');
    page.once('dialog',d=>d.accept());await release.click();
    await input.fill('');await reason.fill('Учебный возврат общего сбора');
    if(!await saveFee.isDisabled())throw Error('Blank field silently resets fee');
    await page.getByRole('checkbox',{name:/Вернуть общий сбор/}).check();
    loseAck=false;
    page.once('dialog',d=>d.accept());await saveFee.click();
    await release.waitFor();
    await page.getByText('Текущий сбор: Общий сбор площадки',{exact:true}).waitFor();
    if(posted.length!==2||posted[1].pct!==null)throw Error('Explicit reset did not send null exactly once');
    await page.unroute('**'+feePath);await page.unroute('**'+feePath+'/fee');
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

// Cover the separate result search and keyboard visibility of document actions.
await import("./admin-global-search-20261213.mjs");
