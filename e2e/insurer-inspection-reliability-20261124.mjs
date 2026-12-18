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
        {view==='chat'?<InsurerChats/>:<InsurerCabinet inspectionOnly={view==='inspection'}/>}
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
      x[outcome](outcome==='reject'?(typeof data==='string'?Error(data):Object.assign(Error(data.message),data)):data);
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

  // QA24H-38-07: same-case background GET restores the actual caret/selection.
  const noteA=page.getByRole('textbox',{name:'Комментарий / результат осмотра'});
  const draftA=await noteA.inputValue();
  await noteA.focus();
  await noteA.evaluate(el=>el.setSelectionRange(4,12,'backward'));
  const detailBeforeLive=await n(D);
  await page.evaluate(()=>window.__partnerMock.subscribers.forEach(fn=>fn({type:'vehicle_service'})));
  await wait(D,detailBeforeLive+1);
  assertion(await noteA.count()===0,'Stale inspection remained actionable during background read');
  await finish(D,detailBeforeLive,'resolve',visit('same-case','SECRET-INSPECT-A'));
  await page.waitForFunction(()=>document.activeElement?.id==='inspection-note-same-case');
  assertion(await noteA.inputValue()===draftA,'Inspection draft lost on same-case refresh');
  assertion(await noteA.evaluate(el=>el.selectionStart===4&&el.selectionEnd===12&&el.selectionDirection==='backward'),'Inspection selection lost');
  // QA24H-38-08: explicit refusal must not permit another PATCH before consent readback.
  const refuse=page.getByRole('button',{name:'Отказать с указанием причины'});
  const patchA=await n(D,'PATCH'),beforeRefused=await n(D);
  await refuse.click();await wait(D,patchA+1,'PATCH');
  await finish(D,patchA,'reject',{status:403,code:'offer_required',message:'Примите новые условия'},'PATCH');
  await wait(D,beforeRefused+1);await finish(D,beforeRefused,'resolve',visit('same-case','SECRET-INSPECT-A'));
  await page.getByText(/Примите новые условия/).waitFor();
  assertion(await refuse.isDisabled()&&await complete.isDisabled(),'Decision unlocked after consent refusal');
  assertion(await noteA.inputValue()===draftA,'Consent refusal lost draft');
  const terms='/api/me/offers';
  const check=page.getByRole('button',{name:'Проверить принятие условий'});
  const consent=(accepted)=>[{audience:'inspection',accepted,current:{id:'inspection-v2',audience:'inspection'}},{audience:'privacy',accepted:true,current:{id:'privacy-v2',audience:'privacy'}}];
  await check.click();await wait(terms,1);await finish(terms,0,'resolve',consent(false));
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Проверить принятие условий'))?.disabled);
  assertion(await refuse.isDisabled(),'Unaccepted conditions unlocked the write');
  const afterTerms=await n(D);
  await check.click();await wait(terms,2);await finish(terms,1,'resolve',consent(true));
  await wait(D,afterTerms+1);await finish(D,afterTerms,'resolve',visit('same-case','SECRET-INSPECT-A'));
  await page.waitForFunction(()=>!Array.from(document.querySelectorAll('button')).find(b=>b.textContent.includes('Отказать с указанием причины'))?.disabled);
  assertion(await noteA.inputValue()===draftA,'Consent readback lost draft');
  assertion(await n(D,'PATCH')===patchA+1,'Consent readback automatically repeated PATCH');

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
  const patch='/api/insurer/inspections/same-case';
  const beforePatchB=await n(patch,'PATCH');
  await complete.click();
  await wait(patch,beforePatchB+1,'PATCH');
  const body=await page.evaluate(({path,index})=>window.__partnerMock.calls.filter(x=>
    x.method==='PATCH'&&x.path===path)[index]?.body,{path:patch,index:beforePatchB});
  assertion(body?.status==='completed'&&body.note.includes('оператором B'),
    'Unexpected inspection decision or previous user comment');
  await finish(patch,beforePatchB,'resolve',{status:'completed'},'PATCH');
  await wait(D,oldV2+2);
  await finish(D,oldV2+1,'resolve',{...visit('same-case','INSPECT-B'),status:'completed',vin:'XTEST000000000001',year:2022,result_at:'2026-12-13T21:24:30Z',updated_at:'2026-12-14T08:00:00Z'});
  await page.getByText('VIN: XTEST000000000001',{exact:true}).waitFor();
  await page.getByText('Первое событие текущего результата в журнале TrakSOS: 2026-12-13T21:24:30Z. Это не дата выдачи диагностической карты.',{exact:true}).waitFor();
  assertion(await page.getByText(/2026-12-14T08:00:00Z/).count()===0,'Updated date confused with result event');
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
  const longComment='Ж'.repeat(80),longStaffNote='Й'.repeat(82);
  await finish(V,beforeList,'resolve',{...result([{...visit('new-active','ACTIVE-PLATE'),comment:longComment,staff_note:longStaffNote}]),active:1,history:105,completed:105,stages:{}});
  await page.getByText('ACTIVE-PLATE',{exact:false}).waitFor();
  // QA24H-122-01: actual mobile queue component, not the detail view.
  const card=page.locator('article').filter({hasText:'ACTIVE-PLATE'});
  await card.evaluate(e=>{e.style.width='238px';});
  for(const content of [longComment,longStaffNote]){
    const line=card.getByText(content,{exact:true});
    const actual=await line.evaluate(e=>{
      const q=document.createRange();q.selectNodeContents(e);
      const lines=[...q.getClientRects()],r=e.getBoundingClientRect();
      return {lines:lines.length,contained:lines.every(x=>x.left>=r.left-1&&x.right<=r.right+1),hasText:e.textContent.length};
    });
    assertion(actual.lines>1&&actual.contained&&actual.hasText===content.length,
      'Inspection queue comment or staff note escapes the narrow card: '+JSON.stringify(actual));
  }
  console.log('PASS: inspection queue wraps long customer and staff notes');
  const inspectionSearch=page.getByRole('searchbox',{name:'Найти техосмотр'});
  const platePath=V+encodeURIComponent('А123ВС78'), plateBefore=await n(platePath), plainBefore=await n(V);
  await inspectionSearch.fill(' a 123 bc 78 ');
  assertion(await n(platePath)===plateBefore&&await n(V)===plainBefore,'Typing triggered an inspection search');
  await inspectionSearch.press('Enter');
  await wait(platePath,plateBefore+1);
  assertion(await inspectionSearch.inputValue()==='А123ВС78','Full inspection plate did not normalize');
  await finish(platePath,plateBefore,'resolve',result([]));
  await inspectionSearch.locator('xpath=ancestor::form').getByRole('button',{name:'Сбросить поиск'}).click();
  await wait(V,plainBefore+1);await finish(V,plainBefore,'resolve',result([]));
  await page.getByRole('button',{name:'История техосмотров'}).click();
  const HV='/api/insurer/inspections/page?view=history&page=1&q=';
  await wait(HV,1);
  await finish(HV,0,'resolve',{...result([{...visit('older-inspection','OLD-PLATE'),status:'completed'}]),active:1,action:1,history:105,completed:105,stages:{}});
  await page.getByText('Страница 1 из 4 · Всего: 105').waitFor();
  await page.getByText('OLD-PLATE',{exact:false}).waitFor();

  // QA24H-31-02/03: the inspection-only role receives just its own
  // ledger, and the net accrual must not be presented as a gross grant.
  await wait(F,oldF+2);
  const inspectionFinance=await n(F);
  await finish(F,inspectionFinance-1,'resolve',{
    totals:[{kind:'inspection',accrued:'75000',paid:'0',balance:'75000'}],
    entries:[
      {id:'qa31-grant',kind:'inspection',entry_type:'accrual',amount_kopecks:'100000',request_id:null,note:'Учебное начисление',created_at:'2026-01-01'},
      {id:'qa31-adjust',kind:'inspection',entry_type:'adjustment',amount_kopecks:'25000',request_id:null,note:'Учебная корректировка',created_at:'2026-01-02'}
    ]});
  await page.getByRole('button',{name:'Финансы',exact:true}).click();
  const tiles=page.locator('.cabinet-metrics .tile');
  const inspectionTile=tiles.filter({has:page.getByText('Техосмотры',{exact:true})});
  const insuranceTile=tiles.filter({has:page.getByText('Страхование',{exact:true})});
  const totalTile=tiles.filter({hasText:'Общий остаток'});
  await inspectionTile.getByText(/Начислено с учётом корректировок: 750,00/).waitFor();
  for(const [width,height] of [[320,568],[568,320],[1440,900],[390,844]]){
    await page.setViewportSize({width,height});
    assertion(await insuranceTile.count()===0,'Inspection-only role shows an insurance tile');
    assertion(await tiles.count()===2,'Inspection-only role needs one direction plus total');
    assertion(await inspectionTile.locator('.tile-value').innerText()===await totalTile.locator('.tile-value').innerText(),'Net balance was changed by presentation');
    assertion(/750,00/.test(await totalTile.locator('.tile-value').innerText()),'Expected unchanged 750 ruble balance');
    await page.getByText('Техосмотр · Начисление',{exact:true}).waitFor();
    await page.getByText('Техосмотр · Корректировка',{exact:true}).waitFor();
    await page.getByText('Учебное начисление',{exact:true}).waitFor();
    await page.getByText('Учебная корректировка',{exact:true}).waitFor();
  }
  console.log('PASS QA24H-31-02/03: inspection scope and net accrual label at four sizes');

  // #432 INS52: same-scope live updates preserve the actual DOM and draft;
  // account switch / failed read still remove privileged rows.
  const beforeChats=await n(C);
  await page.evaluate(()=>{
    window.__partnerSetMe({id:'insurer-52',roles:['insurer']});
    window.__partnerSetMode('insurer');
    window.__partnerSetRoute(['insurance']);
    window.__partnerSetView('chat');
  });
  const selectedCase={...caseRow('QA-052-A','Scania'),model:'R',insurance_stage:'selected'};
  const rejectedCase={...caseRow('QA-052-B','Scania'),model:'R',status:'rejected',insurance_stage:null};
  const chatPage={...result([selectedCase,rejectedCase]),active:1,history:1,action:1,stages:{selected:1}};
  await wait(C,beforeChats+1);await finish(C,beforeChats,'resolve',chatPage);
  const chatA=page.getByRole('link',{name:/QA-052-A/});
  await chatA.waitFor();
  await page.getByRole('link',{name:/QA-052-B.*только чтение/}).waitFor();
  assertion((await page.getByRole('searchbox').getAttribute('placeholder')).includes('Номер дела'),'Chat search lacks case hint');
  await chatA.focus();
  const live=()=>page.evaluate(()=>window.__partnerMock.subscribers.forEach(fn=>fn({type:'vehicle_service'})));
  await live();await wait(C,beforeChats+2);
  assertion(await chatA.evaluate(el=>document.activeElement===el),'Live refresh removed focused chat');
  await finish(C,beforeChats+1,'resolve',{...chatPage,items:[rejectedCase,selectedCase]});
  await page.waitForFunction(()=>document.activeElement?.textContent?.includes('QA-052-A'));

  const beforeAction=await n(P),beforeFinance=await n(F);
  await page.evaluate(()=>window.__partnerSetView('cabinet'));
  const legacy={...caseRow('QA-052-LEGACY','Scania'),model:'R',insurance_stage:null};
  const queue52={...result([legacy,selectedCase]),stages:{selected:1,unclassified:1}};
  await wait(P,beforeAction+1);await finish(P,beforeAction,'resolve',queue52);
  await page.getByText('Выбор клиента',{exact:true}).waitFor();
  await page.getByRole('button',{name:'К заявкам',exact:true}).click();
  assertion(await page.getByRole('heading',{name:'Рабочая очередь'}).evaluate(el=>document.activeElement===el),'Queue shortcut did not focus the list');
  const legacyCard=page.locator('details').filter({hasText:'QA-052-LEGACY'});
  // Legacy number is in the detail link, not necessarily in the summary.
  await legacyCard.locator('summary').click();
  await legacyCard.getByRole('link',{name:/QA-052-LEGACY/}).waitFor();
  const draft=legacyCard.getByRole('textbox',{name:'Комментарий страховщика'});
  await draft.fill('Сохранить при обновлении');
  await draft.focus();
  const beforeLive=await n(P);
  await live();await wait(P,beforeLive+1);
  assertion(await draft.evaluate(el=>document.activeElement===el),'Live refresh removed focused draft');
  await finish(P,beforeLive,'resolve',{...queue52,items:[selectedCase,legacy]});
  assertion(await draft.inputValue()==='Сохранить при обновлении','Live refresh lost draft');
  const archive=Q+'/page?view=history&page=1&q=';
  await page.getByRole('button',{name:'Закрытые',exact:true}).click();
  await wait(archive,1);await finish(archive,0,'resolve',{...chatPage,items:[rejectedCase]});
  const beforeReturn=await n(P);
  await page.getByRole('button',{name:'К заявкам, требующим действий',exact:true}).click();
  await wait(P,beforeReturn+1);await finish(P,beforeReturn,'resolve',queue52);
  const search52=page.getByRole('searchbox',{name:'Найти автомобиль'});
  await search52.fill('not-found-52');
  await page.getByRole('button',{name:'Найти',exact:true}).click();
  const noMatch=Q+'/page?view=active&page=1&q=not-found-52&group=action';
  await wait(noMatch,1);await finish(noMatch,0,'resolve',result([]));
  await page.getByText(/По запросу в выбранной очереди ничего не найдено/).waitFor();
  await page.getByText('Найдено',{exact:true}).waitFor();
  const beforeClear=await n(P);
  await page.getByRole('button',{name:'Очистить запрос'}).click();
  await wait(P,beforeClear+1);
  assertion(await search52.inputValue()==='','External reset did not clear the local search');
  await finish(P,beforeClear,'resolve',queue52);
  // An empty ledger is a known zero; a real entry carries its linked case ID.
  await wait(F,beforeFinance+1);
  const lastFinance=await n(F);
  await finish(F,lastFinance-1,'resolve',{entries:[],totals:[]});
  await page.getByRole('button',{name:'Финансы',exact:true}).click();
  await page.getByText('Подтверждённых операций пока нет.').waitFor();
  assertion(await page.getByText('Операций пока нет',{exact:true}).count()===2,'Empty finance categories are ambiguous');
  const financeNext=await n(F);
  await live();await wait(F,financeNext+1);
  await finish(F,financeNext,'resolve',{...finance('12050'),entries:[{id:'entry52',kind:'insurance',entry_type:'accrual',amount_kopecks:'12050',request_id:'QA-052-A',note:null,created_at:'2026-01-01'}]});
  await page.getByText('Дело №QA-052-A',{exact:true}).waitFor();
  assertion(await page.locator('.cabinet-metrics .tile').count()===3,'Insurer must retain both authorized directions and total');
  assertion(await page.locator('.cabinet-metrics').getByText(/Начислено с учётом корректировок:/).count()===2,'Both insurer directions must label net accrual');

  console.log('PASS: INS52 queue, live focus, search and finance presentation');

  assertion(errors.length===0,'React exceptions: '+errors.join('; '));
  console.log('PASS: insurer finance/queues/chat isolation and actual inspector checklist');
}finally{await browser.close();}

// Real hash routing is necessary for queue → detail → queue identity and focus.
await import('./partner-queue-exact-return-20261213.mjs');
