import { useEffect, useRef, useState } from 'react';
import { get, getToken, post } from '../api.ts';
import { Field, Loading } from '../ui.tsx';
import { expenseCategories, expenseAmount, expenseMinor, expenseDraftPayload, validExpensePeriod,
  decodeExpensePage, decodeExpenseSummary, confirmsExpenseAction, decodeExpenseExport, decodeExpenseOrders, expenseOrderLabel,
  type ExpenseAction,type ExpenseDraft,type ExpensePeriod,type ExpenseItem,type ExpenseCursor,type ExpensePage,type ExpenseSummary,type ExpenseCategory,type ExpenseOrderPage,type ExpenseOrderCursor } from './performerExpenseView.ts';

import {PerformerExpenseReconciliationPanel} from './performerExpenseReconciliationPanel.tsx';

import {PerformerExpenseAllocationPanel} from './performerExpenseAllocationPanel.tsx';

import {PerformerExpenseAllocationHistoryPanel} from './performerExpenseAllocationHistoryPanel.tsx';
import {allocationCapability,pendingAllocation,retainAllocation,beginAllocation,endAllocation,clearForeignAllocation,
  confirmsAllocationCommand,decodeAllocationRecovery,allocationRecoveryTerminal,allocationRecoveryNotice,type AllocationCommand} from './performerExpenseAllocationCommand.ts';

import {PerformerExpenseReimbursementPanel} from './performerExpenseReimbursementPanel.tsx';

const endpoint='/api/performer/expenses';
type Pending={token:string;sessionKey:string;action:ExpenseAction;busy:boolean};
// Survive panel remount within the same tab, not a reload. Never persist
// personal costs or replay a write automatically. Parent must rotate session
// identity for role/account changes and must not mount unless authorized.
let pending:Pending|null=null;
function clearOtherSession(){
  if(pending&&pending.token!==getToken())pending=null;
  clearForeignAllocation(getToken());
}
if(typeof window!=='undefined'){
  window.addEventListener('traksos-auth-external-change',clearOtherSession);
  window.addEventListener('traksos-auth-expired',clearOtherSession);
}
function todayMoscow(){
  const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Moscow',year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(new Date());
  return ['year','month','day'].map(k=>parts.find(p=>p.type===k)?.value??'').join('-');
}
function newDraft():ExpenseDraft{return {spentOn:todayMoscow(),category:'fuel',amount:'',orderId:null};}
function editDraft(item:ExpenseItem):ExpenseDraft {
  return {spentOn:item.spentOn,category:item.category,amount:(item.amountMinor/100).toFixed(2),orderId:item.orderId};
}
function actionPath(a:ExpenseAction){
  return a.kind==='create'?endpoint:endpoint+'/'+encodeURIComponent(a.id!)+(a.kind==='void'?'/void':'/correct');
}

function ExpenseOrderPicker({period,selected,onSelect,disabled}:{period:ExpensePeriod;selected:string|null;
  onSelect:(id:string|null)=>void;disabled:boolean}){
  const [token]=useState(getToken);
  const [cursor,setCursor]=useState<ExpenseOrderCursor|null>(null);
  const [page,setPage]=useState<ExpenseOrderPage|null>(null);
  const [failed,setFailed]=useState(false);
  const [revision,setRevision]=useState(0);
  useEffect(()=>{
    let current=true;
    setPage(null);setFailed(false);
    if(!token||getToken()!==token)return;
    const q=new URLSearchParams(period);
    q.set('limit','30');
    if(cursor){q.set('afterDate',cursor.createdOn);q.set('afterId',cursor.id);}
    get<unknown>(endpoint+'/orders?'+q).then(raw=>{
      if(!current||getToken()!==token)return;
      const decoded=decodeExpenseOrders(raw,period,cursor);
      if(decoded)setPage(decoded);else setFailed(true);
    }).catch(()=>{if(current&&getToken()===token)setFailed(true);});
    return ()=>{current=false;};
  },[token,period.fromDate,period.untilDate,cursor,revision]);
  if(!token||getToken()!==token)return null;
  const items=page?.items??[];
  return <div className="stack">
    <Field label="Связанная заявка (необязательно)">
      <select className="field" disabled={disabled||!page} value={selected??''}
        onChange={e=>{const id=e.target.value;if(!id||items.some(x=>x.id===id))onSelect(id||null);}}>
        <option value="">Без привязки</option>
        {selected&&!items.some(x=>x.id===selected)&&<option value={selected}>Выбранная ранее заявка · {selected}</option>}
        {items.map(item=><option key={item.id} value={item.id}>{expenseOrderLabel(item)}</option>)}
      </select>
    </Field>
    <span className="note">Заявки, созданные за выбранный период и назначенные вам. При сохранении доступ проверяется повторно.</span>
    {!page&&!failed&&<span role="status" className="note">Загрузка заявок…</span>}
    {failed&&<><span className="note">Не удалось загрузить список. Можно внести расход без привязки.</span>
      <button className="btn ghost small" disabled={disabled} onClick={()=>setRevision(n=>n+1)}>Повторить загрузку заявок</button></>}
    {page&&!items.length&&<span className="note">На этой странице нет доступных заявок.</span>}
    {cursor&&<button className="btn ghost small" disabled={disabled} onClick={()=>{setPage(null);setCursor(null);}}>Первая страница заявок</button>}
    {page?.next&&<button className="btn ghost small" disabled={disabled} onClick={()=>{setPage(null);setCursor(page.next);}}>Следующие заявки</button>}
    {selected&&<button className="btn ghost small" disabled={disabled} onClick={()=>onSelect(null)}>Убрать привязку</button>}
  </div>;
}

type Props=ExpensePeriod&{enabled:boolean;sessionKey:string};
export function PerformerExpensePanel({enabled,sessionKey,fromDate,untilDate}:Props){
  if(!enabled||!sessionKey||!getToken()||!validExpensePeriod({fromDate,untilDate}))return null;
  return <ExpensePanelForScope key={sessionKey+':'+fromDate+':'+untilDate} period={{fromDate,untilDate}} sessionKey={sessionKey}/>;
}
function ExpensePanelForScope({period,sessionKey}:{period:ExpensePeriod;sessionKey:string}){
  const [token]=useState(getToken);
  const mounted=useRef(false);
  const [cursor,setCursor]=useState<ExpenseCursor|null>(null);
  const [revision,setRevision]=useState(0);
  const [data,setData]=useState<{summary:ExpenseSummary;page:ExpensePage}|null>(null);
  const [readError,setReadError]=useState(false);
  const [draft,setDraft]=useState<ExpenseDraft|null>(null);
  const [editId,setEditId]=useState<string|null>(null);
  const [cancelId,setCancelId]=useState<string|null>(null);
  const [busy,setBusy]=useState(false);
  const [notice,setNotice]=useState('');
  const [writeError,setWriteError]=useState(false);
  const [exporting,setExporting]=useState(false);
  const [allocationEnabled,setAllocationEnabled]=useState(false);
  const exportLock=useRef(false);
  const [,refreshPending]=useState(0);
  const readEpoch=useRef(0);
  const scope=()=>mounted.current&&token!==null&&getToken()===token;
  useEffect(()=>{
    mounted.current=true;clearOtherSession();
    const update=()=>{clearOtherSession();refreshPending(n=>n+1);};
    const committed=()=>{if(scope()){readEpoch.current++;setData(null);setReadError(false);setCursor(null);setRevision(n=>n+1);}};
    window.addEventListener('traksos-expense-pending',update);
    window.addEventListener('traksos-expense-committed',committed);
    return ()=>{mounted.current=false;readEpoch.current++;window.removeEventListener('traksos-expense-pending',update);window.removeEventListener('traksos-expense-committed',committed);};
  },[]);
  const refresh=()=>{
    readEpoch.current++;setData(null);setReadError(false);setCursor(null);setRevision(n=>n+1);
  };
  useEffect(()=>{
    const epoch=++readEpoch.current;
    setData(null);setReadError(false);
    if(!scope())return;
    const q=new URLSearchParams(period);
    const pageQ=new URLSearchParams(q);pageQ.set('limit','30');
    if(cursor){pageQ.set('afterDate',cursor.spentOn);pageQ.set('afterId',cursor.id);}
    Promise.all([get<unknown>(endpoint+'/period?'+q),get<unknown>(endpoint+'?'+pageQ)]).then(([a,b])=>{
      if(!scope()||epoch!==readEpoch.current)return;
      const summary=decodeExpenseSummary(a,period),page=decodeExpensePage(b,period,cursor);
      if(!summary||!page){setReadError(true);return;}
      setData({summary,page});
    }).catch(()=>{if(scope()&&epoch===readEpoch.current)setReadError(true);});
    return ()=>{readEpoch.current++;};
  },[period.fromDate,period.untilDate,cursor,revision,token]);
  useEffect(()=>{
    let current=true,epoch=0;
    const check=()=>{
      const generation=++epoch;
      setAllocationEnabled(false);
      if(!scope()||document.visibilityState==='hidden'||!navigator.onLine)return;
      get<unknown>(endpoint+'/allocation-capability').then(raw=>{
        if(current&&scope()&&generation===epoch)setAllocationEnabled(allocationCapability(raw));
      }).catch(()=>{if(current&&scope()&&generation===epoch)setAllocationEnabled(false);});
    };
    check();
    document.addEventListener('visibilitychange',check);
    window.addEventListener('online',check);
    window.addEventListener('offline',check);
    window.addEventListener('traksos-auth-external-change',check);
    window.addEventListener('traksos-auth-expired',check);
    return ()=>{current=false;epoch++;
      document.removeEventListener('visibilitychange',check);
      window.removeEventListener('online',check);
      window.removeEventListener('offline',check);
      window.removeEventListener('traksos-auth-external-change',check);
      window.removeEventListener('traksos-auth-expired',check);
    };
  },[token,sessionKey,revision]);
  const retained=token&&pending?.token===token?pending:null;
  const retainedAllocation=pendingAllocation(token);
  const locked=busy||!!retained||!!retainedAllocation;
  async function sendAllocation(command?:AllocationCommand,recoveryOnly=false){
    if(!scope()||!token||!allocationEnabled||pending||exportLock.current||document.visibilityState==='hidden'||!navigator.onLine)return;
    if(recoveryOnly&&command)return;
    if(command&&!retainAllocation(token,sessionKey,command))return;
    const entry=beginAllocation(token,sessionKey);
    if(!entry)return;
    setNotice('');
    window.dispatchEvent(new Event('traksos-expense-pending'));
    let terminal=false;
    try{
      const raw=await post<unknown>(endpoint+(recoveryOnly?'/allocation-recovery':'/allocation-versions'),entry.command);
      const status=recoveryOnly?decodeAllocationRecovery(raw,entry.command):confirmsAllocationCommand(raw,entry.command)?'recorded':null;
      terminal=allocationRecoveryTerminal(status);
      if(scope())setNotice(allocationRecoveryNotice(status));
    }catch{if(scope())setNotice(allocationRecoveryNotice(null));}
    finally{
      endAllocation(entry,terminal);
      if(terminal&&getToken()===token)window.dispatchEvent(new Event('traksos-expense-committed'));
      window.dispatchEvent(new Event('traksos-expense-pending'));
    }
  }
  async function send(a?:ExpenseAction){
    if(!scope()||!token)return;
    clearOtherSession();
    if(a&&(pending||pendingAllocation(token)))return;
    if(a)pending={token,sessionKey,action:a,busy:false};
    const request=pending;
    if(!request||request.token!==token||request.sessionKey!==sessionKey||request.busy)return;
    request.busy=true;setBusy(true);setWriteError(false);setNotice('');
    window.dispatchEvent(new Event('traksos-expense-pending'));
    try{
      const body=request.action.kind==='void'?{}:request.action.body;
      const result=await post<unknown>(actionPath(request.action),body);
      if(!confirmsExpenseAction(result,request.action))throw new Error('Unconfirmed expense');
      if(pending===request)pending=null;
      if(scope()){
        setDraft(null);setEditId(null);setCancelId(null);
        setNotice('Ответ получен. Обновляем историю и суммы.');
      }
      if(getToken()===token)window.dispatchEvent(new Event('traksos-expense-committed'));
    }catch{
      if(scope()){setWriteError(true);setNotice('Операция не подтверждена. Повторите тот же запрос, не создавая новую запись.');}
    }finally{
      request.busy=false;
      if(scope())setBusy(false);
      window.dispatchEvent(new Event('traksos-expense-pending'));
    }
  }
  async function downloadExpenses(){
    if(!scope()||locked||exportLock.current)return;
    exportLock.current=true;setExporting(true);setNotice('');
    let url:string|null=null;
    try{
      const raw=await get<unknown>(endpoint+'/export?'+new URLSearchParams(period));
      const snapshot=decodeExpenseExport(raw,period);
      if(!scope())return;
      if(!snapshot)throw new Error('Invalid export');
      url=URL.createObjectURL(new Blob([JSON.stringify(snapshot,null,2)],{type:'application/json;charset=utf-8'}));
      const a=document.createElement('a');
      a.href=url;a.download='traksos-expenses-'+period.fromDate+'_'+period.untilDate+'.json';
      document.body.appendChild(a);
      try{a.click();}finally{a.remove();}
      setNotice('Файл подготовлен. Проверьте загрузки устройства.');
    }catch{
      if(scope())setNotice('Не удалось подготовить файл. Попробуйте выбрать более короткий период.');
    }finally{
      if(url){const objectUrl=url;window.setTimeout(()=>URL.revokeObjectURL(objectUrl),1000);}
      exportLock.current=false;if(scope())setExporting(false);
    }
  }
  function save(){
    if(!draft||locked||!data||!scope()||!globalThis.crypto?.randomUUID)return;
    const body=expenseDraftPayload(draft,todayMoscow(),crypto.randomUUID());
    if(body)void send({kind:editId?'correct':'create',id:editId,body});
  }
  function beginEdit(item:ExpenseItem){if(!locked&&!item.voided&&!(item.linkedToOrder&&!item.orderId)){setCancelId(null);setEditId(item.id);setDraft(editDraft(item));setNotice('');}}
  const changePage=(next:ExpenseCursor|null)=>{readEpoch.current++;setData(null);setReadError(false);setCursor(next);};
  if(!token||getToken()!==token)return null;
  return <div className="card stack">
    <b>Личные расходы за выбранный период</b>
    <span className="note">Добровольные записи. Не изменяют баланс, выплаты и комиссию. Неполные данные не позволяют определить чистую прибыль.</span>
    {notice&&<span role="status" className="note">{notice}</span>}
    {retained&&<div className="stack">
      <span className="note">{retained.busy?'Отправляем операцию…':'Есть неподтверждённая операция. Повтор сохранит тот же запрос.'}</span>
      <button className="btn small" disabled={retained.busy||busy||retained.sessionKey!==sessionKey} onClick={()=>void send()}>Повторить тот же запрос</button>
      {retained.sessionKey!==sessionKey&&<span className="note">Вернитесь в исходную сессию. Перед повторным внесением проверьте историю.</span>}
      {writeError&&<span className="note">Не добавляйте такой же расход заново после перезагрузки: сначала проверьте историю.</span>}
    </div>}
    {retainedAllocation&&<div className="stack">
      <span className="note">{retainedAllocation.busy?'Записываем версию распределения…':'Есть неподтверждённая команда распределения. Не создавайте новую до выяснения результата.'}</span>
      <button className="btn small" disabled={!allocationEnabled||retainedAllocation.busy||retainedAllocation.scopeKey!==sessionKey} onClick={()=>void sendAllocation(undefined,true)}>Проверить результат команды</button>
      <button className="btn ghost small" disabled={!allocationEnabled||retainedAllocation.busy||retainedAllocation.scopeKey!==sessionKey} onClick={()=>void sendAllocation()}>Повторить ту же команду распределения</button>
      <span className="note">Проверка результата не создаёт новую запись. При неопределённом результате исходная команда сохраняется до подтверждения.</span>
      {retainedAllocation.scopeKey!==sessionKey&&<span className="note">Вернитесь в исходную сессию; перед повторной записью проверьте историю.</span>}
    </div>}
    {!data&&<><Loading error={readError?'Не удалось получить расходы':null}/>{readError&&<button className="btn ghost small" onClick={refresh}>Повторить загрузку</button>}</>}
    {data&&<>
      <div className="sum"><span>Внесено расходов</span><b>{data.summary.totalMinor===null?'Неизвестно':expenseAmount(data.summary.totalMinor)}</b></div>
      {data.summary.categories.map(c=><div className="sum" key={c.category}><span>{expenseCategories[c.category]}</span><b>{expenseAmount(c.amountMinor)}</b></div>)}
      <span className="note">Действующих записей: {data.summary.entries}. Отменённые и заменённые записи не включаются в сумму.</span>
      {!draft&&!cancelId&&<button className="btn small" disabled={locked||!globalThis.crypto?.randomUUID} onClick={()=>{setEditId(null);setDraft(newDraft());setNotice('');}}>Добавить расход</button>}
      {draft&&<div className="stack">
        <b>{editId?'Исправление расхода':'Новый расход'}</b>
        <Field label="Дата (МСК)"><input className="field" type="date" disabled={locked} max={todayMoscow()} value={draft.spentOn} onChange={e=>setDraft({...draft,spentOn:e.target.value})}/></Field>
        <Field label="Категория"><select className="field" disabled={locked} value={draft.category} onChange={e=>setDraft({...draft,category:e.target.value as ExpenseCategory})}>{Object.entries(expenseCategories).map(([k,label])=><option key={k} value={k}>{label}</option>)}</select></Field>
        <Field label="Сумма, ₽"><input className="field" inputMode="decimal" disabled={locked} value={draft.amount} onChange={e=>setDraft({...draft,amount:e.target.value})}/></Field>
        {!editId&&<ExpenseOrderPicker period={period} selected={draft.orderId} disabled={locked}
          onSelect={orderId=>setDraft(current=>current?{...current,orderId}:null)}/>}
        {editId&&draft.orderId&&<span className="note">Привязка к заявке сохраняется при исправлении.</span>}
        {editId&&<span className="note">Первоначальная запись останется в истории и перестанет учитываться в сумме.</span>}
        <button className="btn small" disabled={locked||expenseMinor(draft.amount)===null||!draft.spentOn||draft.spentOn>todayMoscow()} onClick={save}>{editId?'Подтвердить исправление':'Сохранить расход'}</button>
        <button className="btn ghost small" disabled={locked} onClick={()=>{setDraft(null);setEditId(null);}}>Отмена</button>
      </div>}
      <button className="btn ghost small" disabled={locked||exporting||!!draft||!!cancelId} onClick={()=>void downloadExpenses()}>{exporting?'Подготовка файла…':'Скачать историю расходов (JSON)'}</button>
      <span className="note">Файл содержит личные расходы за выбранный период, включая исправленные и отменённые записи, без номеров заявок. Сумма не является подтверждением оплаты или налоговой прибыли.</span>
      <PerformerExpenseReconciliationPanel key={allocationEnabled?'allocated':'ordinary'} period={period} allocated={allocationEnabled}/>
      <b>История расходов</b>
      {!data.page.items.length&&<span className="note">На этой странице нет записей.</span>}
      {data.page.items.map(item=><div className="card stack" key={item.id}>
        <div className="sum"><span>{expenseCategories[item.category]} · {item.spentOn}</span><b>{expenseAmount(item.amountMinor)}</b></div>
        <span className="note">{item.replaced?'Исправлена':item.voided?'Отменена':item.replacesExpenseId?'Действующая исправленная запись':'Действующая запись'}</span>
        {item.orderId&&<a href={'#/order/'+item.orderId}>Связанная заявка →</a>}
        {item.linkedToOrder&&!item.orderId&&<span className="note">Историческая привязка сохранена; заявка больше недоступна. Исправление привязанных данных недоступно, расход можно отменить.</span>}
        {!item.voided&&<><button className="btn ghost small" disabled={locked||!!draft||!!cancelId||!!(item.linkedToOrder&&!item.orderId)} onClick={()=>beginEdit(item)}>Исправить</button>
          <button className="btn ghost small" disabled={locked||!!draft||!!cancelId} onClick={()=>setCancelId(item.id)}>Отменить расход</button></>}
        {!item.voided&&item.orderId===null&&item.linkedToOrder===false&&<PerformerExpenseAllocationPanel key={item.id+':'+item.amountMinor} item={item} period={period} disabled={locked||!!draft||!!cancelId||exporting} saveEnabled={allocationEnabled} onCommand={c=>void sendAllocation(c)}/>}
        {allocationEnabled&&<PerformerExpenseAllocationHistoryPanel expenseId={item.id} enabled={allocationEnabled} scopeKey={sessionKey} disabled={locked||!!draft||!!cancelId||exporting} onCommand={c=>void sendAllocation(c)}/>}
        {allocationEnabled&&!item.voided&&<PerformerExpenseReimbursementPanel item={item} disabled={locked||!!draft||!!cancelId||exporting}/>}
        {cancelId===item.id&&<><span className="note">Исключить расход из суммы? Запись останется в истории.</span>
          <button className="btn small" disabled={locked} onClick={()=>void send({kind:'void',id:item.id})}>Подтвердить отмену</button>
          <button className="btn ghost small" disabled={locked} onClick={()=>setCancelId(null)}>Назад</button></>}
      </div>)}
      {cursor&&<button className="btn ghost small" disabled={locked||!!draft||!!cancelId} onClick={()=>changePage(null)}>Первая страница</button>}
      {data.page.next&&<button className="btn ghost small" disabled={locked||!!draft||!!cancelId} onClick={()=>changePage(data.page.next)}>Следующая страница</button>}
      <button className="btn ghost small" disabled={locked||!!draft||!!cancelId} onClick={refresh}>Обновить</button>
    </>}
  </div>;
}
