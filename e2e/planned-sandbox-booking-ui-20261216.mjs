import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {chromium,devices} from 'playwright';
const source=`
import React from 'react';
import {createRoot} from 'react-dom/client';
import {isPlannedVisitSandbox,PlannedVisitSandboxBooking,PlannedVisitSandboxList} from './web/src/screens/plannedVisitSandboxBooking.tsx';
const u=n=>'00000000-0000-4000-8000-00000000000'+n;
const id=u(1),orderId=u(2),priceId=u(3),draftId=u(4);
const startsAt='2099-12-07T08:00:00.000Z',endsAt='2099-12-07T10:00:00.000Z';
const row={id,version:2,startsAt,endsAt},price={priceId};
let booking=null,calls=[],written=0,reads=0,failedRead=false,voided=0,nextRead=null;
window.__stand={
 get epoch(){return 0},get written(){return written},get reads(){return reads},get voided(){return voided},calls,
 setNextRead(mode){nextRead=mode;},
 get(path){
  if(path.startsWith('/api/planned-visits/negotiations/sandbox-bookings?')){
    return {kind:'sandbox_planned_bookings',page:1,hasMore:false,items:booking?[{...booking,reservationId:id}]:[]};
  }
  if(path!=='/api/planned-visits/negotiations/'+id+'/sandbox-booking')throw Error('wrong read');
  reads++;
  if(booking&& !failedRead){failedRead=true;throw Error('Нет связи');}
  const mode=nextRead;nextRead=null;
  const reported=mode==='missing'?null:mode==='other'?{...booking,orderId:u(5)}:mode==='shifted'?{...booking,startsAt:'2099-12-07T08:30:00.000Z'}:booking;
  return {kind:'sandbox_planned_booking_readback',reservationId:id,booking:reported};
 },
 post(path,body){
  calls.push({path,body});
  if(path.endsWith('/sandbox-checkout-draft'))return {kind:'planned_checkout_draft',reservationId:id,version:2,priceId,draftId,expiresAt:startsAt,bookingConfirmed:false,orderCreated:false};
  if(path.endsWith('/sandbox-cancel')){if(body.orderId!==orderId)throw Error('wrong order');voided++;booking={...booking,status:'cancelled'};failedRead=false;throw Error('HTTP response lost after cancellation');}
  if(!path.endsWith('/sandbox-confirm')||body.draftId!==draftId)throw Error('wrong write');
  written++;
  booking={orderId,status:'scheduled',startsAt,endsAt};
  throw Error('HTTP response lost after commit');
 }
};
const root=createRoot(document.getElementById('root'));
window.__openSaved=side=>{
  booking={orderId,status:'scheduled',startsAt,endsAt};
  root.render(<PlannedVisitSandboxList key={side} side={side} userId="fixture-account"/>);
};
root.render(isPlannedVisitSandbox()?<PlannedVisitSandboxBooking row={row} price={price} disabled={false}/>:<p>Обычный кабинет</p>);
`;
const bundle=await build({stdin:{sourcefile:'planned-sandbox-entry.tsx',loader:'tsx',resolveDir:process.cwd(),contents:source},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',plugins:[{name:'planned-sandbox-transport',setup(b){
  b.onResolve({filter:/^\.\.\/api\.ts$/},()=>({path:'test-transport',namespace:'planned-test'}));
  b.onLoad({filter:/.*/,namespace:'planned-test'},()=>({contents:'export const get=p=>Promise.resolve().then(()=>window.__stand.get(p)); export const post=(p,x)=>Promise.resolve().then(()=>window.__stand.post(p,x)); export const getSessionEpoch=()=>window.__stand.epoch; export const onEvent=()=>()=>{};'}));
}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE||undefined});
try{
 for(const [width,height,sandbox] of [[1440,900,true],[390,844,true],[390,844,false]]){
  const c=await browser.newContext(width<500?{...devices['Pixel 7'],viewport:{width,height},serviceWorkers:'block'}:{viewport:{width,height}});
  try{
   if(sandbox)await c.addInitScript(()=>sessionStorage.setItem('traksos.sandboxMode','1'));
   const p=await c.newPage();const errors=[];p.on('pageerror',e=>errors.push(e.message));
   await p.route('https://planned-booking.test/**',r=>r.fulfill({contentType:'text/html',body:'<!doctype html><meta name="viewport" content="width=device-width, initial-scale=1"><div id="root"></div>'}));
   await p.goto('https://planned-booking.test/');await p.addScriptTag({content:bundle.outputFiles[0].text});
   if(!sandbox){
    await p.getByText('Обычный кабинет').waitFor();
    assert.equal(await p.getByRole('button',{name:'Подготовить тестовый выезд'}).count(),0);
    assert.deepEqual(await p.evaluate(()=>window.__stand.calls),[]);
   }else{
    const panel=p.getByRole('region',{name:'Учебное подтверждение выезда'});
    const offlineMessage=panel.getByText('Нет сети. Для проверки записи и отправки действий требуется подключение.',{exact:true});
    const statusButton=panel.getByRole('button',{name:'Проверить статус записи'});
    const offline=async(value)=>{
      await c.setOffline(value);await p.waitForFunction(online=>navigator.onLine===online,!value);
      await offlineMessage.waitFor({state:value?'visible':'hidden'});
    };
    const prepare=panel.getByRole('button',{name:'Подготовить тестовый выезд'});
    await prepare.waitFor();await offline(true);
    assert.equal(await prepare.isEnabled(),false);assert.equal(await statusButton.isEnabled(),false);
    assert.deepEqual(await p.evaluate(()=>[window.__stand.calls.length,window.__stand.reads]),[0,0]);
    await offline(false);await prepare.click();
    assert.equal(await p.evaluate(()=>window.__stand.written),0);
    const confirm=panel.getByRole('button',{name:'Подтвердить тестовый выезд'});
    await confirm.waitFor();await offline(true);
    assert.equal(await confirm.isEnabled(),false);assert.equal(await statusButton.isEnabled(),false);
    assert.deepEqual(await p.evaluate(()=>[window.__stand.calls.length,window.__stand.reads]),[1,0]);
    await offline(false);await confirm.click();
    await panel.getByRole('alert').getByText('Нет связи',{exact:true}).waitFor();
    assert.equal(await panel.getByRole('button',{name:'Подтвердить тестовый выезд'}).count(),0);
    await panel.getByRole('button',{name:'Проверить статус записи'}).click();
    await panel.getByRole('status').getByText(/Запланирован/).waitFor();
    assert.equal(await panel.getByRole('link',{name:'Открыть подтверждённую заявку'}).getAttribute('href'),'#/order/00000000-0000-4000-8000-000000000002');
    const counts=await p.evaluate(()=>({written:window.__stand.written,reads:window.__stand.reads,calls:window.__stand.calls}));
    assert.equal(counts.written,1);assert.equal(counts.reads,2);assert.equal(counts.calls.length,2);
    const cancel=panel.getByRole('button',{name:'Отменить тестовый выезд'});
    assert.equal(await cancel.isEnabled(),false);
    const previousLink=panel.getByRole('link',{name:'Открыть подтверждённую заявку'});
    const warning=panel.getByText('Последнее подтверждённое состояние. Текущее состояние не проверено.',{exact:true});
    const invalidRead=panel.getByRole('alert').getByText('Сервер не подтвердил результат. Проверьте статус записи.',{exact:true});
    for(const [index,mode] of ['missing','other','shifted'].entries()){
      await p.evaluate(mode=>window.__stand.setNextRead(mode),mode);
      await statusButton.click();
      await p.waitForFunction(count=>window.__stand.reads===count,3+index);
      await invalidRead.waitFor();await warning.waitFor();
      assert.equal(await previousLink.getAttribute('href'),'#/order/00000000-0000-4000-8000-000000000002');
      assert.equal(await prepare.count(),0);assert.equal(await confirm.count(),0);assert.equal(await cancel.count(),0);
      assert.deepEqual(await p.evaluate(()=>[window.__stand.written,window.__stand.voided,window.__stand.calls.length]),[1,0,2]);
    }
    await statusButton.click();
    await warning.waitFor({state:'detached'});
    await cancel.waitFor();
    assert.equal(await previousLink.getAttribute('href'),'#/order/00000000-0000-4000-8000-000000000002');
    assert.equal(await cancel.isEnabled(),false);
    assert.deepEqual(await p.evaluate(()=>[window.__stand.written,window.__stand.voided,window.__stand.reads]),[1,0,6]);
    console.log('PASS sandbox booking retains confirmed receipt through conflicting reads',width,height);
    await offline(true);
    await panel.getByLabel('Причина отмены').fill('Учебный выезд больше не нужен');
    assert.equal(await cancel.isEnabled(),false);assert.equal(await statusButton.isEnabled(),false);
    assert.deepEqual(await p.evaluate(()=>[window.__stand.written,window.__stand.voided,window.__stand.reads]),[1,0,6]);
    await offline(false);assert.equal(await cancel.isEnabled(),true);await cancel.click();
    console.log('PASS sandbox booking offline controls',width,height);
    await panel.getByRole('alert').getByText('Нет связи',{exact:true}).waitFor();
    assert.equal(await cancel.count(),0);
    await panel.getByRole('button',{name:'Проверить статус записи'}).click();
    await panel.getByRole('status').getByText(/Отменён/).waitFor();
    assert.equal(await cancel.count(),0);
    assert.equal(await panel.getByRole('link',{name:'Открыть подтверждённую заявку'}).getAttribute('href'),'#/order/00000000-0000-4000-8000-000000000002');
    assert.deepEqual(await p.evaluate(()=>[window.__stand.written,window.__stand.voided,window.__stand.reads]),[1,1,8]);
    // Returning after a reload/screen switch must not depend on negotiating
    // again or replaying the previous confirmation.
    for(const side of ['owner','performer']){
      await p.evaluate(side=>window.__openSaved(side),side);
      const saved=p.getByRole('region',{name:'Записи на плановые выезды'});
      await saved.getByRole('status').getByText(/Запланирован/).waitFor();
      assert.equal(await saved.getByRole('link',{name:'Открыть подтверждённую заявку'}).getAttribute('href'),'#/order/00000000-0000-4000-8000-000000000002');
      assert.equal(await saved.getByRole('button',{name:'Отменить тестовый выезд'}).count(),Number(side==='owner'));
      assert.equal(await saved.getByRole('button',{name:'Подготовить тестовый выезд'}).count(),0);
    }
    await p.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
    await p.getByRole('region',{name:'Записи на плановые выезды'}).waitFor({state:'detached'});
    assert.deepEqual(await p.evaluate(()=>[window.__stand.written,window.__stand.voided]),[1,1]);
   }
   assert.deepEqual(errors,[]);
   console.log('PASS planned visit booking UI',width,height,sandbox?'sandbox':'not exposed');
  }finally{await c.close();}
 }
}finally{await browser.close();}
