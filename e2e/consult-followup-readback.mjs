// Runs inside sos-specialty-controls.mjs against the compiled app and a loopback static server.
import assert from 'node:assert/strict';

export async function consultFollowupReadback({browser, base, user, prices, width, height}) {
  const context=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',reducedMotion:'reduce'});
  const id='a3700a9c-10e8-4859-9845-c570b740aa1a';
  const garage=[
    {id:'5e951497-fd35-4ae3-83d6-021468c3b381',brand:'Scania',model:'R450',year:2018},
    {id:'3dc85873-2daa-482e-a42b-8413cf695693',brand:'Volvo',model:'FH',year:2021},
  ];
  const trailer={id:'1078f5a1-2ee1-4d86-b9ce-12c921f19592',brand:'Krone',model:'SD',truck_id:garage[1].id};
  const policy={price:150000,backDiscount:77700,backHours:48};
  const tariff={...prices,consult:policy};
  const source={
    id,number:54321,service:'consult',you:'client',status:'awaiting_confirmation',events:[],actions:['confirm_amount'],
    createdAt:new Date().toISOString(),acceptedAt:new Date().toISOString(),paymentMethod:'online',
    performer:{id:'b1407a73-703b-4881-a70c-663dea727c45',kind:'master',name:'Учебный мастер'},
    vehicleId:garage[1].id,vehicle:garage[1],brand:'Volvo',model:'FH',year:2021,garageTrailerId:trailer.id,
    description:'Нет зарядки на учебной машине',consultHint:{hints:['Проводка'],confidence:'likely'},
    consultBack:policy,consultDiscountAvailable:23500,followUps:[],
    money:{callOut:150000,total:150000,work:0,fee:0},estimate:{callOut:150000,zoneName:'По телефону'},
  };
  let pricing={payments:prices.payments,consult:{}},order=source,reads=0;
  const hold={id:'97ba0e5a-6c8c-4950-94c9-b2d3ff8a0a82',kind:'call_out',status:'held',method:'sbp',
    total:150000,amount:150000,client_fee:0,refunded_amount:0,created_at:source.createdAt};
  let tariffReads=0,paymentReads=0;
  const consultAttempts=[],attempts=[],unexpected=[],errors=[];
  try {
    await context.addInitScript(()=>{
      localStorage.setItem('traksos.token','synthetic-consult-only');
      localStorage.setItem('traksos.cookie','1');
    });
    await context.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url()),path=url.pathname;
      if(url.origin!==base)return route.abort();
      const json=(data,status=200)=>route.fulfill({json:data,status});
      if(req.method()==='POST'){
        if(path==='/api/auth/realtime-ticket')return json({},503);
        if(path==='/api/pricing/estimate')return json({callOut:750000,hour:200000,zoneName:'Учебная зона'});
        if(path==='/api/orders'){
          const body=req.postDataJSON();
          if(body.service==='consult'){
            consultAttempts.push(body);
            pricing={...tariff,consult:{...policy,price:175000}};
            return json({error:'consult_price_changed',message:'Цена консультации изменилась. Обновите заявку и подтвердите новую сумму.'},409);
          }
          attempts.push(body);
          return json({message:'Учебная заявка не отправлена'},409);
        }
      }
      if(req.method()!=='GET'){unexpected.push(req.method()+' '+path);return route.abort();}
      if(!path.startsWith('/api/'))return route.continue();
      if(path==='/api/me')return json(user);
      if(path==='/api/pricing'){
        if(consultAttempts.length && url.searchParams.get('refresh')==='consult')tariffReads++;
        return json(pricing);
      }
      if(path==='/api/orders/'+id+'/payments'){paymentReads++;return json([hold]);}
      if(path==='/api/orders/'+id+'/ecu-handoff')return route.fulfill({status:200,contentType:'application/json',body:'null'});
      if(path==='/api/orders/'+id+'/messages')return json({messages:[],page:{mode:'latest',hasMore:false,nextCursor:null}});
      if(path==='/api/vehicles')return json(garage);
      if(path==='/api/me/mini-trailers')return json({items:[trailer]});
      if(path==='/api/masters-nearby')return json({scope:'network',items:[],online:0,free:0,match:0});
      if(path==='/api/orders/'+id){
        reads++;
        return order?json(order):json({message:'Учебная консультация недоступна'},503);
      }
      return json([]);
    });
    const page=await context.newPage();
    page.on('pageerror',e=>errors.push(String(e)));
    const main=page.locator('main');
    const consent=page.locator('#f-agree input[type=checkbox]');
    const submit=page.locator('.callbar button');
    const visit=page.getByRole('button',{name:'Нужен выезд',exact:true});
    const car=page.locator('#f-car');
    const task=page.locator('#f-what textarea');
    const noDiscount='Скидка по этой консультации сейчас недоступна.';
    const unknown='Доступность скидки пока не подтверждена.';
    const promises=/закроется сама|вернутся скидкой|а вам скидка|скидка после консультации/i;
    const screenshot=name=>page.screenshot({
      path:'e2e/shots/consult-followup/'+name+'-'+width+'.png',fullPage:true,
    });
    await page.goto(base+'/#/new/consult');
    const retry=page.getByRole('button',{name:'Повторить проверку тарифа',exact:true});
    await retry.waitFor();
    assert.equal(await consent.count(),0);
    assert.doesNotMatch(await main.innerText(),/700\s*₽/);
    pricing={...tariff,payments:{cash:true}};
    await retry.click();
    await page.getByText(/Консультация будет доступна после подключения безналичной оплаты/).waitFor();
    assert.ok(await submit.isDisabled());
    pricing=tariff;
    await page.reload();
    await page.getByText('Без вашего подтверждения консультация автоматически не закрывается.',{exact:false}).waitFor();
    assert.match(await main.innerText(),/1\s*500\s*₽/);
    assert.match(await main.innerText(),/возможна разовая скидка до 777\s*₽/i);
    assert.doesNotMatch(await main.innerText(),promises);
    assert.equal(await consent.isChecked(),false);
    assert.ok(await submit.isEnabled());
    await screenshot('consult');
    const vehicle=car.locator('select').filter({has:page.locator('option[value="'+garage[1].id+'"]')});
    await vehicle.selectOption(garage[1].id);
    await task.fill(source.description);
    await consent.check();
    const beforeChange=tariffReads;
    const rejected=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders'&&r.request().method()==='POST'&&r.status()===409);
    await submit.click();
    await rejected;
    await main.getByRole('status').filter({hasText:'Стоимость консультации изменилась. Заявка не создана.'}).waitFor();
    await page.locator('#f-agree').getByText(/1\s*750\s*₽/).waitFor();
    assert.ok(tariffReads>beforeChange,'reload the actual tariff after a rejected price');
    assert.equal(consultAttempts.length,1);
    assert.equal(consultAttempts[0].expectedConsultPrice,150000);
    assert.equal(consultAttempts[0].vehicleId,garage[1].id);
    assert.equal(consultAttempts[0].description,source.description);
    assert.equal(await vehicle.inputValue(),garage[1].id);
    assert.equal(await task.inputValue(),source.description);
    assert.equal(await consent.isChecked(),false);
    await submit.click();
    await page.locator('#f-agree.missing').waitFor();
    assert.equal(consultAttempts.length,1,'a second tap without consent must not retry the old quote');
    await screenshot('changed-price');
    console.log('PASS consultation price conflict resets consent and preserves the draft',width+'×'+height);
    pricing=tariff;
    for(const [discount,notice] of [[undefined,unknown],[0,noDiscount],[23500,/По последней проверке возможна скидка 235\s*₽/]]){
      order={...source,consultDiscountAvailable:discount};
      const before=reads,beforePayments=paymentReads;
      await page.goto(base+'/?card='+String(discount)+'#/order/'+id);
      await page.getByText('Без вашего подтверждения консультация останется открытой.',{exact:true}).waitFor();
      assert.ok(reads>before);
      const payment=main.locator('.sum').filter({hasText:'Консультация · заморожен'});
      await payment.waitFor();
      assert.ok(paymentReads>beforePayments);
      assert.match(await payment.innerText(),/1\s*500\s*₽/);
      assert.doesNotMatch(await main.innerText(),/Выезд · заморожен|сбор уже внутри/i);
      assert.match(await main.innerText(),/Сервисный сбор с клиента не взимается/);
      await page.getByText(notice).waitFor();
      assert.doesNotMatch(await main.innerText(),promises);
      assert.doesNotMatch(await main.innerText(),/777\s*₽/,'tariff ceiling is not a granted discount');
      assert.equal(await page.getByRole('button',{name:/^Нужен выезд/}).count(),1);
      assert.ok(await visit.isEnabled());
    }
    await screenshot('decision');
    console.log('PASS consultation call_out hold without a client fee',width+'×'+height);
    order=null;
    await visit.click();
    const linked='#/new/electric?from='+id;
    await page.waitForURL(u=>u.hash===linked);
    const blocked=async()=>{
      await page.getByText(/Не удалось проверить исходную консультацию/).waitFor();
      assert.ok(await submit.isDisabled());
      assert.equal(await main.getByText(/Подозрение: проводка/i).count(),0);
      assert.deepEqual(attempts,[]);
    };
    const quote=async()=>{
      await page.getByRole('textbox',{name:'Адрес машины',exact:true}).fill('Санкт-Петербург, учебная стоянка');
      await page.getByRole('button',{name:'Санкт-Петербург',exact:true}).click();
      await page.getByRole('button',{name:'СПб · учебная зона',exact:true}).click();
      await consent.waitFor();
      assert.equal(await consent.isChecked(),false);
    };
    await blocked();
    await quote();
    assert.ok(await consent.isDisabled());
    assert.ok(await submit.isDisabled());
    await screenshot('unavailable');
    for(const mismatch of [{id:garage[0].id},{you:'performer'},{service:'tow'},{vehicleId:null,brand:null,vehicle:null},{status:'cancelled'}]){
      order={...source,...mismatch};
      await page.goto(base+'/?invalid='+Object.keys(mismatch)[0]+linked);
      await blocked();
    }
    order=source;
    const beforeRetry=reads;
    await page.getByRole('button',{name:'Повторить загрузку консультации',exact:true}).click();
    const prepare=async(brand,discount)=>{
      await car.getByText(/Машина из консультации/).waitFor();
      await main.getByText(/Подозрение: проводка/i).waitFor();
      assert.match(await car.innerText(),brand);
      assert.equal(await car.locator('select:enabled,input:enabled').count(),0);
      await page.waitForFunction(value=>document.querySelector('#f-what textarea')?.value===value,source.description);
      await quote();
      assert.ok(await consent.isEnabled());
      const summary=await page.locator('#f-agree').innerText();
      assert.match(summary,discount);
      assert.doesNotMatch(summary,/777\s*₽|Скидка после консультации/);
      assert.doesNotMatch(summary,promises);
    };
    const trySubmit=async()=>{
      const count=attempts.length;
      await consent.check();
      const reply=page.waitForResponse(r=>new URL(r.url()).pathname==='/api/orders'&&r.request().method()==='POST'&&r.status()===409);
      await page.getByRole('button',{name:'Вызвать мастера',exact:true}).click();
      await reply;
      assert.equal(attempts.length,count+1);
      const body=attempts.at(-1);
      assert.equal(body.fromConsult,id);
      assert.equal(body.service,'electric');
      assert.equal(body.paymentMethod,'invoice');
      assert.ok(!Object.keys(body).some(k=>/discount/i.test(k)),'the client cannot grant itself a discount');
      return body;
    };
    await prepare(/Volvo.*FH.*2021/s,/Возможная скидка до\s*235\s*₽/);
    assert.ok(reads>beforeRetry);
    assert.deepEqual(attempts,[]);
    await screenshot('visit');
    const saved=await trySubmit();
    assert.equal(saved.vehicleId,garage[1].id);
    assert.equal(saved.garageTrailerId,trailer.id);
    assert.equal(saved.brand,undefined);
    assert.equal(saved.description,source.description);
    await page.getByRole('link',{name:'Другая машина — отдельная заявка',exact:true}).click();
    await page.waitForURL(u=>u.hash==='#/new/electric');
    await page.getByRole('combobox',{name:'Машина для заявки',exact:true}).waitFor();
    assert.equal(await task.inputValue(),'');
    assert.equal(await consent.count(),0);
    assert.equal(await main.getByText(/Подозрение: проводка/i).count(),0);

    order={...source,vehicleId:null,vehicle:null,garageTrailerId:null,brand:'MAN',model:'TGX',year:2019,consultDiscountAvailable:0};
    await page.goto(base+'/?manual=1'+linked);
    await prepare(/MAN.*TGX.*2019/s,new RegExp(noDiscount));
    const manual=await trySubmit();
    assert.deepEqual([manual.brand,manual.model,manual.year],['MAN','TGX',2019]);
    assert.equal(manual.vehicleId,undefined);
    assert.equal(manual.garageTrailerId,undefined);

    order={...source,consultDiscountAvailable:undefined};
    await page.goto(base+'/?legacy=1'+linked);
    await prepare(/Volvo.*FH.*2021/s,new RegExp(unknown));
    assert.equal(consultAttempts.length,1,'no automatic consultation retry after a price conflict');
    assert.equal(attempts.length,2,'only two explicit simulated visit attempts');
    assert.deepEqual(unexpected,[],'no confirmation, payment or other write');
    assert.deepEqual(errors,[]);
    console.log('PASS consultation follow-up: fresh source, conditional discount, exact vehicle, no automatic confirmation',width+'×'+height);
  } finally { await context.close(); }
}
