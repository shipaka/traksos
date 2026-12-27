/**
 * Actual ShopCart and ShopHistory React components run in Chromium with a
 * local synthetic API. Never contact production or create real orders.
 */
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const BASE=process.env.BASE_URL??'http://127.0.0.1:8080';
if(!['localhost','127.0.0.1'].includes(new URL(BASE).hostname))
  throw Error('Only local CI site allowed');
const rootDir=new URL('../',import.meta.url).pathname;
const entry=[
  "import React,{useEffect,useState} from 'react';",
  "import {createRoot} from 'react-dom/client';",
  "import {Shop,ShopCart,ShopHistory} from '../web/src/screens/shop.tsx';",
  "function App(){const [screen,setScreen]=useState('cart');",
  " useEffect(()=>{const handler=()=>setScreen(window.__ciScreen);",
  " window.addEventListener('ci-screen-change',handler);",
  " return ()=>window.removeEventListener('ci-screen-change',handler)},[]);",
  " return screen==='history'?React.createElement(ShopHistory,{vehicleId:window.__ciVehicle}):screen==='shop'?React.createElement(Shop):React.createElement(ShopCart);}",
  "createRoot(document.getElementById('root')).render(React.createElement(App));",
].join('\n');
const mockApi=[
  "export const API_URL='';",
  "export const getToken=()=>window.__ciToken;",
  "export const getSessionEpoch=()=>window.__ciSessionEpoch;",
  "export const authedImage=async()=>{throw new Error('Unexpected private image read in this fixture');};",
  "export const get=(path,options)=>window.__ciGet(path,options);",
  "export const post=(path,data,options)=>window.__ciPost(path,data,options);",
  "export const put=()=>{throw Error('Unexpected PUT')};",
  "export const del=()=>{throw Error('Unexpected DELETE')};",
  "export const rub=n=>String(n)+' ₽';",
  "export const fmtTime=()=>'';",
  "export const onEvent=()=>()=>{};",
].join('\n');
const mockUI=[
  "export const useToast=()=>text=>window.__ciCheckoutToasts.push(text);",
  "import React from 'react';",
  "export function useMe(){",
  " const [id,setId]=React.useState(window.__ciActor);",
  " React.useEffect(()=>{const update=()=>setId(window.__ciActor);",
  " window.addEventListener('ci-actor-change',update);",
  " return ()=>window.removeEventListener('ci-actor-change',update)},[]);",
  " return {me:id?{id,roles:['client'],company_inn:null}:null};",
  "}",
  "export function useLoad(fn,deps){",
  " const [data,setData]=React.useState(null),[error,setError]=React.useState(null);",
  " const f=React.useRef(fn);f.current=fn;",
  " const reload=async()=>{try{setData(await f.current());setError(null)}",
  " catch(e){setData(null);setError(String(e.message))}};",
  " React.useEffect(()=>{setData(null);void reload()},deps);",
  " return {data,error,reload};",
  "}",
  "export function useAction(){",
  " const [busy,setBusy]=React.useState(false);",
  " const run=async fn=>{setBusy(true);try{return await fn()}",
  " catch(e){window.__ciLastActionError=String(e.message);return undefined}",
  " finally{setBusy(false)}};",
  " return {busy,run};",
  "}",
  "export const go=path=>{location.hash='#/'+path};",
  "export const Loading=({error})=>React.createElement('div',{},error||'Загружаю…');",
  "export const Back=({to})=>React.createElement('a',{href:'#/'+to},'Назад');",
  "export const Field=({label,children})=>React.createElement('label',{},label,children);",
  "export const RubInput=()=>null;",
].join('\n');
const compiled=await build({
  stdin:{contents:entry,resolveDir:new URL('../e2e/',import.meta.url).pathname,
    sourcefile:'shop-private-regression-entry.tsx',loader:'tsx'},
  // Match production JSX runtime; real screens import hooks, not a React global.
  bundle:true,write:false,platform:'browser',format:'esm',target:'es2022',jsx:'automatic',
  plugins:[{
    name:'mock-shop-api-and-other-screens',
    setup(b){
      b.onResolve({filter:/\/api\.ts$/},()=>({path:'api',namespace:'mock-shop'}));
      b.onResolve({filter:/\/ui\.tsx$/},()=>({path:'ui',namespace:'mock-shop'}));
      b.onResolve({filter:/\/shopOffline\.ts$/},()=>({path:'offline',namespace:'mock-shop'}));
      b.onResolve({filter:/\/shopReferenceOffline\.ts$/},()=>({path:'offlineRef',namespace:'mock-shop'}));
      b.onResolve({filter:/\/shopCatalogAdmin\.tsx$/},()=>({path:'adminCatalog',namespace:'mock-shop'}));
      b.onLoad({filter:/.*/,namespace:'mock-shop'},arg=>({
        contents:arg.path==='api'?mockApi:arg.path==='ui'?mockUI:
          arg.path==='offline'?
            'export const syncOfflineParts=()=>window.__ciSync(false);export const searchOfflineParts=async()=>[];':
          arg.path==='offlineRef'?
            'export const syncOfflineReferences=()=>window.__ciSync(true);export const searchOfflineReferences=async()=>[];':
            'export const AdminShopCatalog=()=>null;',
        loader:'js',resolveDir:rootDir,
      }));
    },
  }],
});
const browser=await chromium.launch(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--no-sandbox','--disable-dev-shm-usage']}:{});
const pageErrors=[];
try{
  const viewport=process.env.QA_CHECKOUT_VIEWPORT==='mobile'?{width:390,height:844}:{width:1440,height:900};
  const page=await browser.newPage({serviceWorkers:'block',viewport});
  page.on('pageerror',error=>{pageErrors.push(error.message);console.error('Shop browser error:',error.stack??error.message)});
  const idA='00000000-0000-4000-8000-000000000011';
  const idB='00000000-0000-4000-8000-000000000012';
  await page.route('**/*',r=>r.abort()); // Fixture is entirely synthetic.
  await page.route('**/__ci_shop_private_host',r=>r.fulfill({
    contentType:'text/html',
    body:'<!doctype html><meta charset="utf-8"><div id="root"></div>',
  }));
  await page.route('**/__ci_shop_private.mjs',r=>r.fulfill({
    contentType:'text/javascript',body:compiled.outputFiles[0].text,
  }));
  await page.goto(BASE+'/__ci_shop_private_host');
  await page.evaluate(({idA,idB,reject})=>{
    window.__ciActor='A';window.__ciToken='token-A';window.__ciSessionEpoch=0;window.__ciScreen='cart';
    const aCart=Object.fromEntries([[idA,1],...Array.from({length:50},(_,i)=>['zz-ci-old-'+String(i).padStart(2,'0'),1])]);
    localStorage.setItem('traksos.cart.user.A',JSON.stringify(aCart));
    localStorage.setItem('traksos.cart.user.B',JSON.stringify({[idB]:1}));
    window.__ciCheckoutToasts=[];window.__ciOrders=[];window.__ciKeys=[];window.__ciSaved={};window.__ciReject=reject;window.__ciFailPost=!reject;
    window.__ciHoldASelection=true;
    window.__ciSelectionRequests=[];
    window.__ciAnalogReads=[];window.__ciSyncCalls=[];
    window.__ciSync=async reference=>{
      window.__ciSyncCalls.push(reference);
      if(!reference)throw Error('product index temporary offline');
      return {added:2,removed:0,complete:true,unchanged:false};
    };
    window.__ciGet=async (path,options)=>{
      if(path==='/api/shop?light=1')return {
        products:[],categories:[],categoryGroups:[],checkoutIdempotencyVersion:1,enabled:window.__ciShopClosed!==true,closedTitle:'Магазин скоро откроется',closedText:'История доступна',delivery:{pickup:window.__ciReject!=='done',pickupAddress:'CI',delivery:!!window.__ciReject,
          withMaster:true,deliveryPrice:0,deliveryNote:''},
      };
      if(path==='/api/shop/checkout-receipt'){
        const requestKey=options?.idempotencyKey,order=window.__ciSaved[requestKey];
        if(!order)throw Error('not found');
        return {requestKey,order};
      }
      if(path==='/api/orders')throw Error('Сеть недоступна для списка заявок');
      if(path==='/api/vehicles'){
        if(window.__ciVehicleHistoryReads)window.__ciVehicleHistoryReads.push(path);
        if(window.__ciVehicleUnavailable)throw Error('CI: vehicle list temporarily unavailable');
        return window.__ciVehicles??[];
      }
      if(path==='/api/me/mini-trailers'){
        if(window.__ciTrailerUnavailable)throw Error('CI: trailer list temporarily unavailable');
        return {items:window.__ciTrailers??[]};
      }
      if(path.startsWith('/api/shop/selection?')){
        window.__ciSelectionRequests.push({
          actor:window.__ciActor,
          ids:new URLSearchParams(path.split('?')[1]).get('ids').split(','),
        });
        if(window.__ciActor==='A'&&window.__ciHoldASelection)
          return new Promise(resolve=>{window.__ciResolveA=resolve});
        if(window.__ciAvailabilityProducts)return {products:window.__ciAvailabilityProducts,fitmentVersion:1};
        return {products:[{id:idB,name:'Деталь Б',price:12000,
          stock:1,inStock:true,leadDays:1,hasPhoto:false}]};
      }
      if(path.endsWith('/analogs')){
        window.__ciAnalogReads.push(path);return {enabled:true,items:[{id:'one-alternative',name:'Один точный вариант',price:100}]};
      }
      if(path.startsWith('/api/shop/search?'))return {items:[],total:0,page:0,limit:24,technicalFilterVersion:1};
      if(path.startsWith('/api/shop/history?')){
        if(window.__ciVehicleHistoryReads)window.__ciVehicleHistoryReads.push(path);
        const order={id:'B-order',number:'B',status:'new',statusName:'Новый',
          total:12000,delivery:'pickup',createdAt:'2026-11-24',
          items:[{productId:idB,name:'Деталь Б',qty:1}]};
        return {items:window.__ciHistoryDuplicates?[order,{...order,id:'copy-order',number:'B2'},{...order,id:'cancelled-order',number:'B3',status:'cancelled'}]:[order],hasMore:false};
      }
      throw Error('Unexpected GET '+path);
    };
    window.__ciPost=async(path,payload,options)=>{
      if(path!=='/api/shop/orders')throw Error('Unexpected POST '+path);
      const key=options?.idempotencyKey;
      window.__ciOrders.push(payload);window.__ciKeys.push(key);
      if(!/^shop-[0-9a-f]{32}$/.test(key))throw Error('Missing idempotency key');
      if(window.__ciReject===true){
        window.__ciReject='done';
        throw Object.assign(Error('Option disabled'),{status:400,code:'bad_delivery'});
      }
      const order=window.__ciSaved[key]??={...payload,id:'00000000-0000-4000-8000-000000000311',status:'new'};
      if(window.__ciMalformedPost&&window.__ciOrders.length===1)return {id:order.id,status:'new'};
      if(window.__ciFailPost)throw Error('CI: response lost after commit');
      return order;
    };
  },{idA,idB,reject:process.env.QA_CHECKOUT_MODE==='reject'});
  if(process.env.QA_CHECKOUT_MODE==='malformed')await page.evaluate(()=>{window.__ciMalformedPost=true;window.__ciFailPost=false;});
  await page.evaluate(()=>import('/__ci_shop_private.mjs'));
  try{
    await page.getByRole('heading',{name:'Корзина'}).waitFor();
  }catch(error){
    // The host contains only synthetic CI data. Preserve the failing
    // assertion and distinguish empty React mount from loading/API errors.
    const state=await page.evaluate(()=>({
      rootPresent:!!document.getElementById('root'),
      rootText:document.getElementById('root')?.innerText.slice(0,500)??'',
      actor:window.__ciActor,
      selectionRequested:typeof window.__ciResolveA==='function',
    })).catch(()=>null);
    console.error('Cart initial mount diagnostics:',JSON.stringify(state));
    throw error;
  }
  await page.waitForFunction(()=>typeof window.__ciResolveA==='function');
  const aRequests=await page.evaluate(()=>window.__ciSelectionRequests.filter(r=>r.actor==='A'));
  assert.equal(aRequests.length,1,'first account must have exactly one pending batch');
  assert.equal(aRequests[0].ids.length,50,'test must exercise the 50-ID page boundary');
  // Switch account while A's first catalog batch is still in-flight.
  await page.evaluate(({idA})=>{
    window.__ciActor='B';window.__ciToken='token-B';window.__ciSessionEpoch++;
    window.dispatchEvent(new Event('traksos-auth-external-change'));
    window.dispatchEvent(new Event('ci-actor-change'));
    window.__ciResolveA({products:[{id:idA,name:'Секретная деталь A',price:99999,
      inStock:true,leadDays:0,hasPhoto:false}]});
  },{idA});
  await page.getByText('Деталь Б').waitFor();
  assert.equal(await page.getByText('Секретная деталь A').count(),0);
  // Allow the old continuation and the new account render to settle.
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  const requests=await page.evaluate(()=>window.__ciSelectionRequests);
  assert.equal(requests.filter(r=>r.actor==='A').length,1,'old request must not dispatch another batch');
  const bRequests=requests.filter(r=>r.actor==='B');
  assert.ok(bRequests.length>0,'new account must request its own products');
  assert.ok(bRequests.every(r=>r.ids.length===1&&r.ids[0]===idB),
    'no old account product IDs may be dispatched with the new bearer');
  await page.getByText(/Не удалось проверить активные ремонтные заявки/).waitFor();
  // Synthetic local stock is one. Increasing the quantity must remove the
  // full-line stock claim; restoring qty one restores the truthful label.
  const lineB=page.locator('.shop-item').filter({hasText:'Деталь Б'});
  assert.match(await lineB.innerText(),/12000 ₽ · в наличии/);
  await lineB.getByRole('button',{name:'Больше',exact:true}).click();
  await lineB.getByText(/Локальный остаток: 1 из 2 · срок уточняется/).waitFor({timeout:3000});
  assert.doesNotMatch(await lineB.innerText(),/в наличии/);
  await lineB.getByRole('button',{name:'Больше',exact:true}).click();
  await lineB.getByText(/Локальный остаток: 1 из 3 · срок уточняется/).waitFor();
  await lineB.getByRole('button',{name:'Меньше',exact:true}).click();
  await lineB.getByRole('button',{name:'Меньше',exact:true}).click();
  await lineB.getByText(/12000 ₽ · в наличии/).waitFor();
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),0,'availability labels must not issue an order');
  const submit=page.getByRole('button',{name:'Оформить заказ'});
  assert.equal(await submit.isDisabled(),true,'delivery not chosen');
  await page.getByRole('button',{name:/Самовывоз/}).click();
  assert.equal(await submit.isDisabled(),false);
  await submit.click();
  if(process.env.QA_CHECKOUT_MODE==='reject'){
    await page.getByText(/Этот способ получения сейчас недоступен/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.__ciCheckoutToasts),[],'unconfirmed order must not show success');
    assert.equal(await page.evaluate(()=>sessionStorage.getItem('traksos.shop.pending.v1:B')),null);
    assert.equal(await page.evaluate(()=>Object.keys(window.__ciSaved).length),0);
    await page.getByRole('button',{name:/^Доставка/}).click();
    await page.getByLabel('Куда привезти').fill('Учебный адрес');
    await submit.click();
    await page.waitForFunction(()=>location.hash==='#/shop');
    const keys=await page.evaluate(()=>window.__ciKeys);
    assert.equal(keys.length,2);assert.notEqual(keys[0],keys[1]);
    console.log('PASS an explicit initial refusal permits a corrected checkout without auto-submit');
  }else{
    await page.getByText(/Предыдущая отправка требует проверки/).waitFor();
    await page.getByText(/Не получили подтверждение/).waitFor();
    assert.deepEqual(await page.evaluate(()=>window.__ciCheckoutToasts),[],'unconfirmed order must not show success');
    assert.equal(await page.evaluate(()=>window.__ciOrders.length),1,'ambiguous POST must never auto-repeat');
    const firstKey=await page.evaluate(()=>window.__ciKeys[0]);
    assert.match(firstKey,/^shop-[0-9a-f]{32}$/);
    assert.equal(await page.evaluate(()=>JSON.parse(sessionStorage.getItem('traksos.shop.pending.v1:B')).key),firstKey);
    const review=page.getByRole('button',{name:'Проверить отправленный заказ',exact:true});
    if(process.env.QA_CHECKOUT_MODE==='malformed'){
      assert.equal(await page.evaluate(()=>Object.keys(window.__ciSaved).length),1);
      assert.equal(await page.getByText('Деталь Б',{exact:true}).count()>0,true,'cart survives partial success');
      assert.equal(await submit.count(),0,'fresh checkout stays unavailable');
      await review.click();
      await page.getByText(/Заказ найден:/).waitFor();
      assert.equal(await page.evaluate(()=>window.__ciOrders.length),1,'confirmation recovery only reads');
      await page.getByRole('button',{name:/Подтвердить результат/}).click();
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('traksos.shop.pending.v1:B')),null);
      console.log(`PASS incomplete checkout acknowledgement retained usable receipt key at ${viewport.width}px`);
    }else if(process.env.QA_CHECKOUT_MODE==='read'){
      await page.evaluate(()=>{window.__ciShopClosed=true;window.__ciScreen='history';window.dispatchEvent(new Event('ci-screen-change'));});
      await page.getByRole('heading',{name:'История покупок'}).waitFor();
      await page.evaluate(()=>{window.__ciScreen='cart';window.dispatchEvent(new Event('ci-screen-change'));});
      await page.getByRole('heading',{name:'Магазин закрыт'}).waitFor();
      await review.click();
      await page.getByText(/Заказ найден:/).waitFor();
      assert.equal(await page.evaluate(()=>window.__ciOrders.length),1,'readback does not send POST');
      await page.getByRole('button',{name:/Подтвердить результат/}).click();
      assert.equal(await page.evaluate(()=>sessionStorage.getItem('traksos.shop.pending.v1:B')),null);
    }else{
      await page.getByRole('button',{name:'Больше',exact:true}).click();
      await page.getByRole('button',{name:'Повторить с теми же параметрами',exact:true}).click();
      await page.getByText(/Параметры изменились/).waitFor();
      assert.equal(await page.evaluate(()=>window.__ciOrders.length),1,'a changed cart cannot reuse old identity');
      await page.getByRole('button',{name:'Меньше',exact:true}).click();
      await page.evaluate(()=>{window.__ciFailPost=false;});
      await page.getByRole('button',{name:'Повторить с теми же параметрами',exact:true}).click();
      await page.waitForFunction(()=>location.hash==='#/shop');
      assert.equal(await page.evaluate(()=>window.__ciOrders.length),2);
      assert.deepEqual(await page.evaluate(()=>window.__ciOrders.map(o=>o.items[0].productId)),[idB,idB]);
      assert.deepEqual(await page.evaluate(()=>window.__ciKeys),[firstKey,firstKey]);
    }
    }
  assert.deepEqual(await page.evaluate(()=>window.__ciCheckoutToasts), ['read','malformed'].includes(process.env.QA_CHECKOUT_MODE??'')?[]:['Заказ оформлен. Он доступен в разделе «Мои покупки».']);
  console.log('PASS checkout acknowledgement only after matching confirmed order');
  assert.equal(await page.evaluate(()=>Object.keys(window.__ciSaved).length),1);
  await page.evaluate(()=>{
    window.__ciScreen='history';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByRole('heading',{name:'История покупок'}).waitFor();
  await page.getByText(/Заказ №B/).waitFor();
  await page.evaluate(()=>{
    location.hash='#/shop/parts';
    window.__ciHistoryDuplicates=true;window.__ciShopClosed=false;window.__ciScreen='shop';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  const syncOffline=page.getByRole('button',{name:'Сохранить справочник для слабого интернета'});
  await syncOffline.waitFor();
  await syncOffline.click();
  await page.getByText(/Товары: не удалось завершить обновление; Справочные номера: обработано 2/).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.__ciSyncCalls),[false,true]);
  await page.evaluate(()=>{window.__ciScreen='history';window.dispatchEvent(new Event('ci-screen-change'));});
  const analogs=page.getByRole('button',{name:'Найти аналоги',exact:true});
  await analogs.nth(1).waitFor();
  assert.equal(await analogs.count(),2,'cancelled order does not offer analogs');
  await analogs.nth(0).click();
  await page.getByText('Один точный вариант',{exact:true}).waitFor();
  assert.equal(await analogs.nth(0).getAttribute('aria-expanded'),'true');
  assert.equal(await analogs.nth(1).getAttribute('aria-expanded'),'false');
  assert.equal(await page.evaluate(()=>window.__ciAnalogReads.length),1);
  await analogs.nth(1).click();
  assert.equal(await analogs.nth(0).getAttribute('aria-expanded'),'false');
  assert.equal(await analogs.nth(1).getAttribute('aria-expanded'),'true');
  await page.getByText('Один точный вариант',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>window.__ciAnalogReads.length),2);
  console.log('PASS partial offline sync, and repeated product opens in one order only');
  // Closed catalog is truthful and an absent authorized vehicle settles.
  await page.evaluate(()=>{
    window.__ciShopClosed=true;window.__ciScreen='shop';
    location.hash='#/shop?vehicleId=missing';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByRole('heading',{name:'Магазин скоро откроется'}).waitFor();
  await page.getByText('Машина недоступна. Выберите другую машину в гараже.').waitFor();
  assert.equal(await page.getByText('Проверяем данные автомобиля…').count(),0);
  await page.evaluate(()=>{
    window.__ciVehicles=[{id:'ci-vehicle',brand:'Scania',model:'R440',year:2013}];
    window.__ciVehicleUnavailable=true;window.__ciVehicleHistoryReads=[];location.hash='#/shop/history/ci-vehicle';
    window.__ciVehicle='ci-vehicle';window.__ciScreen='history';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByText('Техника: не удалось проверить данные',{exact:true}).waitFor();
  const retryVehicle=page.getByRole('button',{name:'Повторить проверку техники',exact:true});await retryVehicle.waitFor();
  const visibleOrder=page.getByText(/Заказ №B/).first();await visibleOrder.waitFor();
  const vehicleHistoryReads=await page.evaluate(()=>window.__ciVehicleHistoryReads.slice());
  assert.deepEqual(vehicleHistoryReads.slice().sort(),['/api/shop/history?page=0&vehicleId=ci-vehicle','/api/vehicles']);
  const postsBeforeVehicleRetry=await page.evaluate(()=>window.__ciOrders.length);
  await page.evaluate(()=>{window.__ciVehicleUnavailable=false;});await retryVehicle.click();
  await page.getByText('Техника: Scania R440 2013').waitFor();
  assert.equal(await retryVehicle.count(),0);
  assert.deepEqual(await page.evaluate(()=>window.__ciVehicleHistoryReads),[...vehicleHistoryReads,'/api/vehicles']);
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),postsBeforeVehicleRetry);
  assert.ok(await visibleOrder.isVisible());
  await page.evaluate(()=>{window.__ciVehicleHistoryReads=null;});
  assert.equal(await page.locator('a[href="#/garage/ci-vehicle"]').count(),1);
  console.log('PASS independent vehicle history retry without order or history reload');
  // Re-enter the real Shop on each route, as the named cabinet does.
  const openShop=async route=>{
    await page.evaluate(()=>{
      window.__ciScreen='history';
      window.dispatchEvent(new Event('ci-screen-change'));
    });
    await page.getByRole('heading',{name:'История покупок'}).waitFor();
    await page.evaluate(route=>{
      location.hash=route;window.__ciScreen='shop';
      window.dispatchEvent(new Event('ci-screen-change'));
    },route);
    await page.getByRole('heading',{name:'Магазин скоро откроется'}).waitFor();
  };
  await page.evaluate(()=>{
    window.__ciTrailers=[
      {id:'trailer-ci',brand:'Schmitz',model:'S.CS',year:2021,archived_at:null},
      {id:'archive-ci',brand:'CI archived',archived_at:'2026-01-01'},
    ];
  });
  for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
    await page.setViewportSize({width,height});
    await openShop('#/shop?vehicleId=ci-vehicle');
    await page.getByText('Scania R440 2013',{exact:true}).waitFor();
    const history=page.getByRole('link',{name:/История покупок/});
    assert.equal(await history.count(),1,'a single history action for the selected truck');
    assert.equal(await history.getAttribute('href'),'#/shop/history/ci-vehicle');
    assert.equal(await page.getByRole('link',{name:'К карточке машины'}).getAttribute('href'),'#/garage/ci-vehicle');
    await openShop('#/shop?trailerId=trailer-ci');
    await page.getByText('Schmitz S.CS 2021',{exact:true}).waitFor();
    assert.equal(await page.getByText('Запчасти для прицепа',{exact:true}).count(),1);
    assert.equal(await history.count(),1,'a single history action for the selected trailer');
    assert.equal(await history.getAttribute('href'),'#/shop/history/trailer-trailer-ci');
    const back=page.getByRole('link',{name:'К карточке прицепа'});
    assert.equal(await back.getAttribute('href'),'#/garage/trailer-trailer-ci');
    await back.focus();await back.press('Enter');
    await page.waitForFunction(()=>location.hash==='#/garage/trailer-trailer-ci');
    await openShop('#/shop?trailerId=archive-ci');
    await page.getByText('Прицеп недоступен. Выберите другой прицеп в гараже.',{exact:true}).waitFor();
    assert.equal(await history.getAttribute('href'),'#/shop/history');
    assert.equal(await page.getByRole('link',{name:'Выбрать прицеп в гараже'}).getAttribute('href'),'#/garage');
    console.log('PASS closed shop: truck, trailer, archive and keyboard return',width,height);
  }
  await page.evaluate(()=>{window.__ciTrailerUnavailable=true});
  await openShop('#/shop?trailerId=trailer-ci');
  await page.getByText('Не удалось проверить данные прицепа.',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:/История покупок/}).getAttribute('href'),'#/shop/history');
  await page.evaluate(()=>{window.__ciTrailerUnavailable=false});
  await page.getByRole('button',{name:'Повторить проверку прицепа'}).click();
  await page.getByText('Schmitz S.CS 2021',{exact:true}).waitFor();
  assert.equal(await page.getByRole('link',{name:/История покупок/}).getAttribute('href'),'#/shop/history/trailer-trailer-ci');
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),['read','malformed'].includes(process.env.QA_CHECKOUT_MODE)?1:2,'no new order on a closed shop route');
  // Separate preview: no extra write. Even contradictory legacy inStock
  // values or an absent/null count must never advertise local availability.
  const postsBeforeStockPreview=await page.evaluate(()=>window.__ciOrders.length);
  await page.evaluate(()=>{
    const fixtures=[['Нулевой остаток',0,false],['Неизвестный остаток',null,false],['Отсутствует число',undefined,true],['Противоречивый остаток',4,false]];
    window.__ciAvailabilityProducts=fixtures.map(([name,stock,inStock],i)=>({id:'00000000-0000-4000-8000-00000000002'+i,name,price:20000,stock,inStock,leadDays:2,hasPhoto:false}));
    localStorage.setItem('traksos.cart.user.B',JSON.stringify(Object.fromEntries(window.__ciAvailabilityProducts.map(x=>[x.id,1]))));
    window.__ciShopClosed=false;window.__ciScreen='cart';location.hash='#/shop/cart';window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByRole('heading',{name:'Корзина'}).waitFor();
  for(const [name,label] of [['Нулевой остаток','Под заказ · срок уточняется'],['Неизвестный остаток','Наличие и срок уточняются'],['Отсутствует число','Наличие и срок уточняются'],['Противоречивый остаток','Наличие и срок уточняются']]){
    const line=page.locator('.shop-item').filter({hasText:name});
    await line.getByText(label,{exact:false}).waitFor();
    assert.doesNotMatch(await line.innerText(),/в наличии|от 2 дн\./);
  }
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),postsBeforeStockPreview,'stock preview made an order');
  console.log('PASS cart quantities and unknown stock shown truthfully, no additional POST');
  assert.deepEqual(pageErrors,[],'Unhandled React errors in cart/history');
  console.log('PASS: real ShopCart/ShopHistory React, account A→B, stale selection, failed POST no auto-repeat');
}catch(error){
  if(pageErrors.length)console.error('Browser runtime errors:',pageErrors.join('; '));
  throw error;
}finally{await browser.close()}
