// #113: customer has to declare region and tariff zone separately.
// Run after e2e/flow.mjs on disposable CI database. No external geocoder/SMS/bank.
import assert from 'node:assert/strict';
import {mkdir} from 'node:fs/promises';
import {chromium} from 'playwright';

const BASE=process.env.BASE_URL??'http://localhost:8080';
const OUT=process.argv[2]??'e2e/shots';
await mkdir(OUT,{recursive:true});
const login=await fetch(BASE+'/api/auth/login',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({phone:'+79991112233',password:'TrakSOS-Test-2026!'}),
});
assert.equal(login.status,200,'use existing verified disposable E2E client');
const {token}=await login.json();
assert.ok(token);

const browser=await chromium.launch();
try{
  for(const [w,h,name] of [[390,844,'mobile'],[1440,900,'desktop']]){
    const ctx=await browser.newContext({viewport:{width:w,height:h},locale:'ru-RU'});
    try{
      await ctx.addInitScript(t=>localStorage.setItem('traksos.token',t),token);
      const page=await ctx.newPage();
      await ctx.addInitScript(() => {
        window.__gpsCalls = 0;
        navigator.geolocation.getCurrentPosition = (ok, fail) => {
          window.__gpsCalls++;
          if (window.__gpsDenied) fail({code:1,message:'denied'});
          else ok({coords:{latitude:55.75,longitude:37.62,accuracy:25}});
        };
      });
      await page.goto(BASE+'/#/sos');
      await page.getByRole('button',{name:'Определить GPS устройства'}).waitFor();
      assert.equal(await page.evaluate(()=>window.__gpsCalls),0,'SOS must not request GPS on mount');
      await page.evaluate(()=>{window.__gpsDenied=true;});
      await page.getByRole('button',{name:'Определить GPS устройства'}).click();
      await page.getByText('GPS недоступен. Укажите адрес машины вручную.').waitFor();
      await page.evaluate(()=>{window.__gpsDenied=false;});
      await page.getByRole('button',{name:'Определить GPS устройства'}).click();
      await page.getByText(/Это не адрес машины и не тарифная зона/).waitFor();
      assert.equal(await page.evaluate(()=>window.__gpsCalls),2);
      await page.getByRole('button',{name:'Изменить',exact:true}).click();
      await page.getByRole('textbox',{name:'Адрес машины'}).fill('Тосно, учебная стоянка');
      await page.getByRole('button',{name:'OK',exact:true}).click();
      await page.getByText('Тосно, учебная стоянка',{exact:true}).waitFor();
      await page.getByRole('button',{name:/Выездной мастер/}).click();
      await page.getByRole('link',{name:/Электрик/}).click();
      await page.getByText('Регион местонахождения машины').waitFor();
      assert.equal(await page.locator('#f-where input.field').first().inputValue(),'Тосно, учебная стоянка');
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('traksos.prefill')),null,'address is one-use');
      assert.equal(await page.evaluate(()=>window.__gpsCalls),2,'no automatic GPS transfer to truck');
      await page.evaluate(()=>sessionStorage.setItem('traksos.prefill',JSON.stringify({version:1,userId:'foreign-fixture',address:'FOREIGN TRUCK'})));
      await page.goto(BASE+'/#/new/electric');
      await page.reload();
      await page.getByText('Регион местонахождения машины').waitFor();
      assert.equal(await page.locator('#f-where input.field').first().inputValue(),'','foreign account prefill rejected');
      await page.evaluate(()=>sessionStorage.setItem('traksos.prefill',JSON.stringify({address:'LEGACY UNOWNED'})));
      await page.reload();
      await page.getByText('Регион местонахождения машины').waitFor();
      assert.equal(await page.locator('#f-where input.field').first().inputValue(),'','legacy unowned prefill rejected');
      await page.getByText('Регион местонахождения машины').waitFor();
      assert.equal(await page.locator('#f-agree').count(),0,
        'no default Petersburg price before region confirmation');
      assert.equal(await page.getByRole('button',{name:'Использовать мою GPS-точку'}).count(),1,
        'location must be opt-in, not silently guessed');

      await page.getByRole('button',{name:'Другой регион',exact:true}).click();
      await page.getByText(/Тарифы выезда для других регионов пока не подтверждены/).waitFor();
      assert.equal(await page.locator('#f-agree').count(),0);
      assert.equal(await page.getByRole('button',{name:'Вызвать мастера'}).count(),0,
        'outside tariff coverage must not allow initiating billable dispatch');
      await page.screenshot({path:OUT+'/sos-other-region-'+name+'.png'});

      await page.getByRole('button',{name:'Санкт-Петербург',exact:true}).click();
      await page.locator('#f-where input.field').first().fill('Санкт-Петербург, Лиговский проспект 10');
      assert.equal(await page.locator('#f-where .step-n.done').count(),0,
        'a typed address without a tariff zone is not a completed stage');
      assert.match(await page.locator('.callbar').innerText(),/тарифная зона/);
      assert.equal(await page.locator('#f-agree').count(),0,
        'region change must not automatically assign an SPb price zone');
      const retryBodies=[];
      const retryPattern='**/api/pricing/estimate';
      const firstFailedEstimate=async route=>{
        retryBodies.push(route.request().postDataJSON());
        if(retryBodies.length===1)return route.fulfill({status:503,json:{error:'Учебный сбой сметы'}});
        return route.continue();
      };
      await page.route(retryPattern,firstFailedEstimate);
      try {
        await page.getByRole('button',{name:/Санкт-Петербург, в пределах КАД/}).click();
        const retryEstimate=page.getByRole('button',{name:'Повторить проверку сметы',exact:true});
        await retryEstimate.waitFor();
        assert.equal(await page.locator('#f-agree').count(),0);
        assert.equal(await page.locator('#f-where .step-n.done').count(),0);
        await retryEstimate.click();
        await page.getByText(/Тариф предварительный/).waitFor({timeout:15000});
        assert.equal(retryBodies.length,2);
        assert.deepEqual(retryBodies[1],retryBodies[0]);
        assert.equal(await retryEstimate.count(),0);
        console.log('PASS identical estimate retry after transient error',name);
      }finally{await page.unroute(retryPattern,firstFailedEstimate);}
      assert.equal(await page.locator('#f-agree').count(),1);
      await page.locator('#f-where .step-n.done').waitFor();
      const consent=page.locator('#f-agree input[type=checkbox]');
      await consent.check();
      assert.equal(await consent.isChecked(),true);
      await page.screenshot({path:OUT+'/sos-spb-provisional-'+name+'.png'});

      // Hold the new request so the pending state cannot be masked by a fast server.
      let releaseEstimate;
      const estimateGate=new Promise(resolve=>{releaseEstimate=resolve;});
      const estimatePattern='**/api/pricing/estimate';
      const holdEstimate=async route=>{await estimateGate;await route.continue();};
      await page.route(estimatePattern,holdEstimate);
      try{
        await page.locator('#f-where input.field').first().fill('Москва, улица Тверская');
        await page.locator('#f-agree').waitFor({state:'detached'});
        assert.equal(await page.locator('#f-where .step-n.done').count(),0,
          'address stage must reopen while a new estimate is pending');
        assert.match(await page.locator('.callbar').innerText(),/проверенная предварительная смета/);
      }finally{releaseEstimate();}
      await page.getByText(/Адрес находится за пределами действующих тарифных зон/).waitFor({timeout:15000});
      assert.equal(await page.locator('#f-agree').count(),0,
        'spoofed Moscow address cannot inherit cached Petersburg price');
      await page.unroute(estimatePattern,holdEstimate);
      assert.equal(await page.locator('#f-where .step-n.done').count(),0);

      await page.getByRole('button',{name:'Ленинградская область',exact:true}).click();
      assert.equal(await page.locator('#f-agree').count(),0);
      await page.getByRole('button',{name:/Тосно/}).click();
      await page.locator('#f-where input.field').first().fill('Тосно, Ленинградская область, улица Ленина 2');
      await page.getByText(/Тариф предварительный/).waitFor({timeout:15000});
      await page.locator('#f-where .step-n.done').waitFor();
      assert.equal(await page.locator('#f-agree input[type=checkbox]').isChecked(),false,
        'a new verified estimate requires explicit new price consent');
      await page.screenshot({path:OUT+'/sos-lo-provisional-'+name+'.png'});
      await page.getByRole('button',{name:'Другой регион',exact:true}).click();
      assert.equal(await page.locator('#f-agree').count(),0);

      // Simulate an unavailable bank only in this browser; never modify server settings.
      await page.route('**/api/pricing',async route=>{
        const response=await route.fetch();
        const pricing=await response.json();
        await route.fulfill({response,json:{...pricing,payments:{online:false,invoice:false,cash:false}}});
      });
      await page.reload();
      const payment=page.locator('#f-pay');
      await payment.getByText(/Новые платные заявки временно недоступны/).waitFor();
      assert.equal(await payment.locator('.step-n.done').count(),0,'unavailable payment cannot be ready');
      assert.equal(await payment.getByRole('button',{name:'СБП / карта'}).isDisabled(),true);
      assert.equal(await payment.getByText(/Выезд оплачивается сейчас/).count(),0,'no misleading payment promise');
      assert.match(await page.locator('.callbar').innerText(),/безналичный способ оплаты/);
      if(name==='mobile'){
        // A first visit must permit both actions without requiring dismissal
        // of a notice about necessary cookies before the customer can request help.
        const notice=page.locator('.site-footer > .banner').filter({hasText:'Используем только необходимые cookie'});
        const orderAction=page.locator('.callbar-in button');
        await notice.waitFor({state:'visible'});
        for(const [width,height] of [[320,568],[390,844],[640,320]]){
          await page.setViewportSize({width,height});
          assert.equal(await notice.evaluate(el=>getComputedStyle(el).position),'static',
            'notice must be inline on an order form');
          await orderAction.click({trial:true,timeout:5000});
          await notice.getByRole('button',{name:'Понятно',exact:true}).evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
          await notice.getByRole('button',{name:'Понятно',exact:true}).click({trial:true,timeout:5000});
          assert.equal(await notice.count(),1,'trial action must leave notice visible');
        }
        await notice.getByRole('button',{name:'Понятно',exact:true}).click();
        await notice.waitFor({state:'detached'});
        await page.setViewportSize({width:640,height:320});
        const bar=page.locator('.callbar-in');
        assert.equal(await bar.evaluate(el=>getComputedStyle(el).position),'static','short screen must not cover order form with fixed call bar');
        await bar.locator('button').evaluate(el=>el.scrollIntoView({block:'center',behavior:'instant'}));
        const geo=await bar.locator('button').evaluate(el=>{const r=el.getBoundingClientRect();const hit=document.elementFromPoint(r.left+r.width/2,r.top+r.height/2);return {height:r.height,hit:hit===el||el.contains(hit),blocker:hit?{tag:hit.tagName,classes:String(hit.className),text:hit.textContent?.trim().slice(0,100)}:null,rect:{x:r.x,y:r.y,w:r.width,h:r.height},viewport:{w:innerWidth,h:innerHeight}};});
        assert.ok(geo.height>=44&&geo.hit,'landscape order CTA not accessible '+JSON.stringify(geo));
        await page.setViewportSize({width:320,height:640});
        const size=await page.evaluate(()=>({w:document.documentElement.clientWidth,s:document.documentElement.scrollWidth}));
        assert.ok(size.s<=size.w+3,'narrow order form overflows '+JSON.stringify(size));
        assert.equal(await bar.evaluate(el=>getComputedStyle(el).position),'fixed','normal portrait must retain approved call bar');
        await page.setViewportSize({width:w,height:h});
      }
    }finally{await ctx.close()}
  }
  console.log('PASS: no SPb default; distinct region/zone; manual quote outside coverage; no stale price on change; location and payment stage consistency; renewed consent.');
}finally{await browser.close()}
