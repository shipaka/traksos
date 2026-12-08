// Partner account isolation regression. Actual React UI with controlled synthetic API.
import {build} from 'esbuild';
import {chromium} from 'playwright';
const ui=`
import {createContext,useContext,useState} from 'react';
export const C=createContext({me:null,mode:'insurer',route:[]});
export const useMe=()=>useContext(C);
export const useRoute=()=>useContext(C).route;
export const useAction=()=>{const [busy,setBusy]=useState(false);
  return {busy,run:async(fn)=>{setBusy(true);try{return await fn();}
  catch{return undefined;}finally{setBusy(false);}}};};
`;
const api=`
function request(method,path,body){
  const mock=window.__partnerMock;
  const record={method,path,body};
  mock.calls.push(record);
  return new Promise((resolve,reject)=>mock.pending.push({...record,resolve,reject}));
}
export const get=path=>request('GET',path);
export const patch=(path,body)=>request('PATCH',path,body);
export const fmtTime=x=>String(x);
export function onEvent(fn){
  window.__partnerMock.subscribers.push(fn);
  return ()=>{window.__partnerMock.subscribers=window.__partnerMock.subscribers.filter(x=>x!==fn);}
}
`;
const bundle=await build({
  stdin:{contents:`
    import React,{useState} from 'react';
    import {createRoot} from 'react-dom/client';
    import {C} from './web/src/ui.tsx';
    import {InsurerCabinet,InsurerChats} from './web/src/screens/insurer.tsx';
    import {inspectionStatusLabel,partnerCaseDisplayNumber} from './web/src/insurancePresentation.ts';
    window.__caseLabels={inspectionStatusLabel,partnerCaseDisplayNumber};
    window.__partnerMock={calls:[],pending:[],subscribers:[]};
    function App(){
      const [me,setMe]=useState({id:'insurer-A',roles:['insurer']});
      const [mode,setMode]=useState('insurer');
      const [route,setRoute]=useState(['insurance']);
      const [view,setView]=useState('chat');
      Object.assign(window,{__partnerSetMe:setMe,__partnerSetMode:setMode,
        __partnerSetRoute:setRoute,__partnerSetView:setView});
      return <C.Provider value={{me,mode,route}}>
        {view==='chat'?<InsurerChats/>:<InsurerCabinet inspectionOnly={view==='inspection'||view==='inspection-finance'} financeOnly={view==='inspection-finance'||view==='insurance-finance'}/>}
      </C.Provider>;
    }
    createRoot(document.getElementById('root')).render(<App/>);
  `,resolveDir:process.cwd(),sourcefile:'insurer-reliability-entry.tsx',loader:'tsx'},
  bundle:true,write:false,platform:'browser',format:'iife',jsx:'automatic',
  plugins:[{name:'synthetic-api',setup(b){
    b.onResolve({filter:/./},a=>{
      if(a.path==='../ui.tsx'||a.path==='./web/src/ui.tsx')
        return {path:'ui',namespace:'stub'};
      if(a.path==='../api.ts')return {path:'api',namespace:'stub'};
    });
    b.onLoad({filter:/./,namespace:'stub'},a=>({
      resolveDir:process.cwd(),
      contents:a.path==='ui'?ui:api,loader:a.path==='ui'?'tsx':'js'
    }));
  }}],
});
const assertion=(ok,label)=>{if(!ok)throw Error(label);};
const caseRow=(id,brand)=>({id,kind:'insurance',brand,model:'CI',plate:'CI-000',
  status:'sent_to_partner',insurance_stage:'received',created_at:'2026-01-01'});
const visit=(id,plate)=>({id,kind:'inspection',status:'sent_to_partner',
  brand:'DAF',model:'XF',plate,year:2022,created_at:'2026-01-01'});
const finance=amount=>({entries:[],totals:[
  {kind:'insurance',accrued:amount,paid:'0',balance:amount},
  {kind:'inspection',accrued:'0',paid:'0',balance:'0'}]});
const browser=await chromium.launch();
try{
  const page=await browser.newPage({viewport:{width:390,height:844}});
  const errors=[];page.on('pageerror',e=>errors.push(e.message));
  await page.setContent('<!doctype html><html lang="ru"><body><div id="root"></div></body></html>');
  await page.addScriptTag({content:bundle.outputFiles[0].text});
  const labels=await page.evaluate(()=>{
    const {inspectionStatusLabel,partnerCaseDisplayNumber}=window.__caseLabels;
    const id='12345678-1234-4321-8765-123456789abc';
    return {statuses:['sent_to_partner','completed','rejected','cancelled','future_status'].map(inspectionStatusLabel),
      compact:partnerCaseDisplayNumber({id}),published:partnerCaseDisplayNumber({id,number:'TO-2026-7'}),
      legacy:partnerCaseDisplayNumber({id:'same-case'})};
  });
  assertion(JSON.stringify(labels.statuses)===JSON.stringify(['В обработке','Завершён','Отклонён','Отменён','Статус не определён']), 'Unexpected inspection status labels');
  assertion(labels.compact==='12345678…9abc'&&labels.published==='TO-2026-7'&&labels.legacy==='same-case','Wrong compact case reference');
  const Q='/api/insurer/requests',C=Q+'/page?view=all&page=1&q=',P=Q+'/page?view=active&page=1&q=&group=action',V='/api/insurer/inspections/page?view=active&page=1&q=',D='/api/insurer/inspections/same-case',F='/api/insurer/finance';
  const n=(path,method='GET')=>page.evaluate(({path,method})=>
    window.__partnerMock.pending.filter(x=>x.path===path&&x.method===method).length,{path,method});
  const wait=(path,count,method='GET')=>page.waitForFunction(({path,count,method})=>
    window.__partnerMock.pending.filter(x=>x.path===path&&x.method===method).length>=count,
    {path,count,method});
  const finish=(path,index,outcome,data,method='GET')=>page.evaluate(
    ({path,index,outcome,data,method})=>{
      const x=window.__partnerMock.pending.filter(x=>x.path===path&&x.method===method)[index];
      if(!x)throw Error('missing '+path+' '+index);
      x[outcome](outcome==='reject'?Error(data):data);
    },{path,index,outcome,data,method});

  const result=items=>({items,active:items.length,history:0,action:items.length,working:0,completed:0,stages:{received:items.length},page:1,pageSize:30});
  await wait(C,1);await finish(C,0,'resolve',result([caseRow('one','PRIVATE-INSURER-A')]));
  await page.getByText(/PRIVATE-INSURER-A/).waitFor();
  await page.evaluate(()=>window.__partnerSetMe({id:'insurer-B',roles:['insurer']}));
  await wait(C,2);
  assertion(await page.getByText(/PRIVATE-INSURER-A/).count()===0,
    'Old insurer chat remained after sign in');
  await finish(C,1,'reject','offline');
  await page.getByRole('button',{name:'Повторить загрузку чатов'}).click();
  await wait(C,3);await finish(C,2,'resolve',{...result([caseRow('two','INSURER-B')]),active:31,action:31,stages:{received:31}});
  await page.getByText(/INSURER-B/).waitFor();
  await page.getByRole('button',{name:'Далее',exact:true}).click();
  const C2=Q+'/page?view=all&page=2&q=';
  await wait(C2,1);
  assertion(await page.getByText(/INSURER-B/).count()===0,'Old chat page remains visible');
  await finish(C2,0,'resolve',{...result([caseRow('older-chat','OLDER-CHAT')]),active:31,action:31,stages:{received:31},page:2});
  await page.getByRole('link',{name:/OLDER-CHAT/}).waitFor();

  const q=await n(P),v=await n(V),f=await n(F);
  await page.evaluate(()=>window.__partnerSetView('cabinet'));
  await wait(P,q+1);await wait(V,v+1);await wait(F,f+1);
  const multi=(items,page=1)=>({...result(items),active:61,action:61,stages:{received:61},page});
  await finish(P,q,'resolve',multi([caseRow('two','INSURER-B')]));
  await page.getByText('Страница 1 из 3').waitFor();
  await page.getByRole('button',{name:'Далее',exact:true}).click();
  const P2=Q+'/page?view=active&page=2&q=&group=action';
  await wait(P2,1);
  assertion(await page.getByText(/INSURER-B/).count()===0,'Old page remains visible during new read');
  await finish(P2,0,'resolve',multi([caseRow('older','OLDER-INSURANCE')],2));
  await page.getByText('Страница 2 из 3').waitFor();
  await page.getByText(/OLDER-INSURANCE/).first().waitFor();
  await page.getByRole('button',{name:'Назад',exact:true}).click();
  await wait(P,q+2);
  await finish(P,q+1,'resolve',multi([caseRow('two','INSURER-B')]));
  const search=page.getByRole('searchbox',{name:'Найти автомобиль'});
  await search.fill('DAF XF');
  assertion(await search.inputValue()==='DAF XF','Search draft lost while typing');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  const PS=Q+'/page?view=active&page=1&q=DAF+XF&group=action';
  await wait(PS,1);
  assertion(await search.isVisible(),'Search control vanished during pending read');
  await finish(PS,0,'resolve',{...multi([caseRow('wrong','WRONG-PAGE')]),page:2});
  await page.getByText(/Некорректный ответ от сервера/).waitFor();
  assertion(await page.getByText(/WRONG-PAGE/).count()===0,'Wrong page accepted');
  await page.getByRole('button',{name:'Сбросить поиск'}).click();
  await wait(P,q+3);
  await finish(P,q+2,'resolve',multi([caseRow('two','INSURER-B')]));
  await finish(V,v,'resolve',result([visit('inspect-B','B-PLATE')]));
  await finish(F,f,'resolve',finance('123456'));
  await page.getByRole('button',{name:'Финансы'}).click();
  await page.getByText(/1\s*234,56\s*₽/).first().waitFor();
  const q1=await n(P),v1=await n(V),f1=await n(F);
  await page.evaluate(()=>window.__partnerSetMe({id:'insurer-C',roles:['insurer']}));
  await wait(P,q1+1);await wait(V,v1+1);await wait(F,f1+1);
  await page.getByRole('button',{name:'Финансы'}).click();
  assertion(await page.getByText(/1\s*234,56\s*₽/).count()===0,
    'Private financial balance survived account switch');
  await finish(F,f1,'reject','offline finance');
  await page.getByRole('button',{name:'Повторить загрузку финансов'}).click();
  await wait(F,f1+2);
  await finish(F,f1+1,'resolve',finance('2500'));
  await page.getByText(/25,00\s*₽/).first().waitFor();
  await finish(P,q1,'resolve',result([caseRow('three','INSURER-C')]));
  await finish(V,v1,'resolve',result([]));

  const oldV=await n(D),oldF=await n(F);
  await page.evaluate(()=>{
    window.__partnerSetMe({id:'inspector-A',roles:['inspection_operator']});
    window.__partnerSetMode('inspection');
    window.__partnerSetRoute(['inspections','same-case']);
    window.__partnerSetView('inspection');
  });
  await wait(D,oldV+1);await wait(F,oldF+1);
  await finish(D,oldV,'resolve',visit('same-case','SECRET-INSPECT-A'));
  await finish(F,oldF,'resolve',finance('0'));
  await page.getByRole('heading',{name:'Техосмотр №same-case'}).waitFor();
  const complete=page.getByRole('button',{name:'Внести результат техосмотра'});
  assertion(await complete.isDisabled(),'Unchecked inspection can be completed');
  for(const label of ['Проверка документов','Осмотр транспортного средства','Результат проверки'])
    await page.getByRole('checkbox',{name:label}).check();
  await page.getByRole('textbox',{name:'Комментарий / результат осмотра'})
    .fill('Выполнены синтетические проверки оператора A');
  assertion(!await complete.isDisabled(),'Fully verified inspection cannot be submitted');

  const oldV2=await n(D);
  await page.evaluate(()=>window.__partnerSetMe({id:'inspector-B',roles:['inspection_operator']}));
  await wait(D,oldV2+1);
  assertion(await page.getByText('SECRET-INSPECT-A').count()===0,
    'Other inspector details visible after account switch');
  await finish(D,oldV2,'resolve',visit('same-case','INSPECT-B'));
  await page.getByRole('heading',{name:'Техосмотр №same-case'}).waitFor();
  assertion(await complete.isDisabled(),'Old inspector ticks authorised a new account');
  await page.getByRole('textbox',{name:'Комментарий / результат осмотра'})
    .fill('Выполнены проверки реальным оператором B в синтетическом тесте');
  for(const label of ['Проверка документов','Осмотр транспортного средства','Результат проверки'])
    await page.getByRole('checkbox',{name:label}).check();
  await complete.click();
  const patch='/api/insurer/inspections/same-case';
  await wait(patch,1,'PATCH');
  const body=await page.evaluate(path=>window.__partnerMock.calls.find(x=>
    x.method==='PATCH'&&x.path===path)?.body,patch);
  assertion(body?.status==='completed'&&body.note.includes('оператором B'),
    'Unexpected inspection decision or previous user comment');
  await finish(patch,0,'resolve',{status:'completed'},'PATCH');
  await wait(D,oldV2+2);
  await finish(D,oldV2+1,'resolve',{...visit('same-case','INSPECT-B'),status:'completed'});
  await page.getByText('Заявка завершена').waitFor();
  const nextDetail='/api/insurer/inspections/another-case';
  await page.evaluate(()=>window.__partnerSetRoute(['inspections','another-case']));
  await wait(nextDetail,1);
  assertion(await page.getByText('INSPECT-B').count()===0,'Previous detail visible during route switch');
  await finish(nextDetail,0,'reject','Назначенный техосмотр не найден');
  await page.getByText(/Не удалось загрузить техосмотр/).waitFor();
  const uuid='12345678-1234-4321-8765-123456789abc';
  const uuidPath='/api/insurer/inspections/'+uuid;
  await page.evaluate(id=>window.__partnerSetRoute(['inspections',id]),uuid);
  await wait(uuidPath,1);
  await finish(uuidPath,0,'resolve',visit(uuid,'UUID-PLATE'));
  const compactHeading=page.getByRole('heading',{name:'Техосмотр №12345678…9abc'});
  await compactHeading.waitFor();
  assertion(await compactHeading.getAttribute('title')===uuid,'Full ID is not available on the compact reference');
  await page.locator('.and20-state').getByText('В обработке',{exact:true}).waitFor();
  const beforeList=await n(V);
  await page.evaluate(()=>window.__partnerSetRoute(['inspections']));
  await wait(V,beforeList+1);
  await finish(V,beforeList,'resolve',{...result([visit('new-active','ACTIVE-PLATE')]),active:1,history:105,completed:105,stages:{}});
  await page.getByText('ACTIVE-PLATE',{exact:false}).waitFor();
  await page.getByRole('button',{name:'История техосмотров'}).click();
  const HV='/api/insurer/inspections/page?view=history&page=1&q=';
  await wait(HV,1);
  await finish(HV,0,'resolve',{...result([{...visit('older-inspection','OLD-PLATE'),status:'completed'}]),active:1,action:1,history:105,completed:105,stages:{}});
  await page.getByText('Страница 1 из 4 · Всего: 105').waitFor();
  await page.getByText('OLD-PLATE',{exact:false}).waitFor();
  // Dedicated finance route must not be interpreted as a case ID, or load
  // queues; role changes with the same account invalidate the resource.
  const beforeFinance=await n(F);
  const marker=await page.evaluate(()=>window.__partnerMock.calls.length);
  await page.evaluate(()=>{window.__partnerSetRoute(['inspections','finance']);window.__partnerSetView('inspection-finance');});
  await wait(F,beforeFinance+1);
  await finish(F,beforeFinance,'resolve',{entries:[
    {id:'private',kind:'insurance',entry_type:'accrual',amount_kopecks:'999999',note:'SECRET-INSURANCE-FINANCE',created_at:'2026-01-01'},
    {id:'visible',kind:'inspection',entry_type:'accrual',amount_kopecks:'5678',note:'INSPECT-FINANCE',created_at:'2026-01-01'}
  ],totals:[{kind:'insurance',accrued:'999999',paid:'0',balance:'999999'},{kind:'inspection',accrued:'5678',paid:'0',balance:'5678'}]});
  await page.getByText('INSPECT-FINANCE').waitFor();
  assertion(await page.getByText('SECRET-INSURANCE-FINANCE').count()===0,'Inspector saw insurance finance');
  assertion(await page.getByText(/9\\s*999,99/).count()===0,'Insurance balance leaked');
  assertion(await page.getByRole('link',{name:'← К рабочему столу'}).getAttribute('href')==='#/inspections','Wrong return route');
  assertion(await page.evaluate(marker=>window.__partnerMock.calls.slice(marker).every(x=>x.path==='/api/insurer/finance'),marker),'Finance opened a queue or case');
  const switchF=await n(F);
  await page.evaluate(()=>{window.__partnerSetMe({id:'inspector-B',roles:['insurer']});window.__partnerSetMode('insurer');window.__partnerSetRoute(['insurance','finance']);window.__partnerSetView('insurance-finance');});
  await wait(F,switchF+1);
  assertion(await page.getByText('INSPECT-FINANCE').count()===0,'Previous role finance survived');
  await finish(F,switchF,'resolve',finance('1234'));
  await page.getByText(/12,34\\s*₽/).first().waitFor();
  assertion(await page.getByRole('link',{name:'← К рабочему столу'}).getAttribute('href')==='#/insurance','Wrong insurer return route');
  assertion(errors.length===0,'React exceptions: '+errors.join('; '));
  console.log('PASS: insurer finance/queues/chat isolation and actual inspector checklist');
}finally{await browser.close();}
