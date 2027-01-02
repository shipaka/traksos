// Synthetic service snapshots derived from real disposable CI accounts.
// All order writes below are intercepted; no real service or payment is changed.
import assert from 'node:assert/strict';

export async function verifyTowOrderCopy({ browser, BASE, auth, workerAuth, workerOrder, clientOrder }) {
  for (const [width,height] of [[320,568],[390,844],[1440,900]]) {
    const ctx = await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    try {
      await ctx.addInitScript(token => {
        localStorage.setItem('traksos.token',token);
        localStorage.setItem('traksos.mode','performer');
        // Model an already-consented session using Footer's actual storage key.
        localStorage.setItem('traksos.cookie','1');
      },workerAuth.token);
      const page = await ctx.newPage();
      const id = workerOrder.id;
      const snapshot = {...workerOrder,service:'tow',status:'arrived',you:'performer',
        unilateralClosure:null,consultFrom:null,result:null,resultNote:null,bill:null,
        arrivedAt:new Date().toISOString(),waitMinutes:0,waitStartedAt:null,
        partsRecommendationsAvailable:false,roadConnectivitySharingAvailable:false};
      const requests=[];
      await page.route('**/api/orders/'+id, route => route.fulfill({json:snapshot}));
      await page.route('**/api/orders/'+id+'/**', async route => {
        if(route.request().method()==='GET') return route.continue();
        const path=new URL(route.request().url()).pathname;
        const body=route.request().postDataJSON();
        requests.push({path,body});
        if(path.endsWith('/step')) snapshot.status='working';
        else if(path.endsWith('/amount')) {
          snapshot.status='awaiting_confirmation';
          snapshot.result=body.result;
          snapshot.resultNote=body.note;
        } else return route.abort();
        return route.fulfill({json:{ok:true}});
      });
      const open=async()=>{await page.goto(BASE+'/#/order/'+id);};
      const button=name=>page.getByRole('button',{name,exact:true});
      await open();
      await button('Начать эвакуацию').waitFor();
      assert.equal(await page.locator('.site-footer > .banner').filter({hasText:'Используем только необходимые cookie'}).count(),0,'consented performer session');
      assert.equal(await button('Начать работу').count(),0);
      await button('Начать эвакуацию').click();
      await page.getByText('Завершить эвакуацию',{exact:true}).waitFor();
      assert.deepEqual(requests,[{path:'/api/orders/'+id+'/step',body:{action:'start_work'}}]);
      await page.getByText('Дополнительные расходы',{exact:true}).waitFor();
      assert.equal(await page.getByText('Расходники и запчасти',{exact:true}).count(),0);
      assert.equal(await button('Машина доставлена').getAttribute('aria-pressed'),'true');
      await button('Эвакуация не завершена — причина известна').click();
      const note='Не удалось погрузить машину';
      await page.getByPlaceholder('Куда доставили машину или почему не удалось').fill(note);
      await button('Отправить клиенту').click();
      await button('Исправить сумму').waitFor();
      assert.deepEqual(requests[1],{path:'/api/orders/'+id+'/amount',body:{extras:[],result:'cause_found',note}});
      // The same shared screen still uses repair wording for a master.
      Object.assign(snapshot,{service:workerOrder.service,status:'arrived',result:null,resultNote:null});
      await page.reload();
      await button('Начать работу').waitFor();
      assert.equal(await button('Начать эвакуацию').count(),0);
    } finally {await ctx.close();}
    const clientCtx=await browser.newContext({viewport:{width,height},locale:'ru-RU'});
    try {
      await clientCtx.addInitScript(token=>{
        localStorage.setItem('traksos.token',token);
        localStorage.setItem('traksos.cookie','1');
      },auth.token);
      const page=await clientCtx.newPage();
      const snapshot={...clientOrder,service:'tow',status:'working',you:'client',
        unilateralClosure:null,consultFrom:null,result:null,resultNote:null,
        arrivedAt:new Date().toISOString(),partsRecommendationsAvailable:false,
        roadConnectivityAvailable:false,roadConnectivitySharingAvailable:false};
      await page.route('**/api/orders/'+clientOrder.id,route=>route.fulfill({json:snapshot}));
      await page.route('**/api/orders/'+clientOrder.id+'/**',route=>
        route.request().method()==='GET'?route.continue():route.abort());
      await page.goto(BASE+'/#/order/'+clientOrder.id);
      await page.getByText('Эвакуация выполняется',{exact:true}).waitFor();
      assert.equal(await page.getByText(/Гарантия на работу —/).count(),0);
      assert.equal(await page.getByText('Мастер на месте · время идёт',{exact:true}).count(),0);
      Object.assign(snapshot,{status:'awaiting_confirmation',result:'solved',resultNote:null});
      await page.reload();
      await page.getByText('Машина доставлена',{exact:true}).waitFor();
      assert.equal(await page.locator('.site-footer > .banner').filter({hasText:'Используем только необходимые cookie'}).count(),0,'consented client session');
      await page.getByRole('button',{name:'Не согласен',exact:true}).click();
      await page.getByRole('button',{name:/^Эвакуация не выполнена/}).click();
      await page.getByPlaceholder('Почему эвакуация не выполнена или куда доставили машину').waitFor();
      Object.assign(snapshot,{service:'electric',status:'working',result:null,resultNote:null,partMode:'wait',
        waitStartedAt:new Date(Date.now()-5000).toISOString(),waitMinutes:0,waitRate:null,
        estimate:{...snapshot.estimate,hour:600000}});
      await page.reload();
      await page.locator('.card.flat').getByText('Ожидание запчасти · работа на паузе',{exact:true}).waitFor();
      await page.getByRole('region',{name:'Этапы выполнения заявки',exact:true}).getByRole('heading',{name:'Ожидание запчасти · работа на паузе',exact:true}).waitFor();
      assert.equal(await page.getByText('Мастер на месте · время идёт',{exact:true}).count(),0);
      await page.getByText(/Ставка ожидания не задана; в текущей предварительной разбивке/).waitFor();
      await page.getByText(/Минуты округляются до ближайшей целой/).waitFor();
    } finally {await clientCtx.close();}
  }
  console.log('PASS: towing and repair wording, unchanged step/amount payload, client disagreement on 320/390/1440.');
}
