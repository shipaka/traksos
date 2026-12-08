// Isolated real React/Chromium regression of courier workspace network recovery
// and private per-order state. It never calls the production server or courier API.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const apiStub=`
  export class ApiError extends Error {}
  export function onEvent() { return () => {}; }
  export function get(path){
    const mock=window.__courierMock;
    return new Promise((resolve,reject)=>{
      mock.pending.push({path,resolve,reject});
      mock.requests.push(path);
    });
  }
  export function put(path,body){ window.__courierMock.posts.push({path,body});return Promise.resolve({ok:true});}
  export function post(path,body){ window.__courierMock.posts.push({path,body});return path.endsWith('/verify')&&window.__courierMock.rejectVerify?Promise.reject(Error('wrong code')):Promise.resolve({ok:true});}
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
  await page.getByRole('link',{name:'Открыть навигацию к получателю'}).waitFor();
  const code=page.getByRole('textbox',{name:'Шестизначный код вручения'});
  await code.fill('123456');
  await change('delivery','B');
  await pending('/api/courier/jobs/B',1);
  await respond('/api/courier/jobs/B',0,makeJob('B',222));
  await page.getByText('Тестовый адрес B').waitFor();
  if((await code.inputValue())!=='')throw Error('Code from job A leaked to B');
  if(await page.getByText('Тестовый адрес A').count())
    throw Error('Private address from A remained visible in B');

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
    await page.getByRole('link',{name:'Общая поддержка TrakSOS'}).waitFor();
  }
  await change('delivery','cancelled');
  await pending('/api/courier/jobs/cancelled',1);
  await respond('/api/courier/jobs/cancelled',0,makeJob('cancelled',334,'cancelled'));
  await page.getByText('Доставка отменена',{exact:true}).waitFor();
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
  if(await page.locator('.courier-overview').getByText('105',{exact:true}).count()!==2)
    throw Error('Mobile dashboard counts only preview rows');
  await page.getByText('Ещё остановки · 104',{exact:false}).waitFor();
  await change('pc','E','courier-three');
  await pending(active,6);
  await respond(active,5,response('active',1,105,preview,525));
  await page.locator('.courier-pc-stats').getByText('525',{exact:true}).waitFor();
  if(await page.locator('.courier-pc-stats').getByText('105',{exact:true}).count()!==2)
    throw Error('Desktop dashboard counts only preview rows');
  await page.getByText('Все активные доставки · 105',{exact:true}).waitFor();
  await change('pc','E','courier-four');
  await pending(active,7);
  await respond(active,6,'offline',true);
  await page.getByText('Не удалось загрузить рейсы.',{exact:false}).waitFor();
  if(await page.locator('.courier-pc-stats').getByText('525',{exact:true}).count())
    throw Error('Failed dashboard read exposes stale totals');
  if(await page.getByText('Тестовый адрес preview-0',{exact:true}).count())
    throw Error('Failed dashboard read exposes former courier address');
  if(errors.length)throw Error('React runtime errors: '+errors.join('; '));
  if((await page.evaluate(()=>window.__courierMock.posts.length))!==0)
    throw Error('Read-only test unexpectedly wrote delivery status or code');
  // A wrong code can decrement the server counter even though POST failed.
  await page.evaluate(()=>{window.__courierMock.rejectVerify=true;location.hash='#/courier/jobs/zero';});
  await change('delivery','zero','courier-four');
  const zeroPath='/api/courier/jobs/zero';
  await pending(zeroPath,1);
  await respond(zeroPath,0,{...makeJob('zero',444),codeAttemptsRemaining:1});
  await code.fill('123456');
  await page.getByRole('button',{name:'Проверить код вручения'}).click();
  await pending(zeroPath,2);
  if(!await code.isDisabled())throw Error('Second verify was possible before refreshed server count');
  await respond(zeroPath,1,{...makeJob('zero',444),codeAttemptsRemaining:0});
  await page.getByText(/Попытки исчерпаны/).waitFor();
  if(!await code.isDisabled()||await code.inputValue()!=='')throw Error('Exhausted code remains editable');
  if(await page.getByRole('link',{name:'Связаться с поддержкой по доставке'}).getAttribute('href')!=='#/support/new?delivery=zero')throw Error('No delivery support context');
  if(await page.evaluate(()=>window.__courierMock.posts.filter(p=>p.path.endsWith('/verify')).length)!==1)throw Error('Wrong code was repeated');
  // Return from a filtered history result without putting the query in the URL.
  await page.evaluate(()=>{location.hash='#/courier/jobs';});
  await change('jobs','zero','courier-five');
  await pending(active,8);
  await respond(active,7,response('active',1,0,[]));
  await page.getByRole('button',{name:'История',exact:true}).click();
  await pending(history,2);
  await respond(history,1,response('history',1,1,[makeJob('restore',42,'received')]));
  await page.getByRole('searchbox',{name:'Номер заказа'}).fill('42');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  await pending(search,2);
  await respond(search,1,response('history',1,1,[makeJob('restore',42,'received')]));
  await page.getByRole('link',{name:/Открыть доставку/}).click();
  await page.waitForFunction(()=>location.hash==='#/courier/jobs/restore');
  await change('delivery','restore','courier-five');
  await pending('/api/courier/jobs/restore',1);
  await respond('/api/courier/jobs/restore',0,makeJob('restore',42,'received'));
  await page.getByRole('link',{name:/К моим доставкам/}).click();
  await page.waitForFunction(()=>location.hash==='#/courier/jobs');
  await change('jobs','restore','courier-five');
  await pending(search,3);
  await respond(search,2,response('history',1,1,[makeJob('restore',42,'received')]));
  await page.getByText('Доставка №42',{exact:true}).waitFor();
  if(await page.getByRole('searchbox',{name:'Номер заказа'}).inputValue()!=='42')throw Error('History query not restored');
  if(await page.getByRole('button',{name:'История',exact:true}).getAttribute('aria-pressed')!=='true')throw Error('History tab not restored');
  await page.waitForFunction(()=>document.activeElement?.dataset.listReturnRow==='courier:restore');
  if(errors.length)throw Error('React runtime errors: '+errors.join('; '));
  console.log('PASS courier offline recovery, stale GET isolation, input reset, privacy, wrong code and history return');
}finally{await browser.close();}
