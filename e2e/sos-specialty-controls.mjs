// Run: npm run build && node e2e/sos-specialty-controls.mjs
// Tests the built browser app at localhost using synthetic data, no backend.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, extname } from 'node:path';
import { chromium } from 'playwright';
import { consultFollowupReadback } from './consult-followup-readback.mjs';

const mime = { '.js':'text/javascript', '.css':'text/css', '.svg':'image/svg+xml', '.png':'image/png', '.webp':'image/webp' };
const dist = new URL('../web/dist/', import.meta.url);
const server = createServer(async (req,res)=>{
  const path = new URL(req.url,'http://127.0.0.1').pathname;
  try {
    const file=path==='/'?'index.html':basename(path);
    const body=await readFile(new URL(file,dist));
    res.setHeader('content-type',path==='/'?'text/html':mime[extname(file)]??'application/octet-stream');
    res.end(body);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const base = 'http://127.0.0.1:'+server.address().port;
const prices={nightNow:false,zones:[{id:'spb',name:'СПб · учебная зона',km:0}],payments:{invoice:true},
  tiers:{eco:{callOut:750000},comfort:{callOut:850000},pro:{callOut:950000}},consult:{price:150000}};
const user={id:'synthetic-customer',roles:['client'],name:'Учебный клиент',owner_id:null,phoneVerified:true};

async function verifyDriverOrderLimits(browser,width,height){
  const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block'});
  const writes=[],errors=[],reads=[];
  const driver={...user,id:'synthetic-driver',name:'Учебный водитель',roles:['driver'],owner_id:'synthetic-owner'};
  let rules={owner:'Учебный парк',mode:'limit',perOrder:1000000,perMonth:5000000,monthSpent:1800000,
    allow:{repair:true,tow:true,consult:true,service:true,shop:true}};
  try{
    await context.addInitScript(()=>{localStorage.setItem('traksos.token','synthetic-driver-limits');localStorage.setItem('traksos.cookie','1');localStorage.setItem('traksos.mode','client');});
    const p=await context.newPage();p.on('pageerror',e=>errors.push(String(e)));
    await p.route('**/*',async r=>{
      const req=r.request(),url=new URL(req.url());
      if(url.origin!==base)return r.abort();
      if(!url.pathname.startsWith('/api/'))return r.continue();
      const json=(data,status=200)=>r.fulfill({status,json:data});
      if(url.pathname==='/api/auth/realtime-ticket')return json({},503);
      if(url.pathname==='/api/pricing/estimate'&&req.method()==='POST')return json({callOut:750000,hour:200000,zoneName:'Учебная зона'});
      if(req.method()!=='GET'){writes.push(req.method()+' '+url.pathname);return r.abort();}
      if(url.pathname==='/api/me')return json(driver);
      if(url.pathname==='/api/fleet/rules'){reads.push({...rules});return json(rules);}
      if(url.pathname==='/api/pricing')return json(prices);
      if(url.pathname==='/api/me/mini-trailers')return json({items:[]});
      if(url.pathname==='/api/masters-nearby')return json({scope:'network',items:[],online:0,free:0,match:0});
      return json([]);
    });
    const check=async route=>{
      const n=reads.length;
      await Promise.all([p.waitForResponse(r=>new URL(r.url()).pathname==='/api/fleet/rules'&&r.request().method()==='GET'),p.goto(base+'/#/'+route)]);
      const card=p.locator('.banner.col').filter({hasText:'Вы водитель парка «Учебный парк»'});
      await card.waitFor();assert.ok(reads.length>n);
      await card.getByText('При оформлении выезда учитывается предварительная стоимость выезда, при консультации — её фиксированная стоимость. Лимит не гарантирует итоговую стоимость выезда: расчёт работ подтверждается отдельно.',{exact:true}).waitFor();
      await card.getByText('При SOS предварительное подтверждение по правилам парка не требуется.',{exact:true}).waitFor();
      assert.equal(await card.getByText(/потрачено|Без лимита — заказы идут сразу/).count(),0);
      return card;
    };
    let card=await check('new/electric');
    await card.getByText(/Лимит самостоятельного оформления: 10\s*000 ₽ за заказ и 50\s*000 ₽ в месяц/).waitFor();
    await card.getByText(/В месячном лимите учтено 18\s*000 ₽.*Это не сумма оплат/).waitFor();
    card=await check('new/consult');
    await p.getByRole('heading',{name:'Консультация по телефону',exact:true}).waitFor();
    await p.getByText('Стоимость консультации',{exact:true}).waitFor();
    await card.getByText(/Лимит самостоятельного оформления/).waitFor();
    rules={...rules,mode:'approve'};
    card=await check('new/electric?sos=light');
    await card.getByText('Обычные заявки оформляются после подтверждения владельцем.',{exact:true}).waitFor();
    assert.equal(await card.getByText(/В месячном лимите/).count(),0);
    rules={...rules,mode:'limit',perOrder:null,perMonth:null};
    card=await check('new/electric');
    await card.getByText('Для разрешённых услуг лимит суммы при оформлении не задан.',{exact:true}).waitFor();
    assert.equal(await card.getByText(/В месячном лимите/).count(),0);
    assert.deepEqual(writes,[]);assert.deepEqual(errors,[]);
    console.log('PASS driver order limits are not final price or payments',width+'×'+height);
  }finally{await context.close();}
}

let browser;
try {
  for (const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]) {
    browser = await chromium.launch({
      ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
      ...(process.env.CHROMIUM_ARGS_JSON ? {args:JSON.parse(process.env.CHROMIUM_ARGS_JSON)} : {}),
    });
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',geolocation:{latitude:59.9,longitude:30.3,accuracy:25},permissions:['geolocation']});
    try {
      await context.addInitScript(()=>{
        if(location.protocol!=='http:')return;
        localStorage.setItem('traksos.token','synthetic-specialty-QA');
        localStorage.setItem('traksos.cookie','1');
      });
      const page=await context.newPage();
      const writes=[],estimates=[],nearbyReads=[];
      let knownReads=0;
      const known=[{id:'fixture-hydraulic',name:'Учебный гидравлик',kind:'master',jobs:1,last_service:'hydraulics'},{id:'fixture-unknown',name:'Учебный мастер без направления',kind:'master',jobs:1,last_service:null}];
      let releaseFirstNearby,releaseRetryNearby;
      const firstNearby=new Promise(resolve=>{releaseFirstNearby=resolve;});
      const retryNearby=new Promise(resolve=>{releaseRetryNearby=resolve;});
      let releaseNewEstimate;
      const newEstimate=new Promise(resolve=>{releaseNewEstimate=resolve;});
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url()), request=r.request();
        if(url.origin!==base)return r.abort();
        if(!url.pathname.startsWith('/api/'))return r.continue();
        const json=(data,status=200)=>r.fulfill({status,json:data});
        switch(url.pathname) {
          case '/api/me':return json(user);
          case '/api/my-performers':{
            assert.equal(request.method(),'GET');
            knownReads++;
            return knownReads===1||knownReads===3?json({message:'Учебный сбой списка'},503):json(known);
          }
          case '/api/auth/realtime-ticket':return json({},503);
          case '/api/pricing':return json(prices);
          case '/api/pricing/estimate':{
            const body=request.postDataJSON();
            estimates.push(body);
            if(body.service==='diag')await newEstimate;
            return json({callOut:prices.tiers[body.tier].callOut,hour:200000,zoneName:'Учебная зона'});
          }
          case '/api/me/mini-trailers':return json({items:[]});
          case '/api/masters-nearby':{
            assert.equal(request.method(),'GET');
            nearbyReads.push(url.search);
            if(nearbyReads.length===1){await firstNearby;return json({message:'Учебный сбой'},503);}
            if(nearbyReads.length===2){await retryNearby;return json({scope:'network',items:[{name:'Учебный мастер А',tier:'pro'},{name:'Учебный мастер Б',tier:'eco'}],online:6,free:4,match:2});}
            if(url.searchParams.has('lat')&&url.searchParams.has('lng'))return json({scope:'nearby',radiusKm:50,items:[{name:'Учебный мастер Е',tier:'pro',distanceKm:4.5,etaMin:17},{name:'Учебный мастер Ж',tier:'eco',distanceKm:0,etaMin:null},{name:'Учебный мастер З',tier:'eco',distanceKm:null,etaMin:22}],online:6,free:4,match:3});
            if(url.searchParams.get('brand')==='Scania')return json({scope:'network',items:[{name:'Учебный мастер В',tier:'pro',brandStars:2,verification:'approved',distanceKm:99,etaMin:88},{name:'Учебный мастер Г',tier:'eco',brandStars:3},{name:'Учебный мастер Д',tier:'eco',brandStars:1}],online:6,free:4,match:3});
            return json({scope:'network',items:[],online:0,free:0,match:0});
          }
        }
        if(request.method()!=='GET'){writes.push(url.pathname);return json({},503);}
        return json([]);
      });
      const region=page.getByRole('button',{name:'Санкт-Петербург',exact:true});
      const zone=page.getByRole('button',{name:'СПб · учебная зона',exact:true});
      const task=page.locator('#f-what textarea');
      const address=page.getByRole('textbox',{name:'Адрес машины',exact:true});
      const consent=page.locator('#f-agree input[type=checkbox]');
      const specialty=page.getByRole('group',{name:'Какой мастер нужен'});
      const diagnosis=specialty.getByRole('button',{name:'Диагност',exact:true});
      await page.goto(base+'/#/sos');
      await page.getByRole('button',{name:/Выездной мастер/}).click();
      await page.getByRole('link',{name:/Пневматика и тормоза/}).click();
      const nearby=page.getByRole('region',{name:'Подбор мастеров',exact:true});
      await nearby.getByRole('status').filter({hasText:'Проверяем доступность мастеров'}).waitFor();
      releaseFirstNearby();
      await nearby.getByRole('alert').filter({hasText:'Не удалось проверить доступность мастеров'}).waitFor();
      assert.equal(nearbyReads.length,1);
      assert.equal(await nearby.getByText('свободны',{exact:true}).count(),0);
      await nearby.getByRole('button',{name:'Повторить поиск мастеров'}).press('Enter');
      await nearby.getByRole('status').filter({hasText:'Проверяем доступность мастеров'}).waitFor();
      releaseRetryNearby();
      await nearby.getByText('Исполнители в сети TrakSOS',{exact:true}).waitFor();
      assert.deepEqual(nearbyReads,[nearbyReads[0],nearbyReads[0]]);
      assert.match(await nearby.locator('.grid3').innerText(),/6\s*на линии\s*4\s*свободны\s*2\s*подходят вам/);
      await page.getByRole('combobox',{name:'Марка',exact:true}).selectOption('Scania');
      await nearby.getByText('Scania · ★★ (анкета или значение по умолчанию)',{exact:false}).waitFor();
      await nearby.getByText('Scania · самооценка ★★★',{exact:false}).waitFor();
      await nearby.getByText(/Scania · самооценка ★$/).waitFor();
      assert.equal(await nearby.getByLabel('Проверен TrakSOS').count(),1);
      assert.match(await nearby.innerText(),/Проверен.+статус профиля\. Звёзды по марке не подтверждают опыт\./);
      const brandSort=nearby.getByRole('button',{name:'По оценке: Scania',exact:true});
      await brandSort.click();
      await nearby.getByText('Scania · ★★ (анкета или значение по умолчанию)',{exact:false}).waitFor();
      assert.equal(new URLSearchParams(nearbyReads.at(-1)).get('sort'),'brand');
      console.log('PASS master brand score origin',width+'×'+height);
      assert.equal(await nearby.getByText(/99 км|88 мин/).count(),0,'network does not claim geography');
      await page.getByRole('button',{name:'Использовать мою GPS-точку',exact:true}).click();
      await nearby.getByText('до 50 км по прямой от указанной точки',{exact:true}).waitFor();
      const row=name=>nearby.locator('.between').filter({hasText:name});
      await row('Учебный мастер Е').getByText('4,5 км по прямой · расчётно 17 мин',{exact:true}).waitFor();
      await row('Учебный мастер Ж').getByText('0 км по прямой · время не рассчитано',{exact:true}).waitFor();
      await row('Учебный мастер З').getByText('расстояние уточним',{exact:true}).waitFor();
      await nearby.getByText('Время рассчитано приблизительно, без дорожного маршрута и пробок; прибытие не подтверждено.',{exact:true}).waitFor();
      assert.equal(await nearby.getByText(/~null|22 мин/).count(),0);
      assert.equal(new URLSearchParams(nearbyReads.at(-1)).get('lat'),'59.9');
      await page.getByRole('button',{name:'Использовать только адрес',exact:true}).click();
      await nearby.getByText('Исполнители в сети TrakSOS',{exact:true}).waitFor();
      assert.equal(await nearby.getByText(/км по прямой|расчётно \d+ мин|прибытие не подтверждено|99 км|88 мин/).count(),0);
      assert.equal(new URLSearchParams(nearbyReads.at(-1)).has('lat'),false);
      assert.deepEqual(writes,[]);
      console.log('PASS customer nearby straight-line and estimated time',width+'×'+height);
      await page.getByRole('combobox',{name:'Марка',exact:true}).selectOption('');
      assert.deepEqual(writes,[]);
      await task.fill('Прицеп не растормаживается, иногда гаснет панель');
      await address.fill('Санкт-Петербург, учебная стоянка');
      await region.click();
      await zone.click();
      await consent.check();
      await diagnosis.focus();
      await page.keyboard.press('Enter');
      await page.waitForURL(/#\/new\/diag\?sos=air$/);
      await page.getByText('Специалист изменён: Диагност.',{exact:false}).waitFor();
      assert.equal(await diagnosis.getAttribute('aria-pressed'),'true');
      assert.equal(await task.inputValue(),'Прицеп не растормаживается, иногда гаснет панель');
      assert.equal(await address.inputValue(),'Санкт-Петербург, учебная стоянка');
      assert.equal(await consent.count(),0,'old quote must not be visible during recalculation');
      releaseNewEstimate();
      await consent.waitFor();
      assert.equal(await consent.isChecked(),false,'old monetary consent never carries forward');
      const diag=estimates.filter(e=>e.service==='diag');
      assert.deepEqual(diag.map(e=>[e.regionId,e.zoneId,e.tier,e.address]),
        [['spb','spb','pro','Санкт-Петербург, учебная стоянка']]);
      await page.goBack();
      await specialty.getByRole('button',{name:'Воздушник',exact:true}).waitFor();
      await page.waitForURL(/#\/new\/air\?sos=air$/);
      assert.equal(await task.inputValue(),'Прицеп не растормаживается, иногда гаснет панель');
      await page.goto(base+'/#/new/air');
      await task.fill('Черновик обычной заявки');
      await specialty.getByRole('button',{name:'Электрик',exact:true}).click();
      await page.getByText('Специалист изменён: Электрик.',{exact:false}).waitFor();
      assert.equal(await task.inputValue(),'Черновик обычной заявки');
      await page.goto(base+'/#/new/tow?sos=accident');
      await page.getByRole('heading',{name:'Не на ходу, ДТП',exact:true}).waitFor();
      assert.equal(await specialty.count(),0);
      assert.notEqual(await task.inputValue(),'Черновик обычной заявки');
      assert.deepEqual(writes,[],'switching category never creates an order or payment');
      // The repeat entry must retain the actual last specialty and confirm a fresh read/quote.
      await page.goto(base+'/#/orders');
      await page.getByRole('tab',{name:'Мои мастера',exact:true}).click();
      await page.waitForURL(/#\/orders\/masters$/);
      await page.getByRole('heading',{name:'Знакомые исполнители',exact:true}).waitFor();
      await page.getByRole('button',{name:'Повторить загрузку мастеров',exact:true}).click();
      const invite=page.getByRole('button',{name:'Пригласить снова · Гидравлик',exact:true});
      await invite.waitFor();
      assert.equal(knownReads,2);
      const unknown=page.locator('.card').filter({has:page.getByText('Учебный мастер без направления',{exact:true})});
      await unknown.getByText('Выбрать услугу для повторного вызова',{exact:true}).click();
      assert.equal(await unknown.getByRole('link',{name:'Гидравлик',exact:true}).getAttribute('href'),'#/new/hydraulics?preferred=fixture-unknown');
      await invite.click();
      await page.waitForURL(/#\/new\/hydraulics\?preferred=fixture-hydraulic$/);
      await page.getByRole('heading',{name:'Гидравлик',exact:true}).waitFor();
      await page.getByText('Не удалось проверить историю сотрудничества. Вызов с предпочтением пока недоступен.',{exact:true}).waitFor();
      assert.equal(knownReads,3);
      assert.equal(await page.getByText(/Первым пригласим Учебный гидравлик/).count(),0);
      await page.getByRole('button',{name:'Повторить проверку мастера',exact:true}).click();
      await page.getByText('Первым пригласим Учебный гидравлик. Если он занят, не подходит или откажется — общий поиск продолжится автоматически.',{exact:true}).waitFor();
      assert.equal(knownReads,4);
      await page.getByRole('combobox',{name:'Марка',exact:true}).selectOption('Scania');
      await task.fill('Учебная заявка на гидравлику');
      await address.fill('Санкт-Петербург, учебная стоянка');
      await region.click();
      await zone.click();
      await consent.waitFor();
      assert.equal(await consent.isChecked(),false,'repeat invitation never accepts a new quote automatically');
      assert.ok(estimates.some(e=>e.service==='hydraulics'&&e.regionId==='spb'&&e.zoneId==='spb'),'fresh hydraulics estimate');
      assert.deepEqual(writes,[],'repeat selection and retry never create an order or payment');
      console.log('PASS known hydraulics repeat',width+'×'+height);
      if([320,390,1440].includes(width)){
        await consultFollowupReadback({browser,base,user,prices,width,height});
        await verifyDriverOrderLimits(browser,width,height);
      }
      console.log('PASS',width+'×'+height);
    } finally { await context.close(); await browser.close(); browser=undefined; }
  }
} finally { await browser?.close(); server.close(); }
