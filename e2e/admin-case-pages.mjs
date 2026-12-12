// Real AdminCaseCenter React screen with isolated synthetic API transport.
// No real customers, messages, payments or external requests.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium} from 'playwright';

const bundle=await build({
  stdin:{resolveDir:process.cwd(),sourcefile:'admin-case-pages-entry.tsx',loader:'tsx',contents:`
    import {useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {TestContext} from './web/src/ui.tsx';
    import {AdminCaseCenter} from './web/src/screens/adminCaseCenter.tsx';
    window.__caseMock={pending:[],epoch:0};
    function App(){
      const [id,setId]=useState('admin-A');
      window.__switchAdmin=next=>{window.__caseMock.epoch++;setId(next);};
      return <TestContext.Provider value={{me:{id,roles:['admin']}}}><AdminCaseCenter/></TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `},
  bundle:true,write:false,outdir:'admin-case-check',platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'isolated-admin-case-transport',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'case-stub'};
      if(a.path==='../api.ts')return {path:'api',namespace:'case-stub'};
    });
    b.onLoad({filter:/./,namespace:'case-stub'},a=>({resolveDir:process.cwd(),loader:'tsx',contents:{
      ui:`import {createContext,useContext} from 'react';export const TestContext=createContext({me:null});export const useMe=()=>useContext(TestContext);`,
      api:`export function get(path){return new Promise((resolve,reject)=>window.__caseMock.pending.push({path,resolve,reject,done:false}));}
      export function getSessionEpoch(){return window.__caseMock.epoch;}
      export function post(path,body){if(!path.endsWith('/notes'))throw new Error('Unexpected write');return new Promise((resolve,reject)=>window.__caseMock.pending.push({path,body,resolve,reject,done:false}));}
      export function fmtTime(v){return String(v);}
      export function rub(v){return String(v/100)+' ₽';}`
    }[a.path]}));
  }}],
});
const js=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const css=bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
const listRow=(id,number)=>({id,number,client_name:'Синтетический клиент '+id,
  vehicle_brand:'DAF',vehicle_plate:'ТЕСТ',opened_at:'2026-11-25',order_count:1,
  workshop_count:0,ecu_count:0,is_multi:false,has_active:true,moderated:false});
const listPage=(items,nextBefore=null)=>({items,nextBefore,hasMore:nextBefore!==null});
const history=(rootId,kind,items,nextBefore=null)=>({rootId,kind,items,nextBefore,hasMore:nextBefore!==null});
const detail=(id,number)=>({root_id:id,multi:true,case_number:null,
  stages:[{id,number,service:'electric',status:'working',client_id:'client-'+id,client_name:'Синтетический клиент',
    created_at:'2026-11-25',vehicle_id:'vehicle-'+id}],
  bookings:[{id:'linked-'+id,number:42,stage_no:null,center_name:'Тестовая СТО',status:'waiting_part',need:'electric',when_day:'2026-12-12',when_time:'12:00',accept_time:'17:45'}],
  vehicle:{id:'vehicle-'+id,brand:'DAF',model:'XF',plate:'ТЕСТ',owner_id:'client-'+id},
  ecu_referrals:[],moderation:[],events:[],chat:[],notes:[],payments:[],payouts:[],
  vehicle_history:[],vehicle_history_bookings:[]});
const listUrl=(q='',scope='all',before=null)=>'/api/admin/cases?'+new URLSearchParams({q,scope,limit:'100',...(before?{before}:{})});
const historyUrl=(id,kind,before=null)=>'/api/admin/cases/'+id+'/history?'+new URLSearchParams({kind,limit:'100',...(before?{before}:{})});
const event=(id,type,order_id='case-A')=>({id,type,order_id,created_at:'2026-11-25'});
const message=(id,body,order_id='case-A')=>({id,body,order_id,sender_name:'Тест',created_at:'2026-11-25'});
try{
 for(const [width,height,timezoneId] of [[320,568,'Europe/Moscow'],[390,844,'Asia/Yekaterinburg'],[568,320,'Europe/Moscow'],[1440,900,'Asia/Yekaterinburg']]){
  const page=await browser.newPage({viewport:{width,height},locale:'ru-RU',timezoneId,reducedMotion:'reduce'});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addStyleTag({content:'*,*::before,*::after{box-sizing:border-box} .note{color:#a9c6dc;font-size:12.5px}'});
  await page.addStyleTag({content:css});
  await page.addScriptTag({content:js});
  const wait=path=>page.waitForFunction(path=>window.__caseMock.pending.some(x=>x.path===path&&!x.done),path);
  const settle=async(path,value,failed=false)=>{
    await wait(path);
    await page.evaluate(({path,value,failed})=>{
      const r=window.__caseMock.pending.find(x=>x.path===path&&!x.done);
      r.done=true;failed?r.reject(new Error(value)):r.resolve(value);
    },{path,value,failed});
  };
  const btn=(name,scope=page)=>scope.getByRole('button',{name,exact:true});
  const row=(n)=>btn('Открыть заявку №'+n);
  const first=listUrl();
  const second=listUrl('','all','case-A');
  await settle(first,listPage([{...listRow('case-A',701),
    client_name:'ООО ТранспортноЛогистическоеПредприятиеСевероЗападногоРегиона',
    opened_at:'2026-12-11T20:30:00Z'}],'case-A'));
  await row(701).waitFor();
  const opening=row(701).locator('time');
  assert.equal(await opening.getAttribute('datetime'),'2026-12-11T20:30:00.000Z');
  assert.match(await opening.innerText(),/11\.12\.2026,?\s+23:30 МСК/);
  assert.ok(await row(701).evaluate(e=>{
    const row=e.getBoundingClientRect(), main=e.querySelector('.case-reg-entry-main').getBoundingClientRect();
    const badges=e.querySelector('.case-reg-entry-badges').getBoundingClientRect();
    return row.right<=innerWidth && main.right<=badges.left && badges.right<=row.right
      && e.scrollWidth<=e.clientWidth+1;
  }),'long name and status stay inside the card');
  await btn('Следующая страница').click();
  await wait(second);
  assert.equal(await row(701).count(),0,'Previous registry page leaked during loading');
  await settle(second,'Ошибка страницы реестра',true);
  const registryAlert=page.getByRole('alert').filter({hasText:'Ошибка страницы реестра'});
  await registryAlert.waitFor({state:'visible'});
  assert.equal(await row(701).count(),0,'Failed page must not expose previous registry rows');
  assert.equal(await btn('Следующая страница').isDisabled(),true);
  assert.equal(await btn('Предыдущая страница').isEnabled(),true);
  await btn('Повторить загрузку реестра',registryAlert).click();
  await settle(second,listPage([listRow('case-B',702)]));
  await row(702).waitFor();
  assert.equal(await btn('Следующая страница').isDisabled(),true);
  await btn('Обновить').click();
  await settle(second,listPage([listRow('case-B',702)]));
  await row(702).waitFor();
  assert.ok(await page.getByText('Страница 2',{exact:true}).isVisible());
  const retryDialog=page.getByRole('dialog',{name:'Подробности заявки'});
  const retryDetail=retryDialog.getByRole('button',{name:'Повторить загрузку обращения',exact:true});
  const busyDetail=retryDialog.getByRole('button',{name:'Подробности загружаются…',exact:true});
  const titleDetail=retryDialog.getByRole('heading',{name:/Заявка № 702/});
  const active=locator=>locator.evaluate(el=>document.activeElement===el);
  const detailB='/api/admin/cases/case-B';
  const reads=()=>page.evaluate(()=>window.__caseMock.pending.filter(r=>r.path.startsWith('/api/admin/cases?')).length);
  const totalBefore=await reads();
  await row(702).press('Enter');
  await settle(detailB,'Первый учебный отказ деталей',true);
  await retryDetail.press('Enter');await wait(detailB);
  assert.ok(await active(busyDetail));assert.equal(await busyDetail.getAttribute('aria-disabled'),'true');
  await busyDetail.press('Enter');
  assert.equal(await page.evaluate(()=>window.__caseMock.pending.filter(r=>!r.done&&r.path==='/api/admin/cases/case-B').length),1);
  await settle(detailB,'Второй учебный отказ деталей',true);
  await retryDetail.waitFor();assert.ok(await active(retryDetail));
  await retryDetail.press('Enter');
  await settle(detailB,{...detail('case-B',702),vehicle:null});
  await titleDetail.waitFor();assert.ok(await active(titleDetail));
  await page.keyboard.press('Escape');
  await retryDialog.waitFor({state:'hidden'});
  assert.ok(await active(row(702)));assert.ok(await page.getByText('Страница 2',{exact:true}).isVisible());
  assert.equal(await reads(),totalBefore,'retry detail must not refetch the registry');

  // Deliberate focus movement inside the dialog takes precedence over retry.
  await row(702).press('Enter');await settle(detailB,'Учебный отказ деталей',true);
  await retryDetail.press('Enter');await wait(detailB);
  const overview=btn('Обзор',retryDialog);await overview.focus();
  await settle(detailB,{...detail('case-B',702),vehicle:null});
  await titleDetail.waitFor();assert.ok(await active(overview));
  await page.keyboard.press('Escape');await retryDialog.waitFor({state:'hidden'});
  assert.ok(await active(row(702)));
  assert.equal(await reads(),totalBefore);

  await btn('Предыдущая страница').click();
  await settle(first,listPage([listRow('case-A',701)],'case-A'));
  await row(701).waitFor();

  // Changing filters invalidates cursor and stale responses.
  const search=page.getByRole('searchbox',{name:'Найти заявку, мультизаявку или автомобиль'});
  await search.fill('старый');
  await wait(listUrl('старый'));
  await search.fill('новый');
  await settle(listUrl('новый'),listPage([listRow('case-B',702)]));
  await row(702).waitFor();
  await settle(listUrl('старый'),listPage([listRow('case-A',701)]));
  assert.equal(await row(701).count(),0);
  await search.fill('');
  await settle(first,listPage([listRow('case-A',701)],'case-A'));
  await row(701).click();
  await settle('/api/admin/cases/case-A',detail('case-A',701));
  const dialog=page.getByRole('dialog',{name:'Подробности заявки'});
  await dialog.getByText('Номер этапа не зафиксирован · СТО · запись №42 ↗',{exact:true}).waitFor();
  const vehicleOrders=dialog.getByRole('region',{name:'История выездов автомобиля'});
  const vehicleBookings=dialog.getByRole('region',{name:'История СТО автомобиля'});
  await settle(historyUrl('case-A','vehicle_orders'),history('case-A','vehicle_orders',
    [{id:'vehicle-old-1',number:1001,service:'electric',created_at:'2026-11-25'}],'vehicle-old-1'));
  await settle(historyUrl('case-A','vehicle_bookings'),history('case-A','vehicle_bookings',
    [{id:'booking-old-1',number:2001,center_name:'Тестовая СТО',created_at:'2026-11-25'}]));
  await vehicleOrders.getByText(/Заказ №1001/).waitFor();
  await vehicleBookings.getByText(/СТО №2001/).waitFor();
  await btn('Более ранние',vehicleOrders).click();
  await settle(historyUrl('case-A','vehicle_orders','vehicle-old-1'),history('case-A','vehicle_orders',
    [{id:'vehicle-old-2',number:1002,service:'electric',created_at:'2026-11-24'}]));
  await vehicleOrders.getByText(/Заказ №1002/).waitFor();
  assert.equal(await vehicleOrders.getByText(/Заказ №1001/).count(),0);
  assert.equal(await vehicleBookings.getByText(/СТО №2001/).count(),1);
  // QA24H-04-11: a drill-down unmounts the originating button.
  const bookingOrigin=dialog.getByRole('button',{name:/СТО · запись №42/});
  const orderOrigin=dialog.getByRole('button',{name:/заказ №701/i});
  const back=dialog.getByRole('button',{name:/Вернуться к обращению/});
  await dialog.getByText(/Запрошено:.*12:00.*Подтверждено СТО: 17:45/).waitFor();
  await bookingOrigin.press('Enter');
  await back.waitFor();
  await dialog.getByText('Запрошено клиентом',{exact:true}).waitFor();
  await dialog.getByText('Подтверждено СТО',{exact:true}).waitFor();
  await dialog.getByText('Ждём запчасть',{exact:true}).waitFor();
  await dialog.getByText('Электрика',{exact:true}).waitFor();
  await dialog.getByText('2026-12-12 · 12:00',{exact:true}).waitFor();
  assert.ok(await dialog.getByText('17:45',{exact:true}).isVisible());
  await back.press('Enter');
  await bookingOrigin.waitFor();
  assert.ok(await active(bookingOrigin),'booking return restores the original stage button');
  await orderOrigin.press('Enter');
  await back.waitFor();
  await page.keyboard.press('Escape');
  await orderOrigin.waitFor();
  assert.ok(await active(orderOrigin),'Escape restores the order stage button');
  await orderOrigin.press('Enter');
  await back.waitFor();
  await dialog.getByRole('button',{name:/Клиент · профиль/}).press('Enter');
  await dialog.getByRole('link',{name:/Открыть полный профиль/}).waitFor();
  await back.press('Enter');
  await orderOrigin.waitFor();
  assert.ok(await active(orderOrigin),'nested drill retains the outermost source');
  await bookingOrigin.press('Enter');
  await back.waitFor();
  await btn('Расчёты',dialog).click();
  assert.ok(await active(btn('Расчёты',dialog)),'explicit tab change does not return to a stale source');
  await btn('Обзор',dialog).click();
  await bookingOrigin.waitFor();
  await btn('Ход работ',dialog).click();
  await settle(historyUrl('case-A','events'),history('case-A','events',[event('event-1','created')],'event-1'));
  await dialog.getByText('Заявка создана',{exact:true}).waitFor();
  await btn('Более ранние',dialog).click();
  const earlier=historyUrl('case-A','events','event-1');
  await settle(earlier,'Ошибка чтения событий',true);
  const historyAlert=dialog.getByRole('alert').filter({hasText:'Ошибка чтения событий'});
  await historyAlert.waitFor({state:'visible'});
  assert.equal(await btn('Более ранние',dialog).isDisabled(),true);
  assert.equal(await dialog.getByText('Заявка создана',{exact:true}).count(),0);
  await btn('Повторить загрузку истории',historyAlert).click();
  await settle(earlier,history('case-A','events',[event('event-2','accepted')]));
  await dialog.getByText('Исполнитель принял',{exact:true}).waitFor();
  assert.equal(await btn('Более ранние',dialog).isDisabled(),true);
  await btn('Более новые',dialog).click();
  await settle(historyUrl('case-A','events'),history('case-A','events',[event('event-1','created')],'event-1'));
  await dialog.getByText('Заявка создана',{exact:true}).waitFor();

  // QA24H-04-10/12/13: frozen retry, distinct confirmation and readback.
  await btn('Журнал',dialog).click();
  const note=dialog.getByLabel('Добавить комментарий к обращению');
  const noteUrl='/api/admin/cases/case-A/notes', detailA='/api/admin/cases/case-A';
  const posts=()=>page.evaluate(path=>window.__caseMock.pending.filter(x=>x.path===path).map(x=>x.body),noteUrl);
  const text='Учебная заметка с повтором';
  const beforeNoteReads=await reads();
  await note.fill(text);
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await row(701).click();await settle(detailA,detail('case-A',701));
  await btn('Журнал',dialog).click();
  assert.equal(await note.inputValue(),text,'case-scoped unsaved draft restored');
  await btn('Добавить в журнал',dialog).click();await wait(noteUrl);
  const firstWrite=(await posts())[0];
  assert.match(firstWrite.operationId,/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i);
  assert.equal(firstWrite.comment,text);assert.equal(await note.isDisabled(),true);
  await settle(noteUrl,'Потерянный ответ записи',true);
  await settle(detailA,detail('case-A',701));
  await btn('Сверить журнал без записи',dialog).click();
  await settle(detailA,detail('case-A',701));
  await btn('Повторить с тем же ключом',dialog).waitFor();
  assert.equal((await posts()).length,1,'explicit verification sends no write');
  await page.keyboard.press('Escape');
  await dialog.waitFor({state:'hidden'});
  await row(701).click();await settle(detailA,detail('case-A',701));
  await btn('Журнал',dialog).click();
  assert.equal(await note.inputValue(),text,'uncertain operation survives closing the case');
  assert.equal(await note.isDisabled(),true);
  await btn('Повторить с тем же ключом',dialog).click();await wait(noteUrl);
  assert.deepEqual((await posts())[1],firstWrite,'retry keeps exact payload and key');
  await settle(noteUrl,{ok:true,root_id:'case-A',operationId:firstWrite.operationId});
  await settle(detailA,'Учебный 503 после подтверждения',true);
  await dialog.getByText('Сервер подтвердил сохранение заметки. Обновляем журнал.',{exact:true}).waitFor();
  const readbackError=dialog.getByRole('alert').filter({hasText:'Учебный 503 после подтверждения'});
  await readbackError.waitFor();
  await btn('Повторить загрузку обращения',readbackError).waitFor();
  await btn('Повторить загрузку обращения',dialog).click();
  const recorded={id:'note-1',actor_id:'admin-A',actor_name:'Тест',action:'admin.case_note',data:{comment:text,orderId:'case-A',operationId:firstWrite.operationId}};
  await settle(detailA,{...detail('case-A',701),notes:[recorded]});
  await dialog.getByText(text,{exact:true}).waitFor();
  assert.equal((await posts()).length,2,'read retry sends no POST');
  await note.fill(text);await btn('Добавить в журнал',dialog).click();await wait(noteUrl);
  const secondWrite=(await posts())[2];
  assert.notEqual(secondWrite.operationId,firstWrite.operationId,'separate equal note has a new operation');
  await settle(noteUrl,'Потерянный ответ второй записи',true);
  await settle(detailA,{...detail('case-A',701),notes:[recorded,{...recorded,id:'note-2',data:{...recorded.data,operationId:secondWrite.operationId}}]});
  await dialog.getByText('Сервер подтверждает запись заметки в журнале.',{exact:true}).waitFor();
  assert.equal(await note.inputValue(),'');assert.equal(await note.isDisabled(),false);
  assert.equal((await posts()).length,3);
  assert.equal(await reads(),beforeNoteReads,'note recovery does not reset or refresh registry');
  await note.fill('Черновик первого администратора');

  // Closing/swapping account while an old private history GET is pending
  // must never expose its result to the next administrator.
  await btn('Чат',dialog).click();
  await wait(historyUrl('case-A','chat'));
  await page.evaluate(()=>window.__switchAdmin('admin-B'));
  await settle(first,listPage([listRow('case-B',702)]));
  await row(702).waitFor();
  await settle(historyUrl('case-A','chat'),history('case-A','chat',[message('old-private','Старое частное сообщение')]));
  assert.equal(await page.getByText('Старое частное сообщение',{exact:true}).count(),0);
  await row(702).click();
  await settle('/api/admin/cases/case-B',detail('case-B',702));
  await btn('Журнал',dialog).click();
  assert.equal(await note.inputValue(),'','draft never crosses account');
  await btn('Чат',dialog).click();
  await settle(historyUrl('case-B','chat'),history('case-B','chat',[message('new-private','Новая переписка','case-B')]));
  await dialog.getByText('Новая переписка',{exact:true}).waitFor();
  assert.equal(await page.getByText('Старое частное сообщение',{exact:true}).count(),0);
  await btn('Закрыть окно',dialog).click();
  await row(702).press('Enter');
  await settle('/api/admin/cases/case-B',{...detail('case-B',702),vehicle:null});
  const noVehicle=dialog.getByText('Карточка ТС не привязана к этому обращению',{exact:true});
  await noVehicle.waitFor();
  const [ink,paper]=await noVehicle.evaluate(e=>[getComputedStyle(e).color,getComputedStyle(e.closest('.case-inspect-overview')).backgroundColor]);
  function lum(css){
    return css.match(/\d+/g).slice(0,3).map(n=>Number(n)/255)
      .map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4)
      .reduce((a,v,i)=>a+[.2126,.7152,.0722][i]*v,0);
  }
  assert.ok((lum(paper)+.05)/(lum(ink)+.05)>=4.5,'no-vehicle hint is readable on light panel');
  assert.deepEqual(errors,[]);
  console.log('PASS case presentation and archive flows',width,height,timezoneId);
  await page.close();
 }
 console.log('PASS admin case registry and all history page controls, errors, and account isolation');
}finally{await browser.close();}

// Full built web UI: history-only dispatch retry and nested card viewport geometry.
if(process.env.GITHUB_ACTIONS==='true'||process.env.QA_WEB_DIST)await import('./admin-nested-dispatch-retry-20261212.mjs');
