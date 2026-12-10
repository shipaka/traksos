// Actual notification history React component; deterministic private API stubs.
import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
const endpoint='/api/me/notifications';
const stubs={
 '../api.ts':`
  export function get(path){return new Promise((resolve,reject)=>window.mock.gets.push({path,resolve,reject:error=>reject(typeof error.status==='number'?new ApiError(error.status,error.code,error.message):error)}));}
  export function post(path){return new Promise((resolve,reject)=>window.mock.posts.push({path,resolve,reject}));}
  export class ApiError extends Error {constructor(status,code,message){super(message);this.status=status;this.code=code;}}
  export function getSessionEpoch(){return window.mock.epoch??0;}
  export function fmtTime(v){return String(v??'');}
  export function onEvent(fn){window.mock.listeners.push(fn);return ()=>{window.mock.listeners=window.mock.listeners.filter(x=>x!==fn);};}
 `,
 '../ui.tsx':`
  import React from 'react';
  export function Back(){return <a href="#/">Назад</a>;}
  export function Loading({error}){return <span role="status">{error??'Загрузка'}</span>;}
  export function go(path){window.mock.routes.push(path);}
  export function useMe(){return {me:{id:window.mock.account,roles:window.mock.roles??['client']},mode:'client'};}
  export function useToast(){return value=>window.mock.toasts.push(value);}
 `
};
const b=await build({
 stdin:{sourcefile:'notification-history-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:`
   import React,{useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {NotificationHistory} from './web/src/screens/notificationHistory.tsx';
   window.mock={gets:[],posts:[],listeners:[],routes:[],toasts:[],epoch:0};
   function App(){
     const [account,setAccount]=useState('a');
     window.mock.account=account;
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
const browser=await chromium.launch();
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
   if(fail&&typeof value==='object'){
     const err=new Error(value.message);err.status=value.status;err.code=value.code;
     // Construct the exported stub error through the rejected promise wrapper below.
     x.reject(err);
   }else fail?x.reject(Error(value)):x.resolve(value);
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
 await button('Отметить все непрочитанные · 2').evaluate(node=>{node.click();node.click();});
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
 await page.getByRole('status').getByText(/Обновляем уведомления/).waitFor();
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
 // Preserve the last confirmed snapshot on 503 but never on 403.
 await page.evaluate(()=>window.mock.listeners.forEach(fn=>fn({type:'support'})));
 await wait('gets',endpoint,6);
 await settle('gets',endpoint,5,{status:503,code:'unavailable',message:'Сбой'},true);
 await page.getByText(/Показан последний полученный список/).waitFor();
 await button(/Уведомление: Другой аккаунт/).waitFor();
 await button('Повторить загрузку уведомлений').click();
 await wait('gets',endpoint,7);
 await settle('gets',endpoint,6,{status:403,code:'forbidden',message:'Нет доступа'},true);
 await button('Повторить загрузку уведомлений').waitFor();
 assert.equal(await button(/Уведомление: Другой аккаунт/).count(),0);
 await button('Повторить загрузку уведомлений').click();
 await wait('gets',endpoint,8);
 await settle('gets',endpoint,7,{unread:2,items:[{...notice(202,'Одинаковый'),body:'Номер 1'},{...notice(203,'Одинаковый'),body:'Номер 2'}],nextBefore:202});
 await button(/Уведомление: Одинаковый.*Номер 1/).waitFor();
 await button(/Уведомление: Одинаковый.*Номер 2/).waitFor();
 await button('Отметить все непрочитанные · 2').click();
 await wait('posts',endpoint+'/read',2);
 await page.getByText('Отмечаем все уведомления прочитанными…',{exact:true}).waitFor();
 await settle('posts',endpoint+'/read',1,'lost response',true);
 await wait('gets',endpoint,9);
 await settle('gets',endpoint,8,{unread:0,items:[notice(202,'Проверено','2026-12-09')],nextBefore:202});
 await page.getByText('Повторная проверка: непрочитанных уведомлений нет.',{exact:true}).waitFor();
 await button('Более старые').click();
 await wait('gets',endpoint+'?before=202',1);
 await settle('gets',endpoint+'?before=202',0,{unread:0,items:[],nextBefore:null});
 await page.getByText(/Более старых уведомлений не осталось/).waitFor();
 // Real route must be requested before the read response settles.
 await page.evaluate(()=>{window.mock.roles=['moderator'];window.switchAccount('c');});
 await wait('gets',endpoint,10);
 await settle('gets',endpoint,9,{unread:1,items:[{...notice(300,'Срочное дело'),data:{caseId:'case-1',orderId:'order-1'}}],nextBefore:null});
 await button(/Уведомление: Срочное дело/).click();
 await wait('posts',endpoint+'/300/read',1);
 assert.equal(await page.evaluate(()=>window.mock.routes.at(-1)),'admin/case/case-1');
 await settle('posts',endpoint+'/300/read',0,'offline',true);
 await page.waitForFunction(()=>window.mock.toasts.some(x=>x.includes('Не удалось отметить')));
 await page.evaluate(()=>{window.mock.roles=['courier'];window.switchAccount('courier');});
 await wait('gets',endpoint,11);
 await settle('gets',endpoint,10,{unread:0,items:[{...notice(301,'Назначена доставка','2026-11-25'),kind:'shop',data:{shopOrderId:'shop-A',courierDeliveryId:'delivery-A'}}],nextBefore:null});
 await button(/Уведомление: Назначена доставка/).click();
 await wait('gets','/api/courier/jobs/delivery-A',1);
 await settle('gets','/api/courier/jobs/delivery-A',0,{id:'delivery-A',shopOrderId:'shop-A'});
 await page.waitForFunction(()=>window.mock.routes.includes('courier/jobs/delivery-A'));
 await page.evaluate(()=>{window.mock.roles=['client'];window.switchAccount('buyer');});
 await wait('gets',endpoint,12);
 await settle('gets',endpoint,11,{unread:1,items:[{...notice(302,'Покупка'),kind:'shop',data:{shopOrderId:'shop-B'}}],nextBefore:null});
 await button(/Уведомление: Покупка/).click();
 await wait('posts',endpoint+'/302/read',1);
 assert.equal(await page.evaluate(()=>window.mock.routes.at(-1)),'shop-notice/shop-B');
 await settle('posts',endpoint+'/302/read',0,{ok:true});
 assert.deepEqual(errors,[]);
 console.log('notification history pagination: PASS');
}finally{await browser.close();}
