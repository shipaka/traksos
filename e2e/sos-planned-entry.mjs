// Run: npm run build && node e2e/sos-planned-entry.mjs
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
        localStorage.setItem('traksos.token','synthetic-planned-QA');
        localStorage.setItem('traksos.cookie','1');
      });
      const page=await context.newPage();
      const orders=[];
      let pilot=false;
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url()), request=r.request();
        if(url.origin!==base)return r.abort();
        if(!url.pathname.startsWith('/api/'))return r.continue();
        const json=(data,status=200)=>r.fulfill({status,json:data});
        switch(url.pathname) {
          case '/api/me':return json({...user,plannedVisitPilotEnabled:pilot});
          case '/api/auth/realtime-ticket':return json({},503);
          case '/api/pricing':return json(prices);
          case '/api/client/calendar':return json({items:[],truncated:false});
          case '/api/planned-visits/intents':
            if(request.method()==='GET') return json({kind:'planned_intents',page:1,pageSize:30,hasMore:false,items:[]});
            break;
          case '/api/pricing/estimate':
            return json({callOut:750000,hour:null,zoneName:'Учебная зона'});
          case '/api/me/mini-trailers':return json({items:[]});
          case '/api/masters-nearby':return json({scope:'network',items:[],online:0,free:0,match:0});
          case '/api/orders':
            if(request.method()==='POST'){orders.push(request.postDataJSON());return json({message:'Учебный вызов не отправлен'},409);}
        }
        if(request.method()!=='GET'){orders.push({path:url.pathname,method:request.method()});return json({},503);}
        return json([]);
      });


      const choose=page.getByRole('region',{name:'Направление помощи'});
      const plan=page.getByRole('link',{name:/Открыть предварительное планирование/});
      await page.goto(base+'/#/sos');
      await page.getByText('Запись мастера на время пока недоступна.',{exact:true}).waitFor();
      assert.equal(await plan.count(),0);
      // Back from the selected specialist preserves only that choice; no order is submitted.
      const master=choose.getByRole('button',{name:/^Выездной мастер/});
      const specialist=page.getByRole('link',{name:/^Электрик/});
      await master.click();
      await specialist.click();
      await page.waitForURL(/#\/new\/electric\?sos=light$/);
      await page.locator('#f-site').getByText(/Сейчас · срочный вызов/).waitFor();
      await page.goBack();
      const directionTitle=page.getByRole('heading',{name:'Выездной мастер',exact:true});
      await directionTitle.waitFor();
      await page.waitForFunction(()=>document.activeElement?.textContent==='Выездной мастер');
      await specialist.waitFor();
      await page.getByRole('button',{name:'Изменить направление помощи'}).click();
      await master.waitFor();
      await page.waitForFunction(()=>document.activeElement?.textContent?.includes('Выездной мастер'));
      await master.click();
      await specialist.click();
      await page.waitForURL(/#\/new\/electric\?sos=light$/);
      await page.locator('#f-site').getByText(/Сейчас · срочный вызов/).waitFor();
      await page.goto(base+'/#/sos');
      await master.waitFor();
      assert.equal(await directionTitle.count(),0,'fresh SOS must not inherit the previous choice');
      assert.deepEqual(orders,[],'navigating directions never creates an order');
      pilot=true;
      await page.reload();
      await plan.click();
      await page.waitForURL(/#\/orders\/calendar/);
      await page.getByRole('region',{name:'Плановые обращения'}).waitFor();
      assert.deepEqual(orders,[],'opening planning does not create anything');

      await page.goto(base+'/#/new/electric');
      const site=page.locator('#f-site');
      await site.getByRole('button',{name:'Завтра',exact:true}).click();
      await site.getByPlaceholder(/Примерно к/).fill('14:00');
      await page.locator('#f-what textarea').fill('Учебная заявка без автоматической отправки');
      await page.getByRole('button',{name:'Сохранить черновик',exact:true}).click();
      const restore=page.getByRole('button',{name:/Восстановить поля/});
      await restore.waitFor();

      await page.goto(base+'/#/sos');
      await choose.getByRole('button',{name:/^Выездной мастер/}).click();
      await page.getByRole('link',{name:/^Электрик/}).click();
      await page.waitForURL(/#\/new\/electric\?sos=light$/);
      await site.getByText(/Сейчас · срочный вызов/).waitFor();
      assert.equal(await site.getByRole('button',{name:/^(Сегодня|Завтра)$/}).count(),0);
      await restore.click();
      const switchToSos=site.getByRole('button',{name:'Перейти на срочный вызов'});
      await site.getByRole('alert').getByText(/В черновике указано другое время/).waitFor();
      assert.equal(await page.locator('#f-what textarea').inputValue(),'Учебная заявка без автоматической отправки');
      await page.locator('#f-car').getByRole('combobox',{name:'Марка',exact:true}).selectOption('Scania');
      await page.getByRole('textbox',{name:'Адрес машины',exact:true}).fill('Санкт-Петербург, стоянка');
      await page.getByRole('button',{name:'Санкт-Петербург',exact:true}).click();
      await page.getByRole('button',{name:'СПб · учебная зона',exact:true}).click();
      const consent=page.locator('#f-agree input[type=checkbox]');
      await consent.check();
      const call=page.locator('.callbar').getByRole('button',{name:/Вызвать мастера/});
      assert.match(await page.locator('.callbar .note').innerText(),/Осталось: подтвердите переход на срочный вызов$/);
      await call.click();
      assert.deepEqual(orders,[],'restored planned data cannot dispatch even if everything else is ready');
      await switchToSos.click();
      await site.getByText(/Сейчас · срочный вызов/).waitFor();
      assert.deepEqual(orders,[],'converting the draft does not dispatch or charge');
      assert.equal(await consent.isChecked(),false,'urgent mode requires renewed consent');
      await consent.check();
      await call.click();
      await page.getByText('Учебный вызов не отправлен',{exact:true}).waitFor();
      assert.equal(orders.length,1);
      assert.equal(orders[0].isSos,true);
      assert.equal(orders[0].site.when,'now');
      assert.equal(Object.hasOwn(orders[0].site,'time'),false);
      console.log('PASS',width+'×'+height);
    } finally { await context.close(); await browser.close(); browser=undefined; }
  }
} finally { await browser?.close(); server.close(); }

// Keep the planned-price lapse checks in the normal platform browser CI.
await import('./planned-price-live-cutoff-20261212.mjs');
