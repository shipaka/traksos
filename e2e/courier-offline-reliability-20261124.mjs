// Isolated real React/Chromium regression of courier workspace network recovery
// and private per-order state. It never calls the production server or courier API.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const apiStub=`
  export class ApiError extends Error {}
  export function getSessionEpoch(){return 0;}
  const listeners=new Set();
  window.__emitCourierFixture=(event)=>listeners.forEach(listener=>listener(event));
  export function onEvent(listener) { listeners.add(listener);return () => listeners.delete(listener); }
  export function get(path){
    const mock=window.__courierMock;
    return new Promise((resolve,reject)=>{
      mock.pending.push({path,resolve,reject});
      mock.requests.push(path);
    });
  }
  export function put(path,body){ window.__courierMock.posts.push({path,body});return Promise.resolve({ok:true});}
  export function post(path,body){ window.__courierMock.posts.push({path,body});return Promise.resolve({ok:true});}
`;
const stubs={
  '../api.ts':apiStub, './api.ts':apiStub,
  './dict.ts':"export const BRANDS=[]; export const MODELS={}; export const YEARS=[];",
  './screens/offers.tsx':"export function reportApiError(){}",
  './courierApproved20261120.css':'',
  './approvedPcCourier20261120.css':'',
};
const bundle=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {MeCtx} from './web/src/ui.tsx';
      import {CourierDesk,CourierDelivery} from './web/src/screens/courier.tsx';
      import {ApprovedPcCourier} from './web/src/screens/approvedPcCourier20261120.tsx';
      window.__courierMock={pending:[],requests:[],posts:[]};
      function Test(){
        const [view,setView]=useState({section:'desk',id:'A',user:'courier-one'});
        window.__switchCourierView=setView;
        const me={id:view.user,roles:['courier'],owner_id:null};
        return React.createElement(MeCtx.Provider,{
          value:{me,mode:'courier',reload:async()=>{},setMode:()=>{}}
        },view.section==='pc'?React.createElement(ApprovedPcCourier):view.section==='desk'||view.section==='jobs'
            ?React.createElement(CourierDesk,{section:view.section==='jobs'?'jobs':'home'})
            :React.createElement(CourierDelivery,{id:view.id}));
      }
      createRoot(document.getElementById('root')).render(React.createElement(Test));
    `,
    resolveDir:process.cwd(),sourcefile:'courier-offline-entry.tsx',loader:'tsx'
  },
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{
    name:'courier-api-and-style-isolation',
    setup(b){
      b.onResolve({filter:/./},args=>{
        if(Object.hasOwn(stubs,args.path))return {path:args.path,namespace:'courier-stub'};
      });
      b.onLoad({filter:/./,namespace:'courier-stub'},args=>({
        contents:stubs[args.path],loader:args.path.endsWith('.tsx')?'tsx':'js',
      }));
    }
  }]
});

const makeJob=(id,orderNumber,status='arrived')=>({
  id,shopOrderId:'test-shop-'+id,orderNumber,status,
  items:[{productId:'part-'+id,name:'Учебная деталь '+id,qty:1}],
  deliveryAddress:'Тестовый адрес '+id,codeVerified:status==='code_verified',
  receivedAt:null,updatedAt:'2026-11-24T00:00:00Z',codeAttemptsRemaining:5,
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const pending=async(path,count)=>page.waitForFunction(([path,count])=>
    window.__courierMock.pending.filter(x=>x.path===path).length>=count,[path,count]);
  const respond=async(path,index,body,error=false)=>page.evaluate(([path,index,body,error])=>{
    const request=window.__courierMock.pending.filter(x=>x.path===path)[index];
    if(!request)throw Error('No recorded request '+path+' #'+index);
    if(error)request.reject(Error(String(body)));else request.resolve(body);
  },[path,index,body,error]);
  const change=async(section,id,user='courier-one')=>
    page.evaluate(v=>window.__switchCourierView(v),{section,id,user});

  const qp=(view,page,q='')=>'/api/courier/jobs/page?'+new URLSearchParams({view,page:String(page),q});
  const response=(view,page,total,items,totalUnits=total)=>({view,page,pageSize:30,total,totalUnits,items});
  const active=qp('active',1);
  await pending('/api/courier/presence',1);
  await pending(active,1);
  await respond('/api/courier/presence',0,'offline',true);
  await respond(active,0,'offline',true);
  await page.getByText('Не удалось проверить статус линии').waitFor();
  await page.getByText('Не удалось загрузить доставки').waitFor();

  const presenceRetry=page.locator('.courier-presence-error button');
  await presenceRetry.click();
  await pending('/api/courier/presence',2);
  await respond('/api/courier/presence',1,{online:true});
  await page.getByText('На линии',{exact:true}).waitFor();
  const jobsRetry=page.getByRole('button',{name:'Повторить',exact:true});
  await jobsRetry.click();
  await pending(active,2);
  await respond(active,1,response('active',1,0,[]));
  await page.getByText('Назначенных доставок нет').waitFor();

  // Same React component is reused when the URL changes to another delivery.
  await change('delivery','A');
  await pending('/api/courier/jobs/A',1);
  await respond('/api/courier/jobs/A',0,makeJob('A',111));
  await page.getByText('Тестовый адрес A').waitFor();
  const route=page.getByRole('link',{name:'Открыть навигацию к получателю'});
  await route.waitFor();
  if(!new URL(await route.getAttribute('href')).searchParams.has('rtext'))throw Error('Delivery navigation is only address search');
  if(!new URL(await page.getByRole('link',{name:'Показать адрес',exact:true}).getAttribute('href')).searchParams.has('text'))throw Error('Separate address search missing');
  await page.getByRole('button',{name:'Скопировать адрес',exact:true}).waitFor();
  const code=page.getByRole('textbox',{name:'Шестизначный код вручения'});
  await code.fill('123456');
  await change('delivery','B');
  await pending('/api/courier/jobs/B',1);
  await respond('/api/courier/jobs/B',0,makeJob('B',222));
  await page.getByText('Тестовый адрес B').waitFor();
  if((await code.inputValue())!=='')throw Error('Code from job A leaked to B');
  if(await page.getByText('Тестовый адрес A').count())
    throw Error('Private address from A remained visible in B');

  // Offline event immediately marks cached address and disables delivery writes.
  await page.evaluate(()=>window.dispatchEvent(new Event('offline')));
  await page.getByText(/Адрес и статус на момент последней загрузки/).waitFor();
  if(await page.getByRole('link',{name:'Открыть навигацию к получателю'}).count())
    throw Error('Stale address still offers navigation');
  if(!await page.getByRole('button',{name:'Проверить код вручения'}).isDisabled())
    throw Error('Offline delivery write enabled');
  await page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await pending('/api/courier/jobs/B',2);
  await respond('/api/courier/jobs/B',1,makeJob('B',222));
  await page.getByRole('link',{name:'Открыть навигацию к получателю'}).waitFor();
  // A stale refresh failure must hide cached delivery details until retry.
  await change('delivery','C');
  await pending('/api/courier/jobs/C',1);
  await respond('/api/courier/jobs/C',0,makeJob('C',333,'code_verified'));
  await page.getByText('Тестовый адрес C').waitFor();
  await page.getByRole('button',{name:'Обновить статус'}).click();
  await pending('/api/courier/jobs/C',2);
  await respond('/api/courier/jobs/C',1,'offline-after-success',true);
  await page.getByText('Не удалось обновить назначенную доставку').waitFor();
  if(await page.getByText('Тестовый адрес C').count())
    throw Error('Cached private address visible after failed refresh');
  await page.getByRole('button',{name:'Повторить загрузку'}).click();
  await pending('/api/courier/jobs/C',3);
  await respond('/api/courier/jobs/C',2,{...makeJob('C',333,'received'),receivedAt:'2026-11-24T10:15:00Z'});
  await page.getByText('Вручение подтверждено покупателем').waitFor();
  await page.getByText(/Получено:.*24\.11\.2026.*13:15.*МСК/).waitFor();
  for(const width of [320,1440]){
    await page.setViewportSize({width,height:844});
    if(await page.getByRole('link',{name:'Открыть навигацию к получателю'}).count())
      throw Error('Closed delivery still offers navigation at '+width);
    await page.getByText('Тестовый адрес C').waitFor();
    await page.getByRole('link',{name:'Связаться с поддержкой по доставке'}).waitFor();
  }
  await change('delivery','cancelled');
  await pending('/api/courier/jobs/cancelled',1);
  await respond('/api/courier/jobs/cancelled',0,makeJob('cancelled',334,'cancelled'));
  await page.getByText('Доставка отменена',{exact:true}).waitFor();
  if(await page.locator('.courier-progress').getByText('Вручено',{exact:true}).count())
    throw Error('Cancelled delivery advertises future receipt');
  await page.locator('.courier-progress').getByText('Отменено',{exact:true}).waitFor();
  if(await page.getByRole('link',{name:'Открыть навигацию к получателю'}).count())
    throw Error('Cancelled delivery still offers navigation');
  await page.setViewportSize({width:390,height:844});

  // Late A response must not overwrite D after a route switch.
  await change('delivery','D');
  await pending('/api/courier/jobs/D',1);
  await change('delivery','E');
  await pending('/api/courier/jobs/E',1);
  await respond('/api/courier/jobs/E',0,makeJob('E',555));
  await respond('/api/courier/jobs/D',0,makeJob('D',444));
  await page.getByText('Тестовый адрес E').waitFor();
  if(await page.getByText('Тестовый адрес D').count())
    throw Error('Late response for a previous job overwrote current job');

  // Switching the signed-in courier with the same URL re-fetches it and
  // never exposes old account's cached delivery address.
  await change('delivery','E','courier-two');
  await pending('/api/courier/jobs/E',2);
  if(await page.getByText('Тестовый адрес E').count())
    throw Error('Former courier address exposed during account switch');
  await respond('/api/courier/jobs/E',1,'forbidden',true);
  await page.getByText('Не удалось обновить назначенную доставку').waitFor();
  // Page and account changes must never let a late old page become current.
  await change('jobs','E','courier-two');
  const history=qp('history',1),second=qp('history',2);
  await pending(active,3);
  await respond(active,2,response('active',1,1,[makeJob('live',900)]));
  await page.getByText('Доставка №900',{exact:true}).waitFor();
  await page.getByText('1 ед. · Позиций: 1',{exact:true}).waitFor();
  await page.getByRole('button',{name:'История',exact:true}).click();
  await pending(history,1);
  await respond(history,0,response('history',1,105,
    Array.from({length:30},(_,i)=>makeJob('archive-'+i,1000+i,'received'))));
  await page.getByText('Найдено: 105 · страница 1 из 4',{exact:true}).waitFor();
  if(await page.getByText('Доставка №900',{exact:true}).count())throw Error('Active item leaked into history');
  await page.getByRole('button',{name:'Следующая страница'}).click();
  await pending(second,1);
  await page.getByRole('searchbox',{name:'Номер заказа'}).fill('42');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  const search=qp('history',1,'42');
  await pending(search,1);
  await respond(search,0,response('history',1,1,[makeJob('old',42,'received')]));
  await page.getByText('Доставка №42',{exact:true}).waitFor();
  await respond(second,0,response('history',2,105,[makeJob('stale',777,'received')]));
  await page.getByText('Найдено: 1 · страница 1 из 1',{exact:true}).waitFor();
  if(await page.getByText('Доставка №777',{exact:true}).count())throw Error('Late page replaced search');
  await change('jobs','E','courier-three');
  await pending(active,4);
  if(await page.getByText('Доставка №42',{exact:true}).count())throw Error('Previous courier history visible');
  await respond(active,3,response('active',1,0,[]));
  await page.getByText('Найдено: 0 · страница 1 из 1',{exact:true}).waitFor();
  const preview=Array.from({length:30},(_,i)=>makeJob('preview-'+i,2000+i,'assigned'));
  await change('desk','E','courier-three');
  await pending(active,5);
  await respond(active,4,response('active',1,105,preview,525));
  await page.locator('.courier-overview').getByText('525',{exact:true}).waitFor();
  if(await page.locator('.courier-overview a').filter({hasText:'Мои доставки'}).getByText('105',{exact:true}).count()!==1)
    throw Error('Mobile trip count must use the total, not the preview size');
  await page.getByText('Другие доставки · 104',{exact:false}).waitFor();
  await change('pc','E','courier-three');
  await pending(active,6);
  await respond(active,5,response('active',1,105,preview,525));
  await page.locator('.courier-pc-stats').getByText('525',{exact:true}).waitFor();
  if(await page.locator('.courier-pc-stats a').filter({hasText:'Активные рейсы'}).getByText('105',{exact:true}).count()!==1)
    throw Error('Desktop trip count must use the total, not the preview size');
  await page.getByText('Все активные доставки · 105',{exact:true}).waitFor();
  await change('pc','E','courier-four');
  await pending(active,7);
  await respond(active,6,'offline',true);
  await page.getByText('Не удалось загрузить рейсы.',{exact:false}).waitFor();
  if(await page.locator('.courier-pc-stats').getByText('525',{exact:true}).count())
    throw Error('Failed dashboard read exposes stale totals');
  if(await page.getByText('Тестовый адрес preview-0',{exact:true}).count())
    throw Error('Failed dashboard read exposes former courier address');
  // The socket's initial open can arrive during an explicit recovery read.
  // An actual reconnection must still verify the delivery after that first open.
  const isolated='/api/courier/jobs/FIRST-WS';
  await change('delivery','FIRST-WS','courier-four');
  await pending(isolated,1);
  await respond(isolated,0,'offline',true);
  const retry=page.getByRole('button',{name:'Повторить загрузку',exact:true});
  await retry.press('Enter');
  await pending(isolated,2);
  await page.evaluate(()=>{
    window.__emitCourierFixture({type:'connection_restored',reconnected:false});
    window.dispatchEvent(new CustomEvent('traksos-connection',{detail:{online:false}}));
    window.dispatchEvent(new CustomEvent('traksos-connection',{detail:{online:true}}));
  });
  await respond(isolated,1,'held retry got an ordinary HTTP failure',true);
  await retry.and(page.locator('[aria-disabled="false"]')).waitFor();
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('traksos-connection',{detail:{online:true}})));
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  if((await page.evaluate(p=>window.__courierMock.requests.filter(v=>v===p).length,isolated))!==2)
    throw Error('Initial WebSocket open duplicates the held delivery read');
  await page.evaluate(()=>window.__emitCourierFixture({type:'connection_restored',reconnected:true}));
  await pending(isolated,3);
  await respond(isolated,2,makeJob('FIRST-WS',4242));
  console.log('PASS first socket open does not duplicate held read; real reconnect still verifies delivery');
  if(errors.length)throw Error('React runtime errors: '+errors.join('; '));
  if((await page.evaluate(()=>window.__courierMock.posts.length))!==0)
    throw Error('Read-only test unexpectedly wrote delivery status or code');
  console.log('PASS courier offline recovery, stale GET isolation, input reset and privacy');
}finally{await browser.close();}

// Exact destination controls: separately isolated clipboard/share and auth races.
await import('./destination-action-stale-20261216.mjs');

// Full responsive cards use the built web bundle and an isolated read-only fixture.
await import('./partner-detail-retry-20261212.mjs');
