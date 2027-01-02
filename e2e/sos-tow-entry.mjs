// Run: npm run build && node e2e/sos-tow-entry.mjs
// Tests the built browser app at localhost using synthetic data, no backend.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { basename, extname } from 'node:path';
import { chromium } from 'playwright';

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

let browser;
try {
  for (const [width,height] of [[320,568],[568,320],[1440,900]]) {
    browser = await chromium.launch({
      ...(process.env.CHROMIUM_EXECUTABLE ? {executablePath:process.env.CHROMIUM_EXECUTABLE} : {}),
      ...(process.env.CHROMIUM_ARGS_JSON ? {args:JSON.parse(process.env.CHROMIUM_ARGS_JSON)} : {}),
    });
    const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block'});
    try {
      await context.addInitScript(()=>{
        if(location.protocol!=='http:')return;
        localStorage.setItem('traksos.token','synthetic-tow-QA');
        localStorage.setItem('traksos.cookie','1');
      });
      const page=await context.newPage();
      const orders=[],partCalls=[];
      const partId='11111111-2222-4333-8444-000000000022',partAddress='Учебная стоянка, улица Подачи, 7';
      const workingOrder={id:partId,number:721,status:'working',you:'client',service:'electric',createdAt:'2026-12-30T10:00:00Z',address:partAddress,actions:[],events:[],paymentMethod:'cash',money:{callOut:410000,work:0,fee:0,total:410000}};
      let partFailed=true;
      let pricesAvailable=true;
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url()), request=r.request();
        if(url.origin!==base)return r.abort();
        if(!url.pathname.startsWith('/api/'))return r.continue();
        const json=(data,status=200)=>r.fulfill({status,json:data});
        if(url.pathname==='/api/orders/'+partId&&request.method()==='GET')return json(workingOrder);
        if(url.pathname==='/api/orders/'+partId+'/part'&&request.method()==='POST'){
          partCalls.push(request.postDataJSON());
          return partFailed?json({message:'Учебный план не сохранён'},503):json({...workingOrder,partMode:'tow'});
        }
        switch(url.pathname) {
          case '/api/me':return json(user);
          case '/api/auth/realtime-ticket':return json({},503);
          case '/api/pricing':return pricesAvailable?json(prices):json({message:'Учебный сбой тарифа'},503);
          case '/api/pricing/estimate':
            return json({callOut:750000,hour:null,zoneName:'Учебная зона'});
          case '/api/me/mini-trailers':return json({items:[]});
          case '/api/masters-nearby':return json({scope:'network',items:[],online:0,free:0,match:0});
          case '/api/orders':
            if(request.method()==='POST'){orders.push(request.postDataJSON());return json({message:'Учебный вызов не отправлен'},409);}
        }
        if(request.method()!=='GET')return json({},503);
        return json([]);
      });

      const choose=page.getByRole('region',{name:'Направление помощи'});
      const change=page.getByRole('button',{name:'Изменить направление помощи'});
      await page.goto(base+'/#/sos');
      for(const [name,heading] of [[/^Выездной мастер/,'Выездной мастер'],[/^Грузовая СТО/,'Грузовая СТО'],[/^Эвакуатор/,'Эвакуатор']]){
        const trigger=choose.getByRole('button',{name});
        await trigger.focus();
        await page.keyboard.press('Enter');
        const selected=page.getByRole('heading',{name:heading,exact:true});
        await selected.waitFor();
        await page.waitForFunction(()=>document.activeElement?.matches('.client-sos-selected h2'));
        await page.keyboard.press('Tab');
        assert.equal(await change.evaluate(el=>el===document.activeElement),true,'next Tab reaches change direction');
        await page.keyboard.press('Enter');
        await trigger.waitFor();
        await page.waitForFunction(()=>document.activeElement?.matches('.client-sos-choice'));
        assert.equal(await trigger.evaluate(el=>el===document.activeElement),true,'change returns focus to original choice');
      }

      await choose.getByRole('button',{name:/^Эвакуатор/}).click();
      await page.getByRole('link',{name:/Оформить вызов эвакуатора/}).click();
      await page.waitForURL(/#\/new\/tow\?urgent=1$/);
      await page.getByRole('heading',{name:'Эвакуатор',exact:true}).waitFor();
      await page.getByText('Эвакуатор · срочный вызов',{exact:true}).waitFor();
      const task=page.locator('#f-what textarea');
      assert.equal(await task.inputValue(),'','opening the form does not claim an accident');
      assert.deepEqual(orders,[],'opening the form does not dispatch or charge');
      await page.locator('#f-car').getByText('Марка — обязательно, модель и год — по желанию. Это сведения о машине для заявки.',{exact:true}).waitFor();
      await page.locator('#f-tow').getByText('Тип и состояние груза — предварительные сведения. Массу, габариты и возможность перевозки уточните с исполнителем. Совместимость пока не подтверждена.',{exact:true}).waitFor();
      assert.equal(await page.locator('#f-car').getByText(/так подберём мастера/).count(),0);
      const back=page.getByRole('link',{name:'Назад',exact:false}).filter({hasText:'Назад'}).first();
      assert.equal(await back.getAttribute('href'),'#/sos');
      await page.locator('#f-car').getByRole('combobox',{name:'Марка',exact:true}).selectOption('Scania');
      const description='Нужна перевозка с учебной стоянки';
      await task.fill(description);
      await page.getByRole('textbox',{name:'Адрес подачи эвакуатора',exact:true}).fill('Санкт-Петербург, стоянка');
      await page.getByRole('button',{name:'Санкт-Петербург',exact:true}).click();
      await page.getByRole('button',{name:'СПб · учебная зона',exact:true}).click();
      await page.getByRole('textbox',{name:'Адрес назначения',exact:true}).fill('Санкт-Петербург, рембаза');
      await page.locator('#f-agree').getByText(/Если исполнители откликнутся, вы сможете сравнить/).waitFor();
      assert.equal(await page.locator('#f-agree').getByText(/Эвакуаторщики рядом предложат свою/).count(),0);
      assert.deepEqual(orders,[]);
      console.log('PASS tow compatibility remains preliminary',width+'×'+height);
      await page.locator('#f-agree input[type=checkbox]').check();
      const maxText='x'.repeat(1000), overRaw=' '+maxText;
      const waitPost=()=>page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders'&&r.request().method()==='POST'&&r.status()===409);
      const waitReady=()=>page.locator('.callbar button:enabled').waitFor();
      await task.fill(overRaw);
      await page.locator('#f-what').getByText('Сократите описание до 1000 символов (сейчас 1001)',{exact:true}).waitFor();
      await page.getByRole('button',{name:'Вызвать эвакуатор · заполнить 1',exact:true}).click();
      await page.locator('#f-what.missing').waitFor();
      assert.deepEqual(orders,[]);
      assert.equal(await task.inputValue(),overRaw);
      await task.fill(description);
      const submit=page.getByRole('button',{name:'Вызвать эвакуатор',exact:true});
      await submit.click();
      await page.getByText('Учебный вызов не отправлен',{exact:true}).waitFor();
      assert.equal(orders.length,1);
      assert.equal(orders[0].isSos,true);
      assert.equal(orders[0].service,'tow');
      assert.equal(orders[0].description,description);
      assert.equal(Object.hasOwn(orders[0],'problem'),false,'no fabricated accident in request');
      await waitReady();
      await task.fill(maxText);
      await page.locator('#f-what').getByText('✓ Описание заполнено',{exact:true}).waitFor();
      const towBoundary=waitPost();
      await submit.click();
      await towBoundary;
      await waitReady();
      assert.equal(orders.length,2);
      assert.equal(orders[1].description,maxText);
      console.log('PASS ordinary description raw limit, preserved draft and 1000 boundary',width+'×'+height);

      await page.goto(base+'/?case=legacy#/new/tow?sos=accident');
      await page.getByRole('heading',{name:'Не на ходу, ДТП',exact:true}).waitFor();
      assert.equal(await task.inputValue(),'Не на ходу, ДТП','explicit legacy symptom stays selected');
      pricesAvailable=false;
      await page.goto(base+'/?case=offline#/new/tow?urgent=1');
      await page.getByRole('button',{name:'Повторить проверку тарифа'}).waitFor();
      assert.equal(await back.getAttribute('href'),'#/sos');
      await back.click();
      await choose.waitFor();
      assert.equal(orders.length,2,'return and retry do not create an order');

      pricesAvailable=true;
      await page.goto(base+'/?case=consult#/new/consult');
      await page.getByRole('heading',{name:'Консультация по телефону',exact:true}).waitFor();
      await page.locator('#f-car').getByRole('combobox',{name:'Марка',exact:true}).selectOption('Scania');
      await page.locator('#f-agree input[type=checkbox]').check();
      const consultTask=page.locator('#f-what textarea');
      const overTrim=maxText+'y';
      await consultTask.fill(overTrim);
      await page.locator('#f-what').getByText('Сократите описание до 1000 символов (сейчас 1001)',{exact:true}).waitFor();
      await page.getByRole('button',{name:/^Заказать консультацию.* · заполнить 1$/}).click();
      await page.locator('#f-what.missing').waitFor();
      assert.equal(orders.length,2);
      assert.equal(await consultTask.inputValue(),overTrim);
      const ready=page.locator('.callbar button').filter({hasText:/^Заказать консультацию/});
      await consultTask.fill(' '+maxText+' ');
      await page.locator('#f-what').getByText('До 1000 символов; описание необязательно.',{exact:true}).waitFor();
      assert.equal(await consultTask.inputValue(),' '+maxText+' ');
      assert.equal(await ready.evaluate(e=>e.classList.contains('pending')),false);
      const consultBoundary=waitPost();
      await ready.click();
      await consultBoundary;
      await waitReady();
      assert.equal(orders.length,3);
      assert.equal(orders[2].service,'consult');
      assert.equal(orders[2].description,maxText);
      await consultTask.fill('  ');
      assert.equal(await ready.evaluate(e=>e.classList.contains('pending')),false);
      const emptyConsult=waitPost();
      await ready.click();
      await emptyConsult;
      await waitReady();
      assert.equal(orders.length,4);
      assert.equal(orders[3].service,'consult');
      assert.equal(Object.hasOwn(orders[3],'description'),false);
      console.log('PASS consultation optional trimmed limit, preserved draft and 1000 boundary',width+'×'+height);
      await page.goto(base+'/#/order/'+partId);
      await page.getByRole('heading',{name:'№721 · Электрик',exact:true}).waitFor();
      const options=page.locator('details').filter({hasText:'Нужна запчасть, которой нет у мастера?'});
      await options.locator('summary').click();
      const tow=options.getByRole('button',{name:/^Эвакуатор/});
      await tow.getByText('Сохранить план вызова эвакуатора и открыть отдельную заявку с адресом подачи. Вызов оформите отдельно. Эта кнопка не передаёт диагноз в СТО.',{exact:false}).waitFor();
      assert.equal(await options.getByText(/его увидит сервис/).count(),0);
      await options.getByRole('button',{name:/^Мастер ждёт/}).waitFor();
      await options.getByRole('button',{name:/^Уедет и вернётся/}).waitFor();
      await tow.click();
      await page.getByText('Учебный план не сохранён',{exact:true}).waitFor();
      assert.equal(page.url(),base+'/#/order/'+partId);
      assert.deepEqual(partCalls,[{mode:'tow'}]);assert.equal(orders.length,4);
      partFailed=false;await tow.click();
      await page.waitForURL(base+'/#/new/tow');
      await page.getByRole('textbox',{name:'Адрес подачи эвакуатора',exact:true}).waitFor();
      assert.equal(await page.getByRole('textbox',{name:'Адрес подачи эвакуатора',exact:true}).inputValue(),partAddress);
      assert.deepEqual(partCalls,[{mode:'tow'},{mode:'tow'}]);assert.equal(orders.length,4);
      console.log('PASS part tow plan opens draft only',width+'×'+height);
      console.log('PASS',width+'×'+height);
    } finally { await context.close(); await browser.close(); browser=undefined; }
  }
} finally { await browser?.close(); server.close(); }
