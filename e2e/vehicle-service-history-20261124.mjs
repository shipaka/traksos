// VEHICLE-SERVICE-HISTORY-20261124: real React service-history and application
// components with synthetic, delayed GET/POST/PATCH. No real policies/accounts.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const uiStub=`
  import {createContext,useContext,useState} from 'react';
  export const TestContext=createContext({me:null});
  export const useMe=()=>useContext(TestContext);
  export function useAction(){
    const [busy,setBusy]=useState(false);
    return {busy,run:async(fn)=>{setBusy(true);try{return await fn();}
      catch{return undefined;}finally{setBusy(false);}}};
  }
`;
const apiStub=`
  function call(method,path,body){
    const m=window.__vehicleMock;
    m.calls.push({method,path,body});
    return new Promise((resolve,reject)=>m.pending.push({method,path,body,resolve,reject}));
  }
  export const get=(path)=>call('GET',path);
  export const post=(path,body)=>call('POST',path,body);
  export const patch=(path,body)=>call('PATCH',path,body);
  export function fmtTime(value){return String(value);}
  export function onEvent(listener){
    window.__vehicleMock.listeners.push(listener);
    return ()=>{window.__vehicleMock.listeners=window.__vehicleMock.listeners.filter(x=>x!==listener);};
  }
`;
const presentationStub=`
  export function insurancePresentation(stage,status){
    return {label:'Статус '+(stage||status),
      detail:'Детали '+(stage||status),next:'Следующий шаг уточняется',tone:'neutral'};
  }
`;
const bundle=await build({
  stdin:{
    contents:`
      import React,{useState} from 'react';
      import {createRoot} from 'react-dom/client';
      import {TestContext} from './web/src/ui.tsx';
      import {VehicleServiceApplication,VehicleServiceHistory} from './web/src/screens/vehicleServices.tsx';
      window.__vehicleMock={pending:[],calls:[],listeners:[],created:0};
      window.confirm=()=>true;
      function TestApp(){
        const [me,setMe]=useState({id:'owner-A',roles:['client'],performer:null});
        const [truck,setTruck]=useState('truck-A');
        window.__setVehicleMe=setMe;window.__setVehicleId=setTruck;
        window.__emitVehicleEvent=e=>window.__vehicleMock.listeners.forEach(fn=>fn(e));
        return <TestContext.Provider value={{me}}>
          <VehicleServiceApplication vehicleId={truck} onCreated={()=>{window.__vehicleMock.created++;}}/>
          <VehicleServiceHistory id={truck} isDriver={false} refreshVersion={0}/>
        </TestContext.Provider>;
      }
      createRoot(document.getElementById('root')).render(<TestApp/>);
    `,
    resolveDir:process.cwd(),sourcefile:'vehicle-service-history-entry.tsx',loader:'tsx',
  },
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{
    name:'mock-private-history-only',
    setup(b){
      b.onResolve({filter:/./},args=>{
        if(args.path==='../ui.tsx'||args.path==='./web/src/ui.tsx')
          return {path:'ui-shared',namespace:'vehicle-stub'};
        if(args.path==='../api.ts')return {path:'api-shared',namespace:'vehicle-stub'};
        if(args.path==='../insurancePresentation.ts')
          return {path:'presentation',namespace:'vehicle-stub'};
      });
      b.onLoad({filter:/./,namespace:'vehicle-stub'},args=>({
        resolveDir:process.cwd(),
        contents:args.path==='ui-shared'?uiStub:args.path==='api-shared'?apiStub:presentationStub,
        loader:args.path==='ui-shared'?'tsx':'js',
      }));
    },
  }],
});
const assert=(ok,msg)=>{if(!ok)throw Error(msg);};
const history=(id,status,stage,note)=>({
  id,kind:'insurance',status,insurance_stage:stage,
  staff_note:note,created_at:'2026-01-10',updated_at:'2026-01-12',
  requested_by:'owner-A',policy_expires_on:status==='completed'?'2030-12-31':null,events:[],
});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const jsErrors=[];
  page.on('pageerror',e=>jsErrors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const pending=async(method,path,n)=>{
    await page.waitForFunction(({method,path,n})=>
      window.__vehicleMock.pending.filter(x=>x.method===method&&x.path===path).length>=n,
      {method,path,n});
  };
  const settle=async(method,path,index,kind,data)=>{
    await page.evaluate(({method,path,index,kind,data})=>{
      const p=window.__vehicleMock.pending.filter(x=>x.method===method&&x.path===path)[index];
      if(!p)throw Error('Missing '+method+' '+path+' #'+index);
      p[kind](kind==='reject'?new Error(data):data);
    },{method,path,index,kind,data});
  };
  const a='/api/vehicles/truck-A/service-history';
  await pending('GET',a,1);
  await settle('GET',a,0,'resolve',[history('case-A','submitted','received','SECRET-A')]);
  await page.getByText('Активных страховых заявок: 1',{exact:false}).waitFor();
  await page.getByRole('button',{name:/Страхование и техосмотр · 1/}).click();
  await page.getByText('SECRET-A',{exact:false}).waitFor();

  // Two owner sessions on the same SPA must not share private history or
  // privileged cancellation buttons while the replacement request is pending.
  await page.evaluate(()=>window.__setVehicleMe({id:'owner-B',roles:['client'],performer:null}));
  await pending('GET',a,2);
  assert(await page.getByText('SECRET-A',{exact:false}).count()===0,
    'Old owner private insurance history leaked after account switch');
  assert(await page.getByRole('button',{name:'Отменить заявку'}).count()===0,
    'Stale cancellation controls persisted while a new account loads');
  await settle('GET',a,1,'reject','offline while switching');
  await page.getByRole('button',{name:'Повторить загрузку истории'}).waitFor();
  await page.getByRole('button',{name:'Повторить загрузку истории'}).click();
  await pending('GET',a,3);
  await settle('GET',a,2,'resolve',[history('case-B','completed','policy_sent','POLICY-B')]);
  await page.getByRole('button',{name:/Страхование и техосмотр · 1/}).click();
  await page.getByText('POLICY-B',{exact:false}).waitFor();

  // Calendar dates must be valid future dates, never silently accept a
  // historical or malformed expiry from a pre-filled policy record.
  await page.getByRole('button',{name:'Указать новый срок полиса'}).click();
  const expiry=page.getByLabel('Новая дата окончания полиса');
  await expiry.fill('2000-01-01');
  await page.getByText('Новая дата должна быть корректной и позже сегодняшнего дня.').waitFor();
  assert(await page.getByRole('button',{name:'Сохранить срок'}).isDisabled(),
    'Expired renewal date must not reach the PATCH API');
  await expiry.fill('2035-12-31');
  await page.getByRole('button',{name:'Сохранить срок'}).evaluate(node=>{node.click();node.click();});
  const endpoint='/api/vehicle-service-requests/case-B/renewal';
  await pending('PATCH',endpoint,1);
  assert(await page.evaluate(p=>window.__vehicleMock.calls.filter(x=>x.method==='PATCH'&&x.path===p).length,endpoint)===1,'Duplicate policy renewal');
  await settle('PATCH',endpoint,0,'reject','offline after patch');
  await page.getByText(/Изменение даты в истории не подтверждено/).waitFor();
  assert(await expiry.inputValue()==='2035-12-31',
    'Network failure erased manually entered policy expiry');
  assert(await page.getByRole('button',{name:'Сохранить срок'}).isDisabled(),'Uncertain renewal can be repeated before reread');
  await page.getByRole('button',{name:'Проверить историю перед повтором'}).click();
  await pending('GET',a,4);
  await settle('GET',a,3,'resolve',[history('case-B','completed','policy_sent','POLICY-B')]);
  await page.getByText('История обновлена. Проверьте текущий результат перед повтором.').waitFor();
  assert(await expiry.inputValue()==='2035-12-31','History reread erased renewal draft');
  await page.getByRole('button',{name:'Сохранить срок'}).click();
  await pending('PATCH',endpoint,2);
  await settle('PATCH',endpoint,1,'resolve',{ok:true});
  await pending('GET',a,5);
  await settle('GET',a,4,'resolve',[history('case-B','completed','policy_sent','POLICY-B')]);
  await page.getByRole('button',{name:'Указать новый срок полиса'}).waitFor();

  // An incoming WebSocket refresh for truck A may finish AFTER navigating
  // to another truck. It must never repopulate truck B/C history.
  await page.evaluate(()=>window.__emitVehicleEvent({type:'connection_restored'}));
  await pending('GET',a,6);
  await page.evaluate(()=>window.__setVehicleId('truck-C'));
  const c='/api/vehicles/truck-C/service-history';
  await pending('GET',c,1);
  await settle('GET',a,5,'resolve',[history('case-A','submitted','received','STALE-A')]);
  assert(await page.getByText('STALE-A',{exact:false}).count()===0,
    'Late old-vehicle GET repopulated a new vehicle');
  await settle('GET',c,0,'resolve',[]);
  await page.getByRole('button',{name:/Страхование и техосмотр · 0/}).waitFor();

  // Editing the application on one truck and switching trucks must discard
  // the previous truck's comment and insurance/inspection choice.
  await page.getByRole('button',{name:'Страхование / техосмотр'}).click();
  await page.getByRole('combobox',{name:'Услуга'}).selectOption('inspection');
  await page.getByRole('textbox',{name:'Комментарий к заявке'}).fill('Draft from C');
  await page.evaluate(()=>window.__setVehicleId('truck-D'));
  await pending('GET','/api/vehicles/truck-D/service-history',1);
  await page.getByRole('button',{name:'Страхование / техосмотр'}).click();
  assert(await page.getByRole('combobox',{name:'Услуга'}).inputValue()==='insurance',
    'Old vehicle form choice leaked after switch');
  assert(await page.getByText('Draft from C').count()===0,
    'Old vehicle inspection comment was retained');
  await settle('GET','/api/vehicles/truck-D/service-history',0,'resolve',[]);
  // Same truck, different owner: neither private draft nor old completion
  // can be inherited. Double synchronous click sends exactly one request.
  const submit=page.getByRole('button',{name:'Отправить заявку',exact:true});
  const createPath='/api/vehicle-service-requests';
  const d='/api/vehicles/truck-D/service-history';
  await page.getByRole('combobox',{name:'Услуга'}).selectOption('inspection');
  await page.getByRole('textbox',{name:'Комментарий к заявке'}).fill('Private D draft');
  await submit.evaluate(node=>{node.click();node.click();});
  await pending('POST',createPath,1);
  assert(await page.evaluate(p=>window.__vehicleMock.calls.filter(x=>x.method==='POST'&&x.path===p).length,createPath)===1,'Double click submitted two inspections');
  await page.evaluate(()=>window.__setVehicleMe({id:'owner-C',roles:['client'],performer:null}));
  await pending('GET',d,2);
  await page.getByRole('button',{name:'Страхование / техосмотр'}).click();
  assert(await page.getByRole('combobox',{name:'Услуга'}).inputValue()==='insurance','Same vehicle inherited old owner form');
  await page.getByRole('combobox',{name:'Услуга'}).selectOption('inspection');
  const comment=page.getByRole('textbox',{name:'Комментарий к заявке'});
  assert(await comment.inputValue()==='','Same vehicle inherited old owner comment');
  await comment.fill('Replacement owner');
  await settle('POST',createPath,0,'resolve',{ok:true});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert(await comment.inputValue()==='Replacement owner','Late completion cleared replacement form');
  assert(await page.evaluate(()=>window.__vehicleMock.created)===0,'Old completion notified replacement owner');
  await settle('GET',d,1,'resolve',[]);
  await submit.click();await pending('POST',createPath,2);
  await settle('POST',createPath,1,'reject','connection lost');
  await page.getByText('Отправка не подтверждена.',{exact:false}).waitFor();
  assert(await submit.isDisabled(),'Unconfirmed request may be repeated without checking history');
  assert(await comment.inputValue()==='Replacement owner','Failure erased inspection draft');
  await page.getByRole('button',{name:'Я проверил историю, разрешить повтор'}).click();
  await submit.click();await pending('POST',createPath,3);
  await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
  await page.getByText('Сессия изменилась. Откройте карточку машины снова.').waitFor();
  await settle('POST',createPath,2,'resolve',{ok:true});
  await page.evaluate(()=>new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r))));
  assert(await page.evaluate(()=>window.__vehicleMock.created)===0,'Late completion notified ended session');
  assert(await comment.count()===0,'Ended session retained private comment');
  // New scope after the ended session: repeated events while a GET is
  // pending must cause exactly one trailing read, not restart on each event.
  await page.evaluate(()=>window.__setVehicleId('truck-E'));
  const e='/api/vehicles/truck-E/service-history';
  await pending('GET',e,1);
  const burst=()=>page.evaluate(async()=>{
    window.__emitVehicleEvent({type:'vehicle_service',vehicleId:'truck-E'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    window.__emitVehicleEvent({type:'connection_restored'});
    await new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)));
    window.__emitVehicleEvent({type:'vehicle_service',vehicleId:'truck-E'});
  });
  const reads=()=>page.evaluate(p=>window.__vehicleMock.calls.filter(x=>x.method==='GET'&&x.path===p).length,e);
  await burst();
  assert(await reads()===1,'Repeated events superseded a pending history read');
  await settle('GET',e,0,'resolve',[history('old-E','submitted','received','INTERMEDIATE-E')]);
  await pending('GET',e,2);
  assert(await page.getByText('INTERMEDIATE-E',{exact:false}).count()===0,'Intermediate history was exposed');
  await settle('GET',e,1,'resolve',[history('case-E','submitted','received','CASE-E')]);
  await page.getByRole('button',{name:/Страхование и техосмотр · 1/}).click();
  assert(await reads()===2,'Event burst created extra trailing reads');
  const cancelPath='/api/vehicle-service-requests/case-E/cancel';
  const cancel=page.getByRole('button',{name:'Отменить заявку'});
  await cancel.evaluate(node=>{node.click();node.click();});
  await pending('POST',cancelPath,1);
  assert(await page.evaluate(p=>window.__vehicleMock.calls.filter(x=>x.method==='POST'&&x.path===p).length,cancelPath)===1,'Duplicate cancellation');
  // This read starts BEFORE the cancellation outcome is uncertain; even
  // if it completes later it cannot justify unlocking another mutation.
  await page.evaluate(()=>window.__emitVehicleEvent({type:'connection_restored'}));
  await pending('GET',e,3);
  await settle('POST',cancelPath,0,'reject','connection lost');
  await settle('GET',e,2,'resolve',[history('case-E','submitted','received','CASE-E')]);
  await page.getByText('Отмена не подтверждена.',{exact:false}).waitFor();
  await cancel.waitFor();
  assert(await cancel.isDisabled(),'Pre-failure snapshot unlocked uncertain cancellation');
  await page.getByRole('button',{name:'Проверить историю перед повтором'}).click();
  await pending('GET',e,4);
  await page.evaluate(()=>window.dispatchEvent(new Event('traksos-auth-session-change')));
  await page.getByText('Сессия изменилась. История услуг скрыта.').waitFor();
  await settle('GET',e,3,'resolve',[history('late-E','submitted','received','LATE-E')]);
  await burst();
  assert(await reads()===4,'Ended session issued another private read');
  assert(await page.getByText('LATE-E',{exact:false}).count()===0,'Late history repopulated ended session');
  assert(jsErrors.length===0,'Real React runtime errors: '+jsErrors.join('; '));
  console.log('PASS: private vehicle service history isolated; retry, renewal and form reset work');
}finally{await browser.close();}

// Exercise the shared model-photo load state in the existing browser CI entrypoint.
await import('./vehicle-photo-load-state-20261127.mjs');
