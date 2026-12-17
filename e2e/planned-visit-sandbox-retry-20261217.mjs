import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {build} from 'esbuild';
import {chromium} from 'playwright';
const rid='11111111-2222-4333-8444-000000000001',oid='11111111-2222-4333-8444-000000000002',pid='11111111-2222-4333-8444-000000000003',did='11111111-2222-4333-8444-000000000004';
const {outputFiles}=await build({stdin:{loader:'tsx',resolveDir:process.cwd(),contents:`
import {createRoot} from 'react-dom/client';
import {PlannedVisitSandboxBooking} from '${(process.env.QA_PLANNED_SANDBOX_SOURCE||resolve('web/src/screens/plannedVisitSandboxBooking.tsx'))}';
createRoot(document.getElementById('root')).render(<PlannedVisitSandboxBooking row={{id:'${rid}',version:2}} price={{priceId:'${pid}'}} disabled={false}/>);
`},bundle:true,jsx:'automatic',write:false,plugins:[{name:'qa-local',setup(b){
 b.onResolve({filter:/^\.\.\/api\.ts$|^\.\/privateRead20261124\.ts$/},a=>({path:a.path,namespace:'qa-local'}));
 b.onLoad({filter:/.*/,namespace:'qa-local'},a=>({contents:a.path.includes('privateRead')?'export const usePrivateRead=()=>{};':`
  export const getSessionEpoch=()=>1;
  async function send(method,path,body){
   const r=await fetch(path,{method,headers:{'content-type':'application/json'},body:body===undefined?undefined:JSON.stringify(body)});
   if(!r.ok)throw Error('HTTP '+r.status); return r.json();
  }
  export const get=path=>send('GET',path);
  export const post=(path,body)=>send('POST',path,body);
 `}));
}}]});
const browser=await chromium.launch({executablePath:process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE,args:['--disable-dev-shm-usage']});
const quiet='Отменить тестовый выезд',start='Выезд назначен';
let checks=0;
try{
 for(const width of [390,1440])for(const mode of ['confirm-lost','start-wins','cancel-wins','no-commit','expired','foreign-read']){
  const page=await browser.newPage({viewport:{width,height:900}});
  const requests=[], faults=[];
  page.on('pageerror',e=>faults.push(e.message));
  let status='scheduled';
  let reads=0, confirmCalls=0;
  try{
   await page.route('https://qa-planned.invalid/**',async route=>{
    const req=route.request(),u=new URL(req.url());
    if(u.pathname==='/')return route.fulfill({contentType:'text/html',body:'<div id="root"></div><script src="/bundle.js"></script>'});
    if(u.pathname==='/bundle.js')return route.fulfill({contentType:'text/javascript',body:outputFiles[0].text});
    const path=u.pathname.split('/').at(-1);requests.push([req.method(),path,req.postDataJSON()]);
    if(path==='sandbox-checkout-draft')return route.fulfill({json:{kind:'planned_checkout_draft',reservationId:rid,version:2,priceId:pid,bookingConfirmed:false,orderCreated:false,draftId:did,expiresAt:'2035-01-01T10:00:00Z'}});
    if(path==='sandbox-confirm'){
      confirmCalls++;
      if(mode==='confirm-lost'){status='accepted';return route.abort('failed');}
      if(['no-commit','expired','foreign-read'].includes(mode)&&confirmCalls===1)return route.abort('failed');
      return route.fulfill({json:{ok:true}});
    }
    if(path==='sandbox-cancel'){
      status=mode==='start-wins'?'accepted':'cancelled';
      return mode==='start-wins'?route.fulfill({status:409,json:{error:'planned_booking_changed'}}):route.abort('failed');
    }
    if(path==='sandbox-booking'){
      ++reads;if(mode==='confirm-lost'&&reads===1)return route.fulfill({status:503,json:{error:'test'}});
      return route.fulfill({json:{kind:'sandbox_planned_booking_readback',reservationId:mode==='foreign-read'&&reads>1?did:rid,
         booking:['no-commit','expired','foreign-read'].includes(mode)&&confirmCalls===1?null:{orderId:oid,status,startsAt:'2034-01-01T08:00:00Z',endsAt:'2034-01-01T10:00:00Z'}}});
    }
    return route.abort();
   });
   await page.goto('https://qa-planned.invalid/');
   await page.getByRole('button',{name:'Подготовить тестовый выезд'}).click();
   await page.getByRole('button',{name:'Подтвердить тестовый выезд'}).click();
   if(['no-commit','expired','foreign-read'].includes(mode)){
     await page.getByRole('alert').getByText(/запись пока не найдена/).waitFor();
     assert.equal(await page.getByRole('button',{name:/подтверждение тестового выезда/}).count(),0);
     if(mode==='expired')await page.clock.setFixedTime(new Date('2036-01-01T08:00:00Z'));
     await page.getByRole('button',{name:'Проверить статус записи'}).click();
     if(mode==='no-commit'){
       await page.getByRole('button',{name:'Повторить подтверждение тестового выезда'}).waitFor();
       assert.equal(confirmCalls,1,'readback never auto-resends');
       await page.getByRole('button',{name:'Повторить подтверждение тестового выезда'}).click();
       await page.getByRole('link',{name:'Открыть подтверждённую заявку'}).waitFor();
       const attempts=requests.filter(x=>x[1]==='sandbox-confirm');
       assert.equal(attempts.length,2);
       assert.deepEqual(attempts[0][2],attempts[1][2]);
     }else if(mode==='expired'){
       await page.getByRole('button',{name:'Подготовить тестовый выезд'}).waitFor();
       assert.equal(confirmCalls,1);
     }else{
       await page.getByRole('alert').getByText(/Сервер не подтвердил результат/).waitFor();
       assert.equal(await page.getByRole('button',{name:'Повторить подтверждение тестового выезда'}).count(),0);
       assert.equal(confirmCalls,1);
     }
     assert.deepEqual(faults,[]);
     console.log('PASS',width,mode);checks++;continue;
   }
   if(mode==='confirm-lost'){
     await page.getByRole('alert').waitFor();
     assert.equal(await page.getByRole('button',{name:'Подтвердить тестовый выезд'}).count(),0);
     await page.getByRole('button',{name:'Проверить статус записи'}).click();
   }else{
     await page.getByText('Запланирован',{exact:false}).waitFor();await page.getByRole('textbox',{name:'Причина отмены'}).fill('Изменились планы');
     await page.getByRole('button',{name:quiet}).click();
   }
   await page.getByText(mode==='cancel-wins'?'Отменён':start,{exact:false}).waitFor();
   assert.equal(await page.getByRole('button',{name:quiet}).count(),0);
   assert.equal(await page.getByRole('link',{name:'Открыть подтверждённую заявку'}).getAttribute('href'),'#/order/'+oid);
   assert.equal(requests.filter(x=>x[1]==='sandbox-confirm').length,1);
   assert.equal(requests.filter(x=>x[1]==='sandbox-cancel').length,mode==='confirm-lost'?0:1);
   assert.equal(reads,2);assert.deepEqual(faults,[]);
   console.log('PASS',width,mode);checks++;
  } finally {await page.close();}
 }
} finally {await browser.close();}
assert.equal(checks,12);
