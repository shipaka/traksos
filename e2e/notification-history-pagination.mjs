// Actual notification history React component; deterministic private API stubs.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const endpoint='/api/me/notifications';
const stubs={
 '../api.ts':`
  export function get(path){return new Promise((resolve,reject)=>window.mock.gets.push({path,resolve,reject}));}
  export class ApiError extends Error{constructor(status,code,message){super(message);this.status=status;this.code=code;}}
  window.MockApiError=ApiError;
  export function post(path){return new Promise((resolve,reject)=>window.mock.posts.push({path,resolve,reject}));}
  export function getSessionEpoch(){return window.mock.epoch;}
  export function fmtTime(v){return String(v??'');}
  export function onEvent(fn){window.mock.listeners.push(fn);return ()=>{window.mock.listeners=window.mock.listeners.filter(x=>x!==fn);};}
 `,
 '../ui.tsx':`
  import React from 'react';
  export function Back(){return <a href="#/">Назад</a>;}
  export function Loading({error}){return <span role="status">{error??'Загрузка'}</span>;}
  export function go(path){window.mock.routes.push(path);}
  export function useMe(){return {me:{roles:window.mock.roles}};}
  export function useToast(){return text=>window.mock.toasts.push(text);}
 `
};
const b=await build({
 stdin:{sourcefile:'notification-history-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
   import React,{useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {NotificationHistory} from './web/src/screens/notificationHistory.tsx';
   window.mock={gets:[],posts:[],listeners:[],routes:[],roles:['courier'],epoch:0,toasts:[],readEvents:0};
   window.addEventListener('traksos:notifications-read',()=>window.mock.readEvents++);
   function App(){
     const [account,setAccount]=useState('a');
     window.switchAccount=next=>{window.mock.epoch++;setAccount(next);};
     return <NotificationHistory key={account}/>;
   }
   createRoot(document.getElementById('root')).render(<App/>);
 `},
 bundle:true,write:false,outdir:'e2e/.temporary-notification-build',platform:'browser',format:'iife',jsx:'automatic',
 plugins:[{name:'private-api-stubs',setup(p){
   p.onResolve({filter:/./},a=>{if(Object.hasOwn(stubs,a.path))return {path:a.path,namespace:'stub'};});
   p.onLoad({filter:/./,namespace:'stub'},a=>({contents:stubs[a.path],loader:a.path.endsWith('tsx')?'tsx':'js',resolveDir:process.cwd()}));
 }}]
});
const js=b.outputFiles.find(f=>f.path.endsWith('.js')||f.path==='<stdout>');
if(!js)throw Error('No client bundle');
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const notice=(id,title,read_at=null)=>({id,title,read_at,kind:'general',body:'Текст',created_at:'2026-11-25T00:00:00Z'});
try{
 const page=await browser.newPage({viewport:{width:390,height:844}});
 const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.setContent('<div id="root"></div>');
 await page.addScriptTag({content:js.text});
 const wait=(type,path,n)=>page.waitForFunction(([type,path,n])=>window.mock[type].filter(x=>x.path===path).length>=n,[type,path,n]);
 const settle=(type,path,i,value,fail=false)=>page.evaluate(([type,path,i,value,fail])=>{
   const x=window.mock[type].filter(x=>x.path===path)[i];
   if(!x)throw Error('Missing request '+path);
   fail?x.reject(Error(value)):x.resolve(value);
 },[type,path,i,value,fail]);
 const button=name=>page.getByRole('button',{name});
 const oldPath=endpoint+'?before=101';
 await wait('gets',endpoint,1);
 await settle('gets',endpoint,0,{unread:3,items:[notice(103,'Последнее'),notice(101,'Граница')],nextBefore:101});
 await button('Более старые').click();
 await wait('gets',oldPath,1);
 await settle('gets',oldPath,0,'offline',true);
 await button('Повторить загрузку уведомлений').waitFor();
 assert.equal(await page.getByText('Пока ничего').count(),0);
 await button('Повторить загрузку уведомлений').click();
 await wait('gets',oldPath,2);
 await settle('gets',oldPath,1,{unread:3,items:[notice(99,'Старое')],nextBefore:null});
 // Rapid repeated activation may not send a second write. Failed writes
 // remain unread, do not silently retry, and require another explicit click.
 const unreadOld=button(/Уведомление: Старое.*Не прочитано/);
 await unreadOld.evaluate(node=>{node.click();node.click();});
 await wait('posts',endpoint+'/99/read',1);
 assert.equal(await page.evaluate(path=>window.mock.posts.filter(x=>x.path===path).length,endpoint+'/99/read'),1);
 await settle('posts',endpoint+'/99/read',0,'write offline',true);
 await page.getByRole('alert').waitFor();
 await unreadOld.waitFor();
 assert.equal(await page.evaluate(path=>window.mock.posts.filter(x=>x.path===path).length,endpoint+'/99/read'),1);
 await unreadOld.click();
 await wait('posts',endpoint+'/99/read',2);
 await settle('posts',endpoint+'/99/read',1,{ok:true});
 await wait('gets',oldPath,3);
 await settle('gets',oldPath,2,{unread:2,items:[notice(99,'Старое','2026-11-25')],nextBefore:null});
 await button(/Уведомление: Старое.*Прочитано/).waitFor();
 await button('Прочитать все').evaluate(node=>{node.click();node.click();});
 await wait('posts',endpoint+'/read',1);
 assert.equal(await page.evaluate(path=>window.mock.posts.filter(x=>x.path===path).length,endpoint+'/read'),1);
 await settle('posts',endpoint+'/read',0,{ok:true});
 await wait('gets',oldPath,4);
 await settle('gets',oldPath,3,{unread:0,items:[notice(99,'Старое','2026-11-25')],nextBefore:null});
 await button('Более новые').click();
 await wait('gets',endpoint,2);
 await page.evaluate(()=>{
   for(const type of ['announcement','support','order_status','announcement'])
     window.mock.listeners.forEach(fn=>fn({type}));
 });
 // The pending page read must survive multiple debounce windows.
 await page.waitForTimeout(350);
 await page.evaluate(()=>window.mock.listeners.forEach(fn=>fn({type:'support'})));
 await page.waitForTimeout(350);
 assert.equal(await page.evaluate(path=>window.mock.gets.filter(x=>x.path===path).length,endpoint),2);
 await settle('gets',endpoint,1,{unread:0,items:[notice(100,'Промежуточный ответ')],nextBefore:null});
 await wait('gets',endpoint,3);
 const intermediate=button(/Уведомление: Промежуточный ответ/);
 await intermediate.waitFor();
 assert.equal(await intermediate.isDisabled(),true,'Refreshing snapshot permitted stale action');
 await page.getByRole('status').getByText('Обновляем уведомления…').waitFor();
 assert.equal(await page.evaluate(path=>window.mock.gets.filter(x=>x.path===path).length,endpoint),3);
 await settle('gets',endpoint,2,{unread:1,items:[notice(104,'Свежий ответ')],nextBefore:null});
 await button(/Уведомление: Свежий ответ/).waitFor();
 assert.equal(await intermediate.count(),0);
 await page.evaluate(()=>window.mock.listeners.forEach(fn=>fn({type:'connection_restored'})));
 await wait('gets',endpoint,4);
 await page.evaluate(()=>window.switchAccount('b'));
 await wait('gets',endpoint,5);
 await settle('gets',endpoint,4,{unread:0,items:[notice(201,'Другой аккаунт','2026-11-25')],nextBefore:null});
 await button(/Уведомление: Другой аккаунт/).waitFor();
 await settle('gets',endpoint,3,{unread:1,items:[notice(105,'Чужой ответ')],nextBefore:null});
 assert.equal(await button(/Уведомление: Чужой ответ/).count(),0);
 assert.equal(await button(/Уведомление: Промежуточный ответ/).count(),0);
 assert.equal(await page.getByText('Другой аккаунт',{exact:true}).count(),1);
 await page.evaluate(()=>window.switchAccount('courier'));
 await wait('gets',endpoint,6);
 await settle('gets',endpoint,5,{unread:0,items:[{...notice(301,'Назначена доставка','2026-11-25'),kind:'shop',data:{shopOrderId:'shop-A',courierDeliveryId:'delivery-A'}}],nextBefore:null});
 await button(/Уведомление: Назначена доставка/).click();
 await wait('gets','/api/courier/jobs/delivery-A',1);
 await settle('gets','/api/courier/jobs/delivery-A',0,{id:'delivery-A',shopOrderId:'shop-A'});
 await page.waitForFunction(()=>window.mock.routes.includes('courier/jobs/delivery-A'));
 assert.deepEqual(errors,[]);
 console.log('notification history pagination: PASS');
 await page.close();
 for(const [width,height] of [[320,568],[390,844],[568,320],[1440,900]]){
  const p=await browser.newPage({viewport:{width,height}});
  const failures=[];p.on('pageerror',e=>failures.push(e.message));
  await p.setContent('<div id="root"></div>');await p.addScriptTag({content:js.text});
  const btn=n=>p.getByRole('button',{name:n});
  const activate=async button=>{
    // locator.press does not wait for a disabled button to become enabled.
    // Wait for the acknowledged recovery GET before exercising keyboard input.
    const existsAndEnabled=button.and(p.locator('button:enabled'));
    await existsAndEnabled.waitFor();
    await existsAndEnabled.press('Enter');
  };

  const count=(type,path)=>p.evaluate(([t,k])=>window.mock[t].filter(x=>x.path===k).length,[type,path]);
  const settle=async (type,path,value,err)=>{await p.waitForFunction(([t,k])=>window.mock[t].some(x=>x.path===k&&!x.done),[type,path]);await p.evaluate(([t,k,v,e])=>{
    const row=window.mock[t].find(x=>x.path===k&&!x.done);row.done=true;
    if(e)row.reject(new window.MockApiError(e[0],e[1],e[2]));else row.resolve(v);
  },[type,path,value,err]);};
  const sameTitle='Заявка обновлена';
  const stamped=[{...notice(2,sameTitle),body:'Номер 101'},{...notice(1,sameTitle,'2026-11-25'),body:'Номер 102'}];
  await settle('gets',endpoint,{unread:2,items:stamped,nextBefore:1});
  const a=btn(/Не прочитано.*Номер 101/),z=btn(/Прочитано.*Номер 102/),bulk=btn(/Прочитать все/);
  await a.waitFor();await z.waitFor();
  assert.ok(await a.getByText('Не прочитано',{exact:false}).isVisible());
  assert.ok(await z.getByText('Прочитано',{exact:false}).isVisible());
  assert.match(await bulk.innerText(),/2/);
  await p.getByText(/Время местное, по настройкам устройства/).waitFor();
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await p.getByText(/Действия станут доступны после проверки/).waitFor();
  assert.ok(await a.isDisabled());
  await settle('gets',endpoint,null,[503,'service_unavailable','Временно недоступно']);
  await p.getByText('Последний полученный список, сейчас только для просмотра.').waitFor();
  assert.ok(await a.isDisabled());assert.ok(await bulk.isDisabled());
  let n=await count('posts',endpoint+'/read');
  await activate(btn('Повторить загрузку уведомлений'));
  await settle('gets',endpoint,{unread:2,items:stamped,nextBefore:1});
  await activate(bulk);
  await p.getByText('Отмечаем все уведомления…',{exact:true}).waitFor();
  await settle('posts',endpoint+'/read',null,[503,'service_unavailable','Ответ потерян']);
  const allRead=stamped.map(x=>({...x,read_at:'2026-11-25'}));
  await settle('gets',endpoint,{unread:0,items:allRead,nextBefore:1});
  await p.getByText('Повторная проверка: непрочитанных нет.',{exact:true}).waitFor();
  assert.equal(await count('posts',endpoint+'/read'),n+1);assert.ok(await bulk.isDisabled());
  await activate(btn('Более старые'));
  await settle('gets',endpoint+'?before=1',{unread:0,items:[],nextBefore:null});
  await p.getByText('Более старых уведомлений нет. Вернитесь к более новым.',{exact:true}).waitFor();
  await activate(btn('Более новые'));
  await settle('gets',endpoint,{unread:2,items:stamped,nextBefore:1});
  await activate(a);assert.equal(await a.getAttribute('aria-busy'),'true');
  await a.getByText('Отмечаем прочитанным…',{exact:true}).waitFor();
  await settle('posts',endpoint+'/2/read',null,[503,'service_unavailable','Нет подтверждения']);
  await p.getByText(/Не удалось отметить уведомление прочитанным/).waitFor();
  await p.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await settle('gets',endpoint,null,[403,'forbidden','Доступ изменился']);
  await p.getByText('Доступ изменился',{exact:true}).waitFor();await a.waitFor({state:'hidden'});
  assert.equal(await z.count(),0);assert.deepEqual(failures,[]);
  console.log('PASS notifications status, stale-read lock, single reconcile, empty cursor and access loss',width,height);
  await p.close();
 }

 // Send the read separately; until our fixture releases the request no response is possible.
 for(const [width,height] of [[320,568],[568,320],[390,844],[1440,900]]){
  const examples=[
   {roles:['moderator'],payload:{caseId:'case-new'},expected:'admin/case/case-new',outcome:'success'},
   {roles:['admin'],payload:{caseId:'case-escalated',orderId:'road-order'},expected:'admin/case/case-escalated',outcome:'failure'},
   {roles:['client'],payload:{caseId:'case-unavailable',orderId:'road-order'},expected:null},
   {roles:['client'],payload:{handoffId:'ecu-quote'},expected:'ecu-handoff/ecu-quote',outcome:'old-account'},
   {roles:['driver'],payload:{orderId:'road-order'},expected:'order/road-order',alreadyRead:true},
   {roles:['driver'],payload:{claimId:'claim-good'},expected:'warranty/claim-good',alreadyRead:true},
   {roles:['service'],kind:'verification',title:'Сервис проверен',payload:{serviceVerification:'approved'},expected:'base/me',outcome:'success'},
   {roles:['service','master'],kind:'verification',title:'Проверка не пройдена',payload:{serviceVerification:'rejected'},expected:'base/me',outcome:'failure'},
   {roles:['service','master'],kind:'verification',title:'Сервис проверен',body:'СТО одобрена для работы. Публичная карта требует отдельной проверки адреса и вашего согласия.',payload:{},expected:'base/me',alreadyRead:true},
   {roles:['service'],kind:'verification',title:'Проверка не пройдена',body:'Напишите в поддержку',payload:{},expected:'base/me',alreadyRead:true},
   {roles:['service','master'],kind:'verification',title:'Проверка не пройдена',body:'Напишите в поддержку',payload:{},expected:null,denied:'Не удалось определить вид старой проверки.'},
   {roles:['master'],kind:'verification',title:'Проверка не пройдена',body:'Напишите в поддержку',payload:{},expected:'work/docs',alreadyRead:true},
   {roles:['service','master'],kind:'verification',title:'Переснимите фото',payload:{},expected:'work/docs',alreadyRead:true},
   {roles:['client'],kind:'verification',title:'Сервис проверен',payload:{serviceVerification:'approved'},expected:null,denied:'Карточка проверки СТО недоступна в вашем кабинете.'},
  ];
  for(const [i,t] of examples.entries()){
   const p=await browser.newPage({viewport:{width,height}});
   const failures=[];p.on('pageerror',e=>failures.push(e.message));
   try{
    await p.setContent('<div id="root"></div>');await p.addScriptTag({content:js.text});
    const id=800+i;
    await p.waitForFunction(()=>window.mock.gets.length===1);
    await p.evaluate(({roles,items})=>{
     window.mock.roles=roles;
     window.mock.gets[0].resolve({unread:1,items,nextBefore:null});
    },{roles:t.roles,items:[{...notice(id,t.title??'Учебное уведомление',t.alreadyRead?'2026-11-25':null),kind:t.kind??'general',body:t.body??'Текст',data:t.payload}]});
    const button=p.getByRole('button',{name:new RegExp(t.title??'Учебное уведомление')});
    await button.waitFor();
    assert.ok(await button.isEnabled());
    await button.evaluate(e=>{e.click();e.click();});
    if(!t.expected){
     await p.getByRole('alert').getByText(t.denied??'Дело модерации недоступно в вашем кабинете.',{exact:false}).waitFor();
     assert.deepEqual(await p.evaluate(()=>[window.mock.routes,window.mock.posts]),[[],[]]);
    }else{
     await p.waitForFunction(path=>window.mock.routes[0]===path,t.expected);
     const state=()=>p.evaluate(()=>({routes:window.mock.routes,posts:window.mock.posts.map(x=>x.path),toasts:window.mock.toasts,readEvents:window.mock.readEvents}));
     assert.deepEqual(await state(),{routes:[t.expected],posts:t.alreadyRead?[]:[endpoint+'/'+id+'/read'],toasts:[],readEvents:0});
     if(!t.alreadyRead){
      await p.evaluate(outcome=>{
       const pending=window.mock.posts[0];
       if(outcome==='old-account')window.switchAccount('after');
       if(outcome==='success')pending.resolve({ok:true});
       else pending.reject(new window.MockApiError(503,'service_unavailable','Учебный потерянный ответ'));
      },t.outcome);
      if(t.outcome==='success')await p.waitForFunction(()=>window.mock.readEvents===1);
      if(t.outcome==='failure')await p.waitForFunction(()=>window.mock.toasts.length===1);
      if(t.outcome==='old-account'){
       await p.waitForFunction(()=>window.mock.gets.length===2);
       const after=await state();
       assert.deepEqual(after.toasts,[]);
       assert.equal(after.readEvents,0);
      }
     }
    }
    assert.deepEqual(failures,[]);
    console.log('PASS notification exact destination',width,height,t.expected??'role denied');
   }finally{await p.close();}
  }
 }
}finally{await browser.close();}

// Also enter the actual built case and ECU screens with a held acknowledgement.
await import('./notification-destination-in-app-20261212.mjs');

await import('./notification-target-return-20261213.mjs');
