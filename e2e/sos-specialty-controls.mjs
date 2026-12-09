// Run: npm run build && node e2e/sos-specialty-controls.mjs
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
        localStorage.setItem('traksos.token','synthetic-specialty-QA');
        localStorage.setItem('traksos.cookie','1');
      });
      const page=await context.newPage();
      const writes=[],estimates=[];
      let releaseNewEstimate;
      const newEstimate=new Promise(resolve=>{releaseNewEstimate=resolve;});
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url()), request=r.request();
        if(url.origin!==base)return r.abort();
        if(!url.pathname.startsWith('/api/'))return r.continue();
        const json=(data,status=200)=>r.fulfill({status,json:data});
        switch(url.pathname) {
          case '/api/me':return json(user);
          case '/api/auth/realtime-ticket':return json({},503);
          case '/api/pricing':return json(prices);
          case '/api/pricing/estimate':{
            const body=request.postDataJSON();
            estimates.push(body);
            if(body.service==='diag')await newEstimate;
            return json({callOut:prices.tiers[body.tier].callOut,hour:200000,zoneName:'Учебная зона'});
          }
          case '/api/me/mini-trailers':return json({items:[]});
          case '/api/masters-nearby':return json({scope:'network',items:[],online:0,free:0,match:0});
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
      console.log('PASS',width+'×'+height);
    } finally { await context.close(); await browser.close(); browser=undefined; }
  }
} finally { await browser?.close(); server.close(); }
