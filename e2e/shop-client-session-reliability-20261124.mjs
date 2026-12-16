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
  "export const get=(path)=>window.__ciGet(path);",
  "export const post=(path,data)=>window.__ciPost(path,data);",
  "export const put=()=>{throw Error('Unexpected PUT')};",
  "export const del=()=>{throw Error('Unexpected DELETE')};",
  "export const rub=n=>String(n)+' ₽';",
  "export const fmtTime=()=>'';",
  "export const onEvent=()=>()=>{};",
].join('\n');
const mockUI=[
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
  "export const Field=({label,children})=>React.createElement('section',{},label,children);",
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
            'export const syncOfflineParts=async()=>({});export const searchOfflineParts=async()=>[];':
          arg.path==='offlineRef'?
            'export const syncOfflineReferences=async()=>({});export const searchOfflineReferences=async()=>[];':
            'export const AdminShopCatalog=()=>null;',
        loader:'js',resolveDir:rootDir,
      }));
    },
  }],
});
const browser=await chromium.launch();
const pageErrors=[];
try{
  const page=await browser.newPage({serviceWorkers:'block'});
  page.on('pageerror',error=>{pageErrors.push(error.message);console.error('Shop browser error:',error.stack??error.message)});
  const idA='00000000-0000-4000-8000-000000000011';
  const idB='00000000-0000-4000-8000-000000000012';
  await page.route('**/__ci_shop_private_host',r=>r.fulfill({
    contentType:'text/html',
    body:'<!doctype html><meta charset="utf-8"><div id="root"></div>',
  }));
  await page.route('**/__ci_shop_private.mjs',r=>r.fulfill({
    contentType:'text/javascript',body:compiled.outputFiles[0].text,
  }));
  await page.goto(BASE+'/__ci_shop_private_host');
  await page.evaluate(({idA,idB})=>{
    window.__ciActor='A';window.__ciToken='token-A';window.__ciScreen='cart';
    const aCart=Object.fromEntries([[idA,1],...Array.from({length:50},(_,i)=>['zz-ci-old-'+String(i).padStart(2,'0'),1])]);
    localStorage.setItem('traksos.cart.user.A',JSON.stringify(aCart));
    localStorage.setItem('traksos.cart.user.B',JSON.stringify({[idB]:1}));
    window.__ciOrders=[];window.__ciFailPost=true;
    window.__ciHoldASelection=true;
    window.__ciSelectionRequests=[];
    window.__ciGet=async path=>{
      if(path==='/api/shop?light=1')return {
        enabled:window.__ciShopClosed!==true,closedTitle:'Магазин скоро откроется',closedText:'История доступна',delivery:{pickup:true,pickupAddress:'CI',delivery:false,
          withMaster:true,deliveryPrice:0,deliveryNote:''},
      };
      if(path==='/api/orders')throw Error('Сеть недоступна для списка заявок');
      if(path==='/api/vehicles')return window.__ciVehicles??[];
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
        return {products:[{id:idB,name:'Деталь Б',price:12000,
          inStock:true,leadDays:1,hasPhoto:false}]};
      }
      if(path.startsWith('/api/shop/history?')){
        return {items:[{id:'B-order',number:'B',status:'new',statusName:'Новый',
          total:12000,delivery:'pickup',createdAt:'2026-11-24',
          items:[{productId:idB,name:'Деталь Б',qty:1}]}],hasMore:false};
      }
      throw Error('Unexpected GET '+path);
    };
    window.__ciPost=async(path,payload)=>{
      if(path!=='/api/shop/orders')throw Error('Unexpected POST '+path);
      window.__ciOrders.push(payload);
      if(window.__ciFailPost)throw Error('CI: network response lost');
      const id='00000000-0000-4000-8000-000000000022';
      if(window.__ciMalformedPost)return {id,status:'new'};
      // Match the real orderView acknowledgement, never just HTTP success.
      return {id,status:'new',delivery:payload.delivery,payment:payload.payment,
        orderId:payload.delivery==='master'?payload.orderId:null,
        vehicleId:payload.vehicleId,garageTrailerId:payload.garageTrailerId,
        items:payload.items.map(({productId,qty})=>({productId,qty,name:'Деталь Б',price:12000}))};
    };
  },{idA,idB});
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
    window.__ciActor='B';window.__ciToken='token-B';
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
  const submit=page.getByRole('button',{name:'Оформить заказ'});
  assert.equal(await submit.isDisabled(),true,'delivery not chosen');
  await page.getByRole('button',{name:/Самовывоз/}).click();
  assert.equal(await submit.isDisabled(),false);
  await submit.click();
  await page.getByText(/Сначала проверьте историю покупок/).waitFor();
  assert.equal(await submit.isDisabled(),true,
    'ambiguous POST must never auto-repeat');
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),1);
  await page.getByRole('button',{
    name:'Я проверил историю — разрешить новую отправку',
  }).click();
  await page.evaluate(()=>{window.__ciFailPost=false;window.__ciMalformedPost=true;});
  await submit.click();
  await page.getByText(/Сначала проверьте историю покупок/).waitFor();
  assert.equal(await submit.isDisabled(),true,'incomplete acknowledgement must not re-enable checkout');
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),2,'incomplete acknowledgement must not retry');
  assert.notEqual(await page.evaluate(()=>location.hash),'#/shop');
  assert.deepEqual(await page.evaluate(()=>JSON.parse(localStorage.getItem('traksos.cart.user.B'))),{[idB]:1});
  await page.getByRole('button',{
    name:'Я проверил историю — разрешить новую отправку',
  }).click();
  await page.evaluate(()=>{window.__ciMalformedPost=false;});
  await submit.click();
  await page.waitForFunction(()=>location.hash==='#/shop');
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),3);
  assert.deepEqual(await page.evaluate(()=>window.__ciOrders.map(o=>o.items[0].productId)),
    [idB,idB,idB]);
  await page.evaluate(()=>{
    window.__ciScreen='history';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByRole('heading',{name:'История покупок'}).waitFor();
  await page.getByText(/Заказ №B/).waitFor();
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
    window.__ciVehicle='ci-vehicle';window.__ciScreen='history';
    window.dispatchEvent(new Event('ci-screen-change'));
  });
  await page.getByText('Техника: Scania R440 2013').waitFor();
  assert.equal(await page.locator('a[href="#/garage/ci-vehicle"]').count(),1);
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
  assert.equal(await page.evaluate(()=>window.__ciOrders.length),3,'no new order on a closed shop route');
  assert.deepEqual(pageErrors,[],'Unhandled React errors in cart/history');
  console.log('PASS: real ShopCart/ShopHistory React, account A→B, stale selection, failed POST no auto-repeat');
}catch(error){
  if(pageErrors.length)console.error('Browser runtime errors:',pageErrors.join('; '));
  throw error;
}finally{await browser.close()}
