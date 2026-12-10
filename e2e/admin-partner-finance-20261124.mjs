// ADMIN-PARTNER-FINANCE-20261124
// Real React screens, completely synthetic API. No production ledger writes,
// payment, real VIN, phone, partner, financial amount or login are used.
import {build} from 'esbuild';
import {chromium} from 'playwright';

const apiStub=`
  export class ApiError extends Error {constructor(status,code,message,data){super(message);this.status=status;this.code=code;this.data=data;}}
  function request(method,path,body){
    const m=window.__financeMock;
    m.calls.push({method,path,body});
    return new Promise((resolve,reject)=>m.pending.push({method,path,body,resolve,reject}));
  }
  export const getToken=()=>window.__financeToken??null;
  export const get=path=>request('GET',path);
  export const post=(path,body)=>request('POST',path,body);
  export const patch=(path,body)=>request('PATCH',path,body);
  export const put=(path,body)=>request('PUT',path,body);
  export const fmtTime=x=>String(x);
  export const rub=k=>Math.round(Number(k)/100).toLocaleString('ru-RU')+' ₽';
`;
const uiStub=`
  import {createContext,useContext,useState} from 'react';
  export const TestContext=createContext({me:null});
  export const useMe=()=>useContext(TestContext);
  export function useAction(){
    const [busy,setBusy]=useState(false);
    return {busy,run:async(fn)=>{
      setBusy(true);
      try{return await fn();}catch{return undefined;}
      finally{setBusy(false);}
    }};
  }
`;
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {flushSync} from 'react-dom';
    import {TestContext} from './web/src/ui.tsx';
    import {parseAdminRubles} from './web/src/adminFinanceKopecks20261124.ts';
    import {VehicleServicesQueue} from './web/src/screens/vehicleServicesAdmin.tsx';
    import {AdminServiceFinance} from './web/src/screens/adminServiceFinance.tsx';
    import {AdminLedgerReconciliation} from './web/src/screens/adminLedgerReconciliation.tsx';
    import {InsuranceAccessAdmin} from './web/src/screens/insuranceAccessAdmin.tsx';
    window.__financeMock={calls:[],pending:[]};
    window.__parseAdminRubles=parseAdminRubles;
    window.confirm=()=>true;
    function App(){
      const [me,setMe]=useState({id:'admin-A',roles:['admin']});
      const [view,setView]=useState('service');
      window.__financeToken=me?.id??null;
      window.__setFinanceUser=next=>flushSync(()=>setMe(next));
      window.__setFinanceView=setView;
      return <TestContext.Provider value={{me}}>
        <span hidden data-finance-account={me?.id??''}/>
        {view==='service'?<VehicleServicesQueue/>:
          view==='bank'?<AdminServiceFinance/>:view==='ledger'?<AdminLedgerReconciliation/>:<InsuranceAccessAdmin/>}
      </TestContext.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'admin-finance-reliability-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'only-synthetic-finance-transport',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../api.ts'||a.path==='./api.ts')return {path:'api',namespace:'synthetic'};
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')return {path:'ui',namespace:'synthetic'};
    });
    b.onLoad({filter:/./,namespace:'synthetic'},a=>({
      resolveDir:process.cwd(),
      contents:a.path==='ui'?uiStub:apiStub,loader:a.path==='ui'?'tsx':'js'
    }));
  }}],
});
const expect=(pass,msg)=>{if(!pass)throw Error(msg);};
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844},locale:'ru-RU'});
  const runtimeErrors=[];
  page.on('pageerror',e=>runtimeErrors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const count=(method,path)=>page.evaluate(({method,path})=>
    window.__financeMock.pending.filter(x=>x.method===method&&x.path===path).length,
    {method,path});
  const wait=(method,path,n)=>page.waitForFunction(({method,path,n})=>
    window.__financeMock.pending.filter(x=>x.method===method&&x.path===path).length>=n,
    {method,path,n});
  const finish=(method,path,index,kind,value)=>page.evaluate(({method,path,index,kind,value})=>{
    const p=window.__financeMock.pending.filter(x=>x.method===method&&x.path===path)[index];
    if(!p)throw Error('Missing synthetic '+method+' '+path+' '+index);
    p[kind](kind==='reject'?Error(value):value);
  },{method,path,index,kind,value});
  const parse=async value=>page.evaluate(v=>window.__parseAdminRubles(v),value);
  for(const [value,result] of [
    ['1e3',null],['10.001',null],['-1',null],['0',null],['',null],
    ['12,50',1250],['3 500,75',350075],['0.01',1],['100',10000],
    ['999999999999999999999',null],
  ]){
    expect(await parse(value)===result,'Money parser changed amount for '+value);
  }

  // Queue defaults to active; completed financial cases require explicit All.
  const queueUrl=(view,page=1,q='')=>'/api/admin/vehicle-service-requests/page?'+new URLSearchParams({view,page:String(page),q,kind:'insurance',assignment:'all',needsAction:'no'});
  const activeCases=queueUrl('active');
  const cases=queueUrl('all');
  const allCases=()=>page.getByRole('group',{name:'Статус заявок'}).getByRole('button',{name:'Все',exact:true});
  const queue=items=>({items,active:0,history:items.length,action:0,working:0,completed:items.length,stages:{},page:1,pageSize:30});
  const insurers='/api/admin/insurers';
  const inspectors='/api/admin/inspection-partners';
  await wait('GET',activeCases,1);await wait('GET',insurers,1);await wait('GET',inspectors,1);
  expect(await page.getByRole('button',{name:'Активные',exact:true}).getAttribute('aria-pressed')==='true','Queue did not default to active');
  await finish('GET',activeCases,0,'resolve',queue([]));
  await allCases().click();
  await wait('GET',cases,1);
  const record=(id,brand)=>({
    id,kind:'insurance',brand,model:'CI',plate:'CI-000',
    created_at:'2026-01-01',status:'completed',
    has_partner_accrual:false,assigned_to:'synthetic-partner',
  });
  await finish('GET',cases,0,'resolve',queue([record('case-A','PRIVATE-A-TRUCK')]));
  await finish('GET',insurers,0,'resolve',[]);
  await finish('GET',inspectors,0,'resolve',[]);
  await page.getByText(/PRIVATE-A-TRUCK/).waitFor();
  await page.getByText('Подтвердить начисление партнёру').click();
  const amount=page.getByLabel('Сумма начисления, ₽');
  const reason=page.getByLabel('Основание начисления');
  await amount.fill('1e3');
  await reason.fill('Синтетическое подтверждение №CI-1');
  await page.getByRole('button',{name:'Зарегистрировать начисление'}).click();
  await page.getByRole('alert').filter({hasText:'строго до копейки'}).waitFor();
  expect(await count('POST','/api/admin/partner-finance/accruals')===0,
    'Exponential amount entered the financial ledger');
  await amount.fill('23 456,78');
  await page.getByRole('button',{name:'Зарегистрировать начисление'}).click();
  const ledger='/api/admin/partner-finance/accruals';
  await wait('POST',ledger,1);
  const body=await page.evaluate(path=>
    window.__financeMock.calls.find(x=>x.method==='POST'&&x.path===path)?.body,ledger);
  expect(body?.amountKopecks===2345678&&body.requestId==='case-A',
    'Rounded or wrong partner fee: '+JSON.stringify(body));
  await finish('POST',ledger,0,'reject','temporary offline');
  await page.getByRole('alert').filter({hasText:'Финансовая запись не подтверждена'}).waitFor();
  expect(await amount.inputValue()==='23 456,78',
    'Ambiguous failed ledger POST erased user evidence');
  await page.getByRole('button',{name:'Зарегистрировать начисление'}).click();
  await wait('POST',ledger,2);
  await finish('POST',ledger,1,'resolve',{id:'ledger-ci'});
  await wait('GET',cases,2);
  await finish('GET',cases,1,'resolve',queue([]));
  await page.getByText('Заявок в этом направлении пока нет').waitFor();

  // Same React component, different account: no old cases, selected partner,
  // bank draft, or results may be visible while replacement GET is pending.
  await page.evaluate(()=>window.__setFinanceUser({id:'admin-B',roles:['admin']}));
  await wait('GET',activeCases,2);
  expect(await page.getByText(/PRIVATE-A-TRUCK/).count()===0,
    'Prior administrator private case visible after account switch');
  expect(await page.getByRole('button',{name:'Активные',exact:true}).getAttribute('aria-pressed')==='true','Queue filter did not reset after account switch');
  await finish('GET',activeCases,1,'resolve',queue([]));
  await allCases().click();
  await wait('GET',cases,3);
  await finish('GET',cases,2,'reject','network offline after switch');
  await page.getByRole('button',{name:'Повторить загрузку заявок'}).click();
  await wait('GET',cases,4);
  await finish('GET',cases,3,'resolve',{...queue([record('case-B','PRIVATE-B-TRUCK')]),history:61,completed:61});
  await page.getByText(/PRIVATE-B-TRUCK/).waitFor();
  await page.getByText('Страница 1 из 3').waitFor();
  await page.getByRole('button',{name:'Далее',exact:true}).click();
  const cases2=queueUrl('all',2);
  await wait('GET',cases2,1);
  expect(await page.getByText(/PRIVATE-B-TRUCK/).count()===0,'Stale page remains visible');
  await finish('GET',cases2,0,'resolve',{...queue([record('case-older','OLDER-ADMIN-TRUCK')]),history:61,completed:61,page:2});
  await page.getByText('Страница 2 из 3').waitFor();
  await page.getByText(/OLDER-ADMIN-TRUCK/).waitFor();
  const search=page.getByRole('searchbox',{name:'Найти заявку или автомобиль'});
  await search.fill('DAF');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  const found=queueUrl('all',1,'DAF');
  await wait('GET',found,1);
  expect(await search.isVisible(),'Search vanished during pending read');
  await finish('GET',found,0,'resolve',queue([{...record('wrong','WRONG-KIND'),kind:'inspection'}]));
  await page.getByText(/Получены некорректные данные/).waitFor();
  expect(await page.getByText(/WRONG-KIND/).count()===0,'Unexpected queue kind accepted');

  // Manual bank audit on a real React component with a synthetic booking.
  await page.evaluate(()=>window.__setFinanceView('bank'));
  const bank='/api/admin/service-finance';
  await wait('GET',bank,1);
  const row=id=>({
    id,number:'CI-5',center_name:'SYNTHETIC SERVICE B',
    client_name:'CI CLIENT',invoiced_at:'2026-01-01',
    payment_required:true,fee_base_amount:250000,amount:250000,
    parts_amount:0,client_fee:12500,commission:12500,
    toPay:262500,payout:237500,netReceived:0,outstanding:262500,
    status:'closed',paymentStatus:'awaiting_payment',discount:0,
    recoveryNeeded:false,payoutReady:false,
  });
  await finish('GET',bank,0,'resolve',[row('booking-B')]);
  await page.getByText('SYNTHETIC SERVICE B',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Сверить оплату / возврат'}).click();
  const events='/api/admin/bookings/booking-B/payment-events';
  await wait('GET',events,1);
  await finish('GET',events,0,'resolve',{
    invoice:{number:'CI-5',paymentRequired:true,total:262500,
      received:0,refunded:0,outstanding:262500,recoveryNeeded:false},events:[],
  });
  await page.getByText('Ручная банковская сверка',{exact:false}).waitFor();
  const bankAmount=page.getByLabel('Сумма, ₽');
  const bankReference=page.getByLabel('Номер реальной банковской / кассовой операции');
  await bankAmount.fill('0.001');
  await bankReference.fill('CI BANK REFERENCE');
  expect(await page.getByRole('button',{name:'Записать поступление'}).isDisabled(),
    'Rounded fractional kopecks allowed in a manual bank entry');
  await bankAmount.fill('1 250,50');
  await page.getByRole('button',{name:'Записать поступление'}).click();
  await wait('POST',events,1);
  const bankBody=await page.evaluate(path=>
    window.__financeMock.calls.find(x=>x.method==='POST'&&x.path===path)?.body,events);
  expect(bankBody.amount===125050&&bankBody.reference==='CI BANK REFERENCE',
    'Bank entry amount is not exact kopecks');
  await finish('POST',events,0,'resolve',{id:'bank-entry-B'});
  await wait('GET',events,2);await wait('GET',bank,2);
  await finish('GET',events,1,'resolve',{
    invoice:{number:'CI-5',paymentRequired:true,total:262500,
      received:125050,refunded:0,outstanding:137450,recoveryNeeded:false},events:[],
  });
  await finish('GET',bank,1,'resolve',[row('booking-B')]);
  await page.getByText('SYNTHETIC SERVICE B',{exact:false}).waitFor();

  const previousBank=await count('GET',bank);
  await page.evaluate(()=>window.__setFinanceUser({id:'admin-C',roles:['admin']}));
  await wait('GET',bank,previousBank+1);
  expect(await page.getByText('SYNTHETIC SERVICE B',{exact:false}).count()===0,
    'Bank registry leaked after administrator switch');
  await finish('GET',bank,previousBank,'reject','offline bank');
  await page.getByRole('button',{name:'Повторить загрузку финансов'}).click();
  await wait('GET',bank,previousBank+2);
  await finish('GET',bank,previousBank+1,'resolve',[]);

  // Insurance access switch must never be based on cached previous-user
  // registration state or force enabled before actual GET success.
  await page.evaluate(()=>window.__setFinanceView('access'));
  const access='/api/admin/insurance-access';
  await wait('GET',access,1);
  await finish('GET',access,0,'reject','offline access');
  await page.getByRole('button',{name:'Повторить загрузку настроек'}).click();
  await wait('GET',access,2);
  await finish('GET',access,1,'resolve',{
    registrationOpen:false,primaryConfigured:true,registeredCount:3,
  });
  await page.getByRole('button',{name:/Регистрация новых партнёров закрыта/}).click();
  const toggle='/api/admin/settings/insurancePartners';
  await wait('PUT',toggle,1);
  const allowed=await page.evaluate(path=>
    window.__financeMock.calls.find(x=>x.method==='PUT'&&x.path===path)?.body,toggle);
  expect(allowed.registrationOpen===true,'Unexpected partner registration state');
  await finish('PUT',toggle,0,'resolve',{ok:true});
  await wait('GET',access,3);
  await finish('GET',access,2,'resolve',{
    registrationOpen:true,primaryConfigured:true,registeredCount:3,
  });
  await page.getByRole('button',{name:/Регистрация новых партнёров разрешена/}).waitFor();
  await page.evaluate(()=>window.__setFinanceUser({id:'non-admin',roles:['client']}));
  await page.getByText(/доступно только администратору/).waitFor();
  expect(await page.getByRole('button',{name:/Регистрация новых партнёров разрешена/}).count()===0,
    'Non-admin retained private registration toggle');
  // Internal ledger scan: actual React controls with synthetic transport.
  // Neither a bank operation nor a production account is used.
  await page.setViewportSize({width:1280,height:900});
  await page.evaluate(()=>{window.__setFinanceUser({id:'ledger-admin-A',roles:['admin']});window.__setFinanceView('ledger');});
  const scans='/api/admin/payment-ledger-scans';
  const history='/api/admin/payment-ledger-exceptions';
  const button=name=>page.getByRole('button',{name,exact:true});
  await button('Открыть сверку').waitFor();
  expect(await count('POST',scans)===0&&await count('GET',history+'?limit=100')===0,'Eager ledger request');
  await button('Открыть сверку').click();
  const from=page.getByLabel('С даты',{exact:true}),until=page.getByLabel('До даты (не включая)',{exact:true});
  await from.fill('2026-11-29');await until.fill('2026-11-29');
  expect(await button('Создать запуск сверки').isDisabled(),'Empty date interval enabled');
  await until.fill('2028-11-30');
  expect(await button('Создать запуск сверки').isDisabled(),'Overlong interval enabled');
  await until.fill('2026-11-30');
  await button('Создать запуск сверки').click();
  await wait('POST',scans,1);
  const calls=(method,path)=>page.evaluate(({method,path})=>window.__financeMock.calls.filter(x=>x.method===method&&x.path===path),{method,path});
  const initial=(await calls('POST',scans))[0].body;
  expect(initial.fromDate==='2026-11-29'&&initial.untilDate==='2026-11-30'&&initial.batchSize===25,'Wrong date or bounded page size');
  await finish('POST',scans,0,'reject','ambiguous start');
  await page.getByRole('alert').filter({hasText:'ambiguous start'}).waitFor();
  expect(await from.isDisabled()&&await until.isDisabled(),'Ambiguous start parameters editable');
  expect(await page.getByLabel('ID запуска для восстановления').inputValue()===initial.runId,'Lost run ID');
  await button('Повторить тот же запуск').click();
  await wait('POST',scans,2);
  expect(JSON.stringify((await calls('POST',scans))[1].body)===JSON.stringify(initial),'Ambiguous start created another ID');
  const baseRun={id:initial.runId,fromDate:initial.fromDate,untilDate:initial.untilDate,batchSize:25,state:'pending',pageVersion:0,unknownCount:'0',inconsistentCount:'0',internallyLinkedCount:'0',coverage:'partial',bankOutcomeConfirmed:false};
  await finish('POST',scans,1,'resolve',{created:false,run:baseRun});
  await page.getByText('Запуск создан',{exact:true}).waitFor();
  await page.setViewportSize({width:320,height:720});
  const runPath=scans+'/'+initial.runId,advancePath=runPath+'/advance';
  await button('Проверить следующий пакет').click();
  await wait('POST',advancePath,1);
  expect((await calls('POST',advancePath))[0].body.expectedPageVersion===0,'Wrong initial version');
  await finish('POST',advancePath,0,'reject','lost page response');
  await page.getByText(/Ответ пакета не подтверждён/).waitFor();
  expect(await button('Проверить следующий пакет').isDisabled(),'Uncertain page can advance without reread');
  await button('Получить сохранённый прогресс').click();
  await wait('GET',runPath,1);
  const saved={...baseRun,state:'running',pageVersion:1,inconsistentCount:'1',internallyLinkedCount:'24'};
  await finish('GET',runPath,0,'resolve',saved);
  await page.getByText('Обход не завершён',{exact:true}).waitFor();
  await button('Проверить следующий пакет').click();
  await wait('POST',advancePath,2);
  expect((await calls('POST',advancePath))[1].body.expectedPageVersion===1,'Resume used obsolete version');
  await finish('POST',advancePath,1,'resolve',{advanced:true,run:{...saved,state:'exhausted',pageVersion:2,unknownCount:'1'}});
  await page.getByText('Обход завершён. Это не подтверждение банковских платежей.',{exact:true}).waitFor();
  expect(await button('Проверить следующий пакет').isDisabled(),'Exhausted scan can advance');
  await button('Загрузить историю расхождений').click();
  const listPath=history+'?limit=100',caseId='00000000-0000-4000-8000-000000000091';
  await wait('GET',listPath,1);
  const item={paymentId:caseId,firstSeenAt:'2026-11-29T12:00:00Z',lastSeenAt:'2026-11-29T12:00:00Z',distinctEvidence:'1'};
  await finish('GET',listPath,0,'resolve',{items:[item],truncated:true});
  await page.getByText(/Показаны последние 100 случаев/).waitFor();
  await page.getByRole('button',{name:new RegExp(caseId)}).click();
  const detailPath=history+'/'+caseId+'?limit=100';
  await wait('GET',detailPath,1);
  await finish('GET',detailPath,0,'resolve',{...item,truncated:false,evidence:[{id:'1',reason:'linked_posting_mismatch',grossRecordedMinor:'900719925474099301',linkedBalanceMinor:'-1',lastSeenAt:item.lastSeenAt},{id:'2',reason:'invalid_recorded_total',grossRecordedMinor:null,linkedBalanceMinor:null,lastSeenAt:item.lastSeenAt}]});
  await page.getByText('9007199254740993,01 ₽',{exact:true}).waitFor();
  await page.getByText('−0,01 ₽',{exact:true}).waitFor();
  expect(await page.getByText('Не установлено',{exact:true}).count()===2,'Unknown amount displayed as zero');
  await button('Закрыть историю').click();
  await page.getByRole('button',{name:new RegExp(caseId)}).click();
  await wait('GET',detailPath,2);
  await page.evaluate(()=>window.__setFinanceUser({id:'ledger-admin-B',roles:['admin']}));
  await page.locator('[data-finance-account="ledger-admin-B"]').waitFor({state:'attached'});
  expect(await page.getByLabel('ID запуска для восстановления').inputValue()==='','Run ID leaked across admin accounts');
  await finish('GET',detailPath,1,'resolve',{...item,truncated:false,evidence:[{id:'3',reason:'linked_posting_mismatch',grossRecordedMinor:'123456789',linkedBalanceMinor:'1',lastSeenAt:item.lastSeenAt}]});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await page.getByText(caseId,{exact:true}).count()===0,'Delayed private detail leaked across accounts');
  expect(await page.getByText('1234567,89 ₽',{exact:true}).count()===0,'Late private amount leaked across accounts');
  // A saved run can be opened without manually copying its UUID.
  await page.getByLabel('Статус запуска').selectOption('running');
  await button('Загрузить сохранённые запуски').click();
  const savedList=scans+'?state=running&limit=20';
  await wait('GET',savedList,1);
  const savedId='00000000-0000-4000-9000-000000000094';
  const savedRow={...saved,id:savedId,createdAt:'2026-11-29T12:00:00Z',updatedAt:'2026-11-29T13:00:00Z'};
  await finish('GET',savedList,0,'resolve',{items:[savedRow],hasMore:true,nextRunId:savedId});
  await page.getByRole('button',{name:new RegExp(savedId)}).waitFor();
  await button('Следующая страница запусков').click();
  const page2=savedList+'&beforeRunId='+savedId;
  await wait('GET',page2,1);
  const nextId='00000000-0000-4000-9000-000000000093';
  await finish('GET',page2,0,'resolve',{items:[{...savedRow,id:nextId}],hasMore:false,nextRunId:null});
  await page.getByRole('button',{name:new RegExp(nextId)}).click();
  const reopen=scans+'/'+nextId;
  await wait('GET',reopen,1);
  expect(await button('Проверить следующий пакет').count()===0,'Stale list enabled advance before fresh checkpoint');
  await finish('GET',reopen,0,'resolve',{...saved,id:nextId,pageVersion:4});
  await button('Проверить следующий пакет').waitFor();
  expect(await page.getByText(/Пакетов: 4/).count()===1,'Registry selection failed to read latest checkpoint');
  await page.getByLabel('Статус запуска').selectOption('exhausted');
  expect(await page.getByRole('button',{name:new RegExp(nextId)}).count()===0,'Old filter retained list rows');
  await button('Загрузить сохранённые запуски').click();
  const completedList=scans+'?state=exhausted&limit=20';
  await wait('GET',completedList,1);
  await page.evaluate(()=>window.__setFinanceUser({id:'ledger-admin-C',roles:['admin']}));
  await page.locator('[data-finance-account="ledger-admin-C"]').waitFor({state:'attached'});
  expect(await page.getByLabel('Статус запуска').inputValue()==='all','Old filter retained across accounts');
  await finish('GET',completedList,0,'resolve',{items:[{...savedRow,state:'exhausted'}],hasMore:false,nextRunId:null});
  await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
  expect(await page.getByRole('button',{name:new RegExp(savedId)}).count()===0,'Delayed registry leaked across accounts');
  await page.evaluate(()=>window.__setFinanceUser({id:'ledger-client',roles:['client']}));
  await page.getByText('Внутренняя сверка платежей',{exact:true}).waitFor({state:'detached'});
  expect(await count('POST',scans)===2&&await count('POST',advancePath)===2,'Unexpected scan POST retry');
  expect(runtimeErrors.length===0,'React runtime errors: '+runtimeErrors.join('; '));
  console.log('PASS: exact financial kopecks, no old admin data, bank retry and insurer switch');
}finally{await browser.close();}
