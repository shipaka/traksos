import assert from 'node:assert/strict';
import {resolve,extname} from 'node:path';
import {chromium,devices} from 'playwright';
const base='http://performer-queue-fixture.invalid',root=resolve(process.env.QA_WEB_DIST??'web/dist');
const revision=process.env.QA_BUILD_REV??process.env.TRAKSOS_BUILD_REV??'qa-work';
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE}:{});
const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css'};
const sizes=[[1440,900],[390,844],[320,568],[568,320]];
try{
 for(const [width,height] of sizes){
  const c=await browser.newContext({viewport:{width,height},locale:'ru-RU',serviceWorkers:'block',...(width<900?{isMobile:true,hasTouch:true,userAgent:devices['Pixel 7'].userAgent}:{})});
  const p=await c.newPage();p.setDefaultTimeout(7500);
  const writes=[],errors=[],profile={kind:'master',line_status:'online',verification:'approved',extras:{}};
  let customer=false;
  const active={id:'active-fixture',number:5151,status:'accepted',service:'electric',address:'Текущая работа'};
  const item={service:'electric',address:'Учебный адрес',description:'Учебное предложение',limits:{usual:150000,floor:130000,ceil:195000}};
  try{
   p.on('pageerror',e=>errors.push(String(e)));
   await c.addInitScript(()=>{localStorage.setItem('traksos.token','queue-only-test');localStorage.setItem('traksos.mode',location.search==='?client'?'client':'performer');localStorage.setItem('traksos.cookie','1');});
   await c.routeWebSocket('**/ws?*',()=>{});
   await c.route('**/*',async r=>{
    const q=r.request(),u=new URL(q.url()),a=u.pathname;if(u.origin!==base)return r.abort();
    if(q.method()==='POST'&&a==='/api/auth/realtime-ticket')return r.fulfill({json:{ticket:'fixture-only'}});
    if(q.method()!=='GET'){writes.push(a);return r.abort();}
    if(!a.startsWith('/api/')){
     const file=resolve(root,a==='/'?'index.html':'.'+a);if(!file.startsWith(root+'/'))return r.abort();
     return r.fulfill({path:file,contentType:mime[extname(file)]}).catch(()=>r.fulfill({status:404,body:''}));
    }
    const ok=json=>r.fulfill({json});
    if(a==='/api/health')return ok({ok:true,sandbox:true,buildRevision:revision});
    if(a==='/api/me')return ok(customer?{id:'fixture-client',name:'Учебный клиент',roles:['client']}:
     {id:'fixture-master',name:'Тестовый мастер',roles:['master'],performer:profile});
    if(a==='/api/orders')return ok([active]);
    if(a==='/api/orders/'+active.id)return ok({...active,you:customer?'client':'performer',events:[],actions:[],
     performer:{id:'fixture-master',name:'Учебный мастер',car:{brand:'Тест'}},paymentMethod:'invoice',
     createdAt:new Date().toISOString(),acceptedAt:new Date().toISOString(),money:{callOut:150000,total:150000}});
    if(a==='/api/performer/auctions')return ok([
     {...item,order_id:'bid-1',number:9011,brand:'Scania',is_sos:true,distance_km:8},
     {...item,order_id:'bid-2',number:9012,brand:'Volvo',is_sos:false,distance_km:5},
     {...item,order_id:'bid-3',number:9013,brand:'КамАЗ',is_sos:true,distance_km:null},
    ]);
    if(a==='/api/performer/balance')return ok({to_pay:0,cash_debt:0});
    return ok([]);
   });
   await p.goto(base+'/#/work');
   if(width>=900){await p.getByText('Новые предложения',{exact:false}).first().click();}
   else await p.getByRole('region',{name:'Активная заявка',exact:true}).waitFor();
   const panel=p.locator('.performer-queue-filters');await panel.waitFor();
   await panel.getByText('Показано 3 из 3',{exact:true}).waitFor();
   const offers=p.locator(width>=900?'.approved-pc-offer':'.work-mobile-list[aria-label="Новые предложения"] [data-performer-offer-focus="offer"]');
   assert.equal(await offers.count(),3);
   const offer=(brand,id)=>width>=900?offers.filter({hasText:brand}):p.locator('.work-mobile-list[aria-label="Новые предложения"] #work-mobile-offer-'+id);
   const scania=offer('Scania','bid-1'),volvo=offer('Volvo','bid-2'),kamaz=offer('КамАЗ','bid-3');
   await scania.getByText('8.0 км по прямой',{exact:true}).waitFor();
   await volvo.getByText('5.0 км по прямой',{exact:true}).waitFor();
   await kamaz.waitFor();assert.equal(await kamaz.getByText(/км по прямой/).count(),0);
   await panel.getByRole('button',{name:'Срочные',exact:true}).click();
   await panel.getByText('Показано 2 из 3',{exact:true}).waitFor();
   await panel.getByText('Ещё фильтры',{exact:true}).click();
   await panel.getByText('Фильтр списка; не меняет зону выезда.',{exact:true}).waitFor();
   await panel.getByLabel('Радиус по прямой',{exact:true}).selectOption('10');
   await panel.getByText('Показано 1 из 3',{exact:true}).waitFor();
   assert.equal(await offers.count(),1);
   await scania.getByText('8.0 км по прямой',{exact:true}).waitFor();
   assert.equal(await volvo.count(),0);assert.equal(await kamaz.count(),0);
   await panel.getByLabel('Марка',{exact:true}).selectOption('volvo');
   await panel.getByText('По этим фильтрам предложений нет.',{exact:true}).waitFor();
   const activeExtras=panel.getByText('Ещё фильтры · применено: 2',{exact:true});
   await activeExtras.click();
   assert.equal(await panel.locator('details').getAttribute('open'),null);
   assert.ok(await panel.getByText('Заявки без известного расстояния не входят в выбранный радиус.',{exact:true}).isVisible());
   await panel.getByText('По этим фильтрам предложений нет.',{exact:true}).waitFor();
   const reset=panel.getByRole('button',{name:'Сбросить фильтры',exact:true});
   await reset.focus();
   assert.ok(await reset.evaluate(el=>document.activeElement===el));
   await reset.press('Enter');
   await panel.getByText('Показано 3 из 3',{exact:true}).waitFor();
   assert.equal(await reset.count(),0);
   assert.ok(await panel.getByText('Ещё фильтры',{exact:true}).isVisible());
   assert.equal(await panel.getByText('Заявки без известного расстояния не входят в выбранный радиус.',{exact:true}).count(),0);
   const allOffers=panel.getByRole('button',{name:'Все',exact:true});
   assert.equal(await allOffers.getAttribute('aria-pressed'),'true');
   assert.ok(await allOffers.evaluate(el=>document.activeElement===el));
   assert.equal(await panel.getByRole('link',{name:'По записи · график'}).getAttribute('href'),'#/work/me/schedule');
   assert.ok(await panel.getByText('Статус предоплаты в этой ленте пока недоступен.').isVisible());
   if(width<900)assert.ok(await p.getByRole('region',{name:'Активная заявка',exact:true}).isVisible());
   assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
   console.log('PASS straight-line distance labels and local radius scope',width,height);
   console.log('PASS',width,'SOS, radius, unknown-distance, brand, keyboard reset focus, no writes');

   // #352 P9-09. Phone consultations use the existing hint form, never a trip step.
   for(const bridge of width===390?[false,true]:[false]){
    if(bridge)await p.addInitScript(()=>{window.TrakSOSNative={isApp:()=>true,pushToken:()=>'',setSession(){},
     performerOnline(){},notificationStatus:()=>'enabled',appLockEnabled:()=>false};});
    const pc=width>=900,tag=bridge?'webview':'browser';
    const desk=p.locator(pc?'.approved-pc-performer-case':bridge?'.and19-performer .and19-main-order':'.work-mobile-current');
    const noTrip=async card=>{
     assert.doesNotMatch(await card.innerText(),/Выехал|В пути|На месте|пора выезжать|подтвердить выезд|GPS|Едет на|местоположение исполнителя|Текущая работа/i);
     assert.equal(await card.locator('.and19-route-button,.approved-pc-live-map,button.and19-stage-primary,button.approved-pc-next-step').count(),0);
    };
    customer=false;active.status='accepted';active.service='electric';
    await p.goto(base+'/?roadside#/work');
    const depart=pc||bridge?desk.getByRole('button',{name:'Выехал',exact:true})
     :desk.getByRole('link',{name:'Открыть · подтвердить выезд',exact:true});
    await depart.waitFor();
    assert.ok(await depart.isEnabled());
    active.service='consult';await p.goto(base+'/?phone#/work');
    const open=desk.getByRole('link',{name:'Открыть консультацию',exact:true});
    await open.waitFor();
    await noTrip(desk);
    assert.equal(await open.getAttribute('href'),'#/order/'+active.id);
    if(process.env.QA_SHOTS)await desk.screenshot({path:process.env.QA_SHOTS+'/consult-master-'+tag+'-'+width+'.png'});
    await open.click();
    await p.getByRole('button',{name:'Завершить консультацию',exact:true}).waitFor();
    assert.equal(new URL(p.url()).hash,'#/order/'+active.id);
    active.status='awaiting_confirmation';await p.goto(base+'/?waiting#/work');
    await desk.getByText('Ждём клиента',{exact:true}).waitFor();
    await noTrip(desk);
    customer=true;await p.goto(base+'/?client#/');
    const client=p.locator(pc?'.approved-pc-client .approved-pc-case':'.and19-client .and19-main-order');
    await client.getByText('Консультация без выезда',{exact:true}).waitFor();
    await client.getByText('Подтвердите консультацию',{exact:true}).waitFor();
    await noTrip(client);
    if(process.env.QA_SHOTS)await client.screenshot({path:process.env.QA_SHOTS+'/consult-client-'+tag+'-'+width+'.png'});
    assert.deepEqual(errors,[]);assert.deepEqual(writes,[]);
    console.log('PASS consultation workdesk to hint form, client and performer without trip controls',tag,width,height);
   }
  }finally{await c.close();}
 }
}finally{await browser.close();}
